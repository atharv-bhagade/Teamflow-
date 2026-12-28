from datetime import datetime, timedelta, timezone
import secrets
import string

from fastapi import HTTPException, UploadFile
from sqlalchemy import delete, func, or_, select, update
from sqlalchemy.orm import Session, selectinload

from app.dtos.auth import UserBrief
from app.dtos.team import (
    BackupRecommendationResponse,
    InvitationResponse,
    LeadershipTransferResponse,
    TeamDetailResponse,
    TeamMemberResponse,
    TeamSummaryResponse,
)
from app.models import (
    UPLOADS_DIR,
    BlogPost,
    ContributionRecord,
    Friend,
    FriendRequest,
    InvitationStatus,
    LeadershipTransfer,
    Message,
    Notification,
    Task,
    TaskStatus,
    TaskTransferRequest,
    TaskTransferStatus,
    Team,
    TeamInvitation,
    TeamMember,
    TeamRole,
    TransferType,
    User,
    WorkSubmission,
    WorkSubmissionAttachment,
)
from app.repo.auth_repo import (
    MAX_AVATAR_BYTES,
    delete_image_asset,
    find_user_by_identifier,
    get_team_and_membership,
    require_team_roles,
    upload_image_asset,
)
from app.repo.profile_repo import create_notification_if_enabled

CODE_ALPHABET = string.ascii_uppercase + string.digits
RECOMMENDATION_COOLDOWN_MINUTES = 15


def _as_utc(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt.astimezone(timezone.utc)


def _is_leader_overdue(team: Team, now: datetime | None = None) -> bool:
    current = now or datetime.now(timezone.utc)
    last_active = _as_utc(team.leader_last_active_at) or current
    return current >= last_active + timedelta(days=team.inactivity_days)


def touch_leader_activity(db: Session, team_id: int, user_id: int) -> None:
    """Reset the inactivity timer ONLY when the current owner performs a meaningful action."""
    team = db.get(Team, team_id)
    if team is not None and team.owner_id == user_id:
        team.leader_last_active_at = datetime.now(timezone.utc)
        team.inactivity_alert_sent_at = None


def _can_user_recover(members: list[TeamMember], owner_id: int, user_id: int) -> bool:
    if user_id == owner_id:
        return False
    non_owners = [m for m in members if m.user_id != owner_id]
    if not non_owners:
        return False
    managers = [m for m in non_owners if m.role == TeamRole.MANAGER]
    if managers:
        return any(m.user_id == user_id for m in managers)
    senior = min(non_owners, key=lambda m: (_as_utc(m.joined_at) or datetime.max.replace(tzinfo=timezone.utc), m.id))
    return senior.user_id == user_id


def _execute_atomic_leadership_transfer(
    db: Session,
    team: Team,
    new_owner_id: int,
    *,
    transfer_type: TransferType,
    reason: str,
    notify_all: bool = True,
) -> None:
    """Atomically switch team ownership, enforce single OWNER, log permanent history, and notify."""
    previous_owner_id = team.owner_id
    members = db.scalars(
        select(TeamMember).options(selectinload(TeamMember.user)).where(TeamMember.team_id == team.id)
    ).all()
    target_member = next((m for m in members if m.user_id == new_owner_id), None)
    if target_member is None:
        raise HTTPException(status_code=404, detail="Selected user is not a member of this team.")

    # Guarantee strictly one active owner exists for this team
    for m in members:
        if m.role == TeamRole.OWNER and m.user_id != new_owner_id:
            m.role = TeamRole.MEMBER
    target_member.role = TeamRole.OWNER

    now = datetime.now(timezone.utc)
    team.owner_id = new_owner_id
    team.backup_leader_id = None
    team.leader_last_active_at = now
    team.backup_prompt_dismissed_at = None
    team.inactivity_alert_sent_at = None

    db.add(
        LeadershipTransfer(
            team_id=team.id,
            from_user_id=previous_owner_id,
            to_user_id=new_owner_id,
            transfer_type=transfer_type,
            reason=reason[:255],
            transferred_at=now,
        )
    )

    new_owner_name = target_member.user.full_name if target_member.user else "a team member"
    if notify_all:
        notif_type = (
            "leadership_auto_transfer"
            if transfer_type == TransferType.AUTOMATIC
            else "leadership_recovery"
            if transfer_type == TransferType.RECOVERY
            else "ownership_transfer"
        )
        for m in members:
            if m.user_id == new_owner_id:
                msg = f"You are now the leader of '{team.name}' ({reason})."
            else:
                msg = f"Leadership of '{team.name}' transferred to {new_owner_name} ({reason})."
            create_notification_if_enabled(
                db,
                m.user_id,
                "team_activity",
                notif_type,
                msg,
                team.id,
                user=m.user,
            )


def evaluate_team_succession(db: Session, team_id: int) -> bool:
    """Row-locked check for overdue leadership inactivity. Prevents duplicate transfers."""
    stmt = select(Team).where(Team.id == team_id)
    if db.bind is not None and db.bind.dialect.name != "sqlite":
        stmt = stmt.with_for_update()

    team = db.scalar(stmt)
    if team is None:
        return False

    now = datetime.now(timezone.utc)
    if not _is_leader_overdue(team, now):
        return False

    # Verify backup leader is set and is still a non-owner member of the team
    valid_backup = None
    if team.backup_leader_id is not None and team.backup_leader_id != team.owner_id:
        valid_backup = db.scalar(
            select(TeamMember).where(
                TeamMember.team_id == team.id,
                TeamMember.user_id == team.backup_leader_id,
            )
        )

    if valid_backup is not None:
        _execute_atomic_leadership_transfer(
            db,
            team,
            valid_backup.user_id,
            transfer_type=TransferType.AUTOMATIC,
            reason=f"Automatic transfer after {team.inactivity_days} days of leader inactivity",
            notify_all=True,
        )
        db.commit()
        return True

    # No valid backup leader -> NEVER transfer automatically; notify team once for recovery (respecting preferences)
    if team.inactivity_alert_sent_at is None:
        team.inactivity_alert_sent_at = now
        members_list = db.scalars(
            select(TeamMember)
            .options(selectinload(TeamMember.user))
            .where(TeamMember.team_id == team.id)
        ).all()
        for mem in members_list:
            create_notification_if_enabled(
                db,
                mem.user_id,
                "team_activity",
                "leader_inactive_recovery",
                (
                    f"Leader of '{team.name}' has been inactive for {team.inactivity_days}+ days "
                    "and no backup leader is set. Authorized leadership recovery is required."
                ),
                team.id,
                user=mem.user,
            )
        db.commit()
    return False


def evaluate_due_successions(db: Session) -> int:
    """Evaluate all teams whose inactivity deadline may have passed."""
    rows = db.execute(
        select(Team.id, Team.leader_last_active_at, Team.inactivity_days)
    ).all()
    now = datetime.now(timezone.utc)
    due_ids = [
        team_id
        for team_id, last_active_at, inactivity_days in rows
        if now >= (_as_utc(last_active_at) or now) + timedelta(days=inactivity_days)
    ]
    transferred = 0
    for tid in due_ids:
        if evaluate_team_succession(db, tid):
            transferred += 1
    return transferred


def _generate_invite_code(db: Session) -> str:
    for _ in range(20):
        code = "TF-" + "".join(secrets.choice(CODE_ALPHABET) for _ in range(6))
        if db.scalar(select(Team.id).where(Team.invite_code == code)) is None:
            return code
    raise HTTPException(status_code=500, detail="Could not generate a unique team invite code.")


def serialize_team_summary(
    team: Team,
    my_role: TeamRole,
    member_count: int,
    *,
    members: list[TeamMember] | None = None,
    viewer_id: int | None = None,
) -> TeamSummaryResponse:
    overdue = _is_leader_overdue(team)
    has_backup = team.backup_leader_id is not None and team.backup_leader_id != team.owner_id
    needs_recovery = overdue and not has_backup and member_count > 1
    can_recover = (
        needs_recovery
        and members is not None
        and viewer_id is not None
        and _can_user_recover(members, team.owner_id, viewer_id)
    )
    return TeamSummaryResponse(
        id=team.id,
        name=team.name,
        description=team.description,
        image_url=team.image_url,
        invite_code=team.invite_code,
        owner_id=team.owner_id,
        owner=UserBrief.model_validate(team.owner),
        my_role=my_role,
        member_count=member_count,
        backup_leader_id=team.backup_leader_id,
        backup_leader=UserBrief.model_validate(team.backup_leader) if team.backup_leader else None,
        inactivity_days=team.inactivity_days,
        leader_last_active_at=team.leader_last_active_at,
        needs_leadership_recovery=needs_recovery,
        can_recover_leadership=can_recover,
        contributions_public=bool(team.contributions_public),
        allow_member_blogs=bool(team.allow_member_blogs),
        allow_member_self_tasks=bool(team.allow_member_self_tasks),
        created_at=team.created_at,
    )


def serialize_invitation(inv: TeamInvitation) -> InvitationResponse:
    return InvitationResponse(
        id=inv.id,
        team_id=inv.team_id,
        team_name=inv.team.name,
        team_description=inv.team.description,
        invited_by=UserBrief.model_validate(inv.invited_by),
        invitee=UserBrief.model_validate(inv.invitee),
        status=inv.status,
        created_at=inv.created_at,
        responded_at=inv.responded_at,
    )


def create_team_record(db: Session, owner: User, name: str, description: str) -> TeamDetailResponse:
    clean_name = name.strip()
    if len(clean_name) < 2:
        raise HTTPException(status_code=400, detail="Team name must be at least 2 characters.")

    now = datetime.now(timezone.utc)
    team = Team(
        name=clean_name,
        description=description.strip(),
        invite_code=_generate_invite_code(db),
        owner_id=owner.id,
        inactivity_days=15,
        leader_last_active_at=now,
    )
    db.add(team)
    db.flush()

    owner_member = TeamMember(team_id=team.id, user_id=owner.id, role=TeamRole.OWNER)
    db.add(owner_member)
    db.commit()
    db.refresh(team)
    db.refresh(owner_member)

    return TeamDetailResponse(
        id=team.id,
        name=team.name,
        description=team.description,
        image_url=team.image_url,
        invite_code=team.invite_code,
        owner_id=team.owner_id,
        owner=UserBrief.model_validate(owner),
        my_role=TeamRole.OWNER,
        member_count=1,
        backup_leader_id=None,
        backup_leader=None,
        inactivity_days=team.inactivity_days,
        leader_last_active_at=team.leader_last_active_at,
        needs_leadership_recovery=False,
        can_recover_leadership=False,
        contributions_public=bool(team.contributions_public),
        allow_member_blogs=bool(team.allow_member_blogs),
        allow_member_self_tasks=bool(team.allow_member_self_tasks),
        created_at=team.created_at,
        members=[
            TeamMemberResponse(
                id=owner_member.id,
                user_id=owner_member.user_id,
                role=owner_member.role,
                joined_at=owner_member.joined_at,
                user=UserBrief.model_validate(owner),
            )
        ],
    )


def list_user_teams(db: Session, user: User) -> list[TeamSummaryResponse]:
    def _load_memberships() -> list[TeamMember]:
        return db.scalars(
            select(TeamMember)
            .options(
                selectinload(TeamMember.team).selectinload(Team.owner),
                selectinload(TeamMember.team).selectinload(Team.backup_leader),
                selectinload(TeamMember.team).selectinload(Team.members),
            )
            .where(TeamMember.user_id == user.id)
            .order_by(TeamMember.joined_at.desc())
            .execution_options(populate_existing=True)
        ).all()

    memberships = _load_memberships()
    if not memberships:
        return []

    now = datetime.now(timezone.utc)
    overdue_ids = [m.team_id for m in memberships if _is_leader_overdue(m.team, now)]
    if overdue_ids:
        changed = False
        for tid in overdue_ids:
            if evaluate_team_succession(db, tid):
                changed = True
        if changed:
            memberships = _load_memberships()

    return [
        serialize_team_summary(
            m.team,
            m.role,
            len(m.team.members),
            members=m.team.members,
            viewer_id=user.id,
        )
        for m in memberships
    ]


def join_by_invite_code(db: Session, user: User, invite_code: str) -> TeamSummaryResponse:
    team = db.scalar(
        select(Team)
        .options(selectinload(Team.owner), selectinload(Team.backup_leader))
        .where(Team.invite_code == invite_code.strip().upper())
    )
    if team is None:
        raise HTTPException(status_code=404, detail="No team found with that invitation code.")

    existing = db.scalar(
        select(TeamMember).where(TeamMember.team_id == team.id, TeamMember.user_id == user.id)
    )
    if existing is not None:
        raise HTTPException(status_code=409, detail="You are already a member of this team.")

    db.add(TeamMember(team_id=team.id, user_id=user.id, role=TeamRole.MEMBER))
    # New member joined -> trigger backup leader recommendation if no backup is set
    if team.backup_leader_id is None:
        team.backup_prompt_dismissed_at = None
    db.commit()

    count = db.scalar(select(func.count(TeamMember.id)).where(TeamMember.team_id == team.id)) or 1
    return serialize_team_summary(team, TeamRole.MEMBER, count)


def fetch_team_detail(db: Session, team_id: int, user: User) -> TeamDetailResponse:
    def _load_team() -> Team | None:
        return db.scalar(
            select(Team)
            .options(
                selectinload(Team.owner),
                selectinload(Team.backup_leader),
                selectinload(Team.members).selectinload(TeamMember.user),
            )
            .where(Team.id == team_id)
            .execution_options(populate_existing=True)
        )

    team = _load_team()
    if team is None:
        raise HTTPException(status_code=404, detail="Team not found.")

    my_membership = next((m for m in team.members if m.user_id == user.id), None)
    if my_membership is None:
        raise HTTPException(
            status_code=403,
            detail="You must be a member of this team to access it.",
        )

    if _is_leader_overdue(team):
        if evaluate_team_succession(db, team_id):
            team = _load_team()
            assert team is not None
            my_membership = next((m for m in team.members if m.user_id == user.id), None)
            assert my_membership is not None

    order = {TeamRole.OWNER: 0, TeamRole.MANAGER: 1, TeamRole.MEMBER: 2}
    ordered = sorted(team.members, key=lambda m: (order.get(m.role, 3), m.joined_at))
    summary = serialize_team_summary(
        team,
        my_membership.role,
        len(ordered),
        members=ordered,
        viewer_id=user.id,
    )
    return TeamDetailResponse(
        **summary.model_dump(),
        members=[
            TeamMemberResponse(
                id=m.id,
                user_id=m.user_id,
                role=m.role,
                joined_at=m.joined_at,
                user=UserBrief.model_validate(m.user),
            )
            for m in ordered
        ],
    )


def update_team_record(
    db: Session,
    team_id: int,
    user: User,
    name: str | None,
    description: str | None,
    *,
    contributions_public: bool | None = None,
    allow_member_self_tasks: bool | None = None,
    allow_member_blogs: bool | None = None,
) -> TeamSummaryResponse:
    team, membership = get_team_and_membership(team_id, user, db)
    require_team_roles(
        membership, {TeamRole.OWNER, TeamRole.MANAGER}, action="update team settings"
    )

    owner_only_requested = any(
        val is not None
        for val in (name, description, contributions_public, allow_member_self_tasks)
    )
    if membership.role == TeamRole.MANAGER and owner_only_requested:
        raise HTTPException(
            status_code=403,
            detail=(
                "Only the team owner can update team details, contribution visibility, "
                "or member self-task permissions."
            ),
        )

    if name is not None:
        cleaned = name.strip()
        if len(cleaned) < 2:
            raise HTTPException(status_code=400, detail="Team name must be at least 2 characters.")
        team.name = cleaned
    if description is not None:
        team.description = description.strip()
    if contributions_public is not None:
        team.contributions_public = contributions_public
    if allow_member_self_tasks is not None:
        team.allow_member_self_tasks = allow_member_self_tasks
    if allow_member_blogs is not None:
        team.allow_member_blogs = allow_member_blogs

    touch_leader_activity(db, team.id, user.id)
    db.commit()
    db.refresh(team)
    team.owner = db.get(User, team.owner_id)
    team.backup_leader = db.get(User, team.backup_leader_id) if team.backup_leader_id else None
    count = db.scalar(select(func.count(TeamMember.id)).where(TeamMember.team_id == team.id)) or 1
    return serialize_team_summary(team, membership.role, count)


def update_succession_settings(
    db: Session,
    team_id: int,
    actor: User,
    *,
    backup_leader_id: int | None,
    backup_leader_provided: bool,
    inactivity_days: int | None,
) -> TeamDetailResponse:
    team, membership = get_team_and_membership(team_id, actor, db)
    require_team_roles(membership, {TeamRole.OWNER}, action="configure leadership succession")

    if backup_leader_provided:
        if backup_leader_id is None:
            team.backup_leader_id = None
        else:
            if backup_leader_id == actor.id:
                raise HTTPException(
                    status_code=400, detail="You cannot select yourself as the backup leader."
                )
            member = db.scalar(
                select(TeamMember).where(
                    TeamMember.team_id == team_id, TeamMember.user_id == backup_leader_id
                )
            )
            if member is None:
                raise HTTPException(
                    status_code=404, detail="Backup leader must be an existing team member."
                )
            team.backup_leader_id = backup_leader_id
            team.backup_prompt_dismissed_at = None

    if inactivity_days is not None:
        team.inactivity_days = inactivity_days

    touch_leader_activity(db, team.id, actor.id)
    db.commit()
    return fetch_team_detail(db, team_id, actor)


def list_backup_recommendations(db: Session, actor: User) -> list[BackupRecommendationResponse]:
    """Return owned teams needing a backup leader (re-prompts every 15 minutes after dismiss)."""
    owned_teams = db.scalars(
        select(Team)
        .options(selectinload(Team.members).selectinload(TeamMember.user))
        .where(Team.owner_id == actor.id, Team.backup_leader_id.is_(None))
        .execution_options(populate_existing=True)
    ).all()

    now = datetime.now(timezone.utc)
    cooldown = timedelta(minutes=RECOMMENDATION_COOLDOWN_MINUTES)
    results: list[BackupRecommendationResponse] = []

    for team in owned_teams:
        non_owners = [m for m in team.members if m.user_id != actor.id]
        if not non_owners:
            continue

        dismissed_at = _as_utc(team.backup_prompt_dismissed_at)
        if dismissed_at is not None and (now - dismissed_at) < cooldown:
            continue

        newest = max(
            non_owners,
            key=lambda m: (_as_utc(m.joined_at) or datetime.min.replace(tzinfo=timezone.utc), m.id),
        )
        eligible = sorted(
            non_owners,
            key=lambda m: (_as_utc(m.joined_at) or datetime.min.replace(tzinfo=timezone.utc), m.id),
            reverse=True,
        )
        results.append(
            BackupRecommendationResponse(
                team_id=team.id,
                team_name=team.name,
                recommended_member=UserBrief.model_validate(newest.user),
                eligible_members=[UserBrief.model_validate(m.user) for m in eligible],
            )
        )
    return results


def dismiss_backup_recommendation(db: Session, team_id: int, actor: User) -> None:
    """Dismiss popup for 15 minutes. Deliberately does NOT reset leader_last_active_at."""
    team, membership = get_team_and_membership(team_id, actor, db)
    require_team_roles(membership, {TeamRole.OWNER}, action="dismiss backup recommendation")
    team.backup_prompt_dismissed_at = datetime.now(timezone.utc)
    db.commit()


def list_leadership_history(
    db: Session, team_id: int, actor: User
) -> list[LeadershipTransferResponse]:
    get_team_and_membership(team_id, actor, db)
    rows = db.scalars(
        select(LeadershipTransfer)
        .options(
            selectinload(LeadershipTransfer.from_user),
            selectinload(LeadershipTransfer.to_user),
        )
        .where(LeadershipTransfer.team_id == team_id)
        .order_by(LeadershipTransfer.transferred_at.desc(), LeadershipTransfer.id.desc())
    ).all()
    return [
        LeadershipTransferResponse(
            id=r.id,
            team_id=r.team_id,
            from_user=UserBrief.model_validate(r.from_user) if r.from_user else None,
            to_user=UserBrief.model_validate(r.to_user) if r.to_user else None,
            transfer_type=r.transfer_type,
            reason=r.reason,
            transferred_at=r.transferred_at,
        )
        for r in rows
    ]


def recover_team_leadership(
    db: Session, team_id: int, actor: User, new_owner_id: int | None
) -> TeamDetailResponse:
    """Authorized recovery when leader is overdue and no backup leader was selected."""
    stmt = select(Team).where(Team.id == team_id)
    if db.bind is not None and db.bind.dialect.name != "sqlite":
        stmt = stmt.with_for_update()

    team = db.scalar(stmt)
    if team is None:
        raise HTTPException(status_code=404, detail="Team not found.")

    members = db.scalars(
        select(TeamMember).where(TeamMember.team_id == team_id)
    ).all()
    if not any(m.user_id == actor.id for m in members):
        raise HTTPException(status_code=403, detail="You must be a member of this team.")

    if not _is_leader_overdue(team):
        raise HTTPException(
            status_code=400, detail="Current leader is still within the active window."
        )

    has_valid_backup = (
        team.backup_leader_id is not None
        and team.backup_leader_id != team.owner_id
        and any(m.user_id == team.backup_leader_id for m in members)
    )
    if has_valid_backup:
        raise HTTPException(
            status_code=400,
            detail="A backup leader is configured; automatic succession applies instead.",
        )

    if not _can_user_recover(members, team.owner_id, actor.id):
        raise HTTPException(
            status_code=403,
            detail=(
                "Only a team manager (or the longest-standing member when no managers exist) "
                "is authorized to execute leadership recovery."
            ),
        )

    chosen_id = new_owner_id or actor.id
    if chosen_id == team.owner_id:
        raise HTTPException(
            status_code=400, detail="Select a different active team member as the new leader."
        )

    _execute_atomic_leadership_transfer(
        db,
        team,
        chosen_id,
        transfer_type=TransferType.RECOVERY,
        reason=f"Authorized leadership recovery by {actor.full_name} after leader inactivity",
        notify_all=True,
    )
    db.commit()
    return fetch_team_detail(db, team_id, actor)


def change_member_role(
    db: Session, team_id: int, target_user_id: int, new_role: TeamRole, actor: User
) -> TeamMemberResponse:
    _, my_membership = get_team_and_membership(team_id, actor, db)
    require_team_roles(my_membership, {TeamRole.OWNER}, action="change member roles")
    if new_role == TeamRole.OWNER:
        raise HTTPException(
            status_code=400, detail="Use ownership transfer to assign a new owner."
        )

    target = db.scalar(
        select(TeamMember)
        .options(selectinload(TeamMember.user))
        .where(TeamMember.team_id == team_id, TeamMember.user_id == target_user_id)
    )
    if target is None:
        raise HTTPException(status_code=404, detail="Team member not found.")
    if target.role == TeamRole.OWNER:
        raise HTTPException(status_code=400, detail="Transfer ownership instead of demoting owner.")

    target.role = new_role
    touch_leader_activity(db, team_id, actor.id)
    db.commit()
    db.refresh(target)
    return TeamMemberResponse(
        id=target.id,
        user_id=target.user_id,
        role=target.role,
        joined_at=target.joined_at,
        user=UserBrief.model_validate(target.user),
    )


def remove_team_member(db: Session, team_id: int, target_user_id: int, actor: User) -> None:
    team, my_membership = get_team_and_membership(team_id, actor, db)
    target = db.scalar(
        select(TeamMember).where(TeamMember.team_id == team_id, TeamMember.user_id == target_user_id)
    )
    if target is None:
        raise HTTPException(status_code=404, detail="Team member not found.")
    if target.role == TeamRole.OWNER:
        raise HTTPException(
            status_code=400,
            detail="Team owner cannot be removed. Transfer ownership first or delete the team.",
        )

    if target_user_id != actor.id:
        require_team_roles(
            my_membership, {TeamRole.OWNER, TeamRole.MANAGER}, action="remove team members"
        )
        if my_membership.role == TeamRole.MANAGER and target.role == TeamRole.MANAGER:
            raise HTTPException(
                status_code=403, detail="Only the team owner can remove another manager."
            )

    if team.backup_leader_id == target_user_id:
        team.backup_leader_id = None
        team.backup_prompt_dismissed_at = None

    db.delete(target)
    touch_leader_activity(db, team_id, actor.id)
    db.commit()


def transfer_team_ownership(
    db: Session, team_id: int, new_owner_id: int, actor: User
) -> TeamDetailResponse:
    stmt = select(Team).where(Team.id == team_id)
    if db.bind is not None and db.bind.dialect.name != "sqlite":
        stmt = stmt.with_for_update()
    team = db.scalar(stmt)
    if team is None:
        raise HTTPException(status_code=404, detail="Team not found.")

    _, my_membership = get_team_and_membership(team_id, actor, db)
    require_team_roles(my_membership, {TeamRole.OWNER}, action="transfer team ownership")
    if new_owner_id == actor.id:
        raise HTTPException(status_code=400, detail="You are already the owner of this team.")

    _execute_atomic_leadership_transfer(
        db,
        team,
        new_owner_id,
        transfer_type=TransferType.MANUAL,
        reason=f"Manual ownership transfer by {actor.full_name}",
        notify_all=True,
    )
    db.commit()
    return fetch_team_detail(db, team_id, actor)


async def update_team_image(
    db: Session, team_id: int, actor: User, file: UploadFile
) -> TeamSummaryResponse:
    team, membership = get_team_and_membership(team_id, actor, db)
    require_team_roles(
        membership, {TeamRole.OWNER, TeamRole.MANAGER}, action="update the team image"
    )
    image_url, public_id, _ = await upload_image_asset(
        file, folder="teams", max_bytes=MAX_AVATAR_BYTES
    )
    old_public_id = team.image_public_id
    team.image_url = image_url
    team.image_public_id = public_id
    touch_leader_activity(db, team.id, actor.id)
    try:
        db.commit()
    except Exception:
        db.rollback()
        if public_id:
            delete_image_asset(public_id)
        raise
    if old_public_id and old_public_id != public_id:
        delete_image_asset(old_public_id)
    db.refresh(team)
    team.owner = db.get(User, team.owner_id)
    team.backup_leader = db.get(User, team.backup_leader_id) if team.backup_leader_id else None
    count = db.scalar(select(func.count(TeamMember.id)).where(TeamMember.team_id == team.id)) or 1
    return serialize_team_summary(team, membership.role, count)


def delete_team_image(db: Session, team_id: int, actor: User) -> TeamSummaryResponse:
    team, membership = get_team_and_membership(team_id, actor, db)
    require_team_roles(
        membership, {TeamRole.OWNER, TeamRole.MANAGER}, action="delete the team image"
    )
    old_public_id = team.image_public_id
    team.image_url = None
    team.image_public_id = None
    touch_leader_activity(db, team.id, actor.id)
    db.commit()
    if old_public_id:
        delete_image_asset(old_public_id)
    db.refresh(team)
    team.owner = db.get(User, team.owner_id)
    team.backup_leader = db.get(User, team.backup_leader_id) if team.backup_leader_id else None
    count = db.scalar(select(func.count(TeamMember.id)).where(TeamMember.team_id == team.id)) or 1
    return serialize_team_summary(team, membership.role, count)


def delete_team_record(db: Session, team_id: int, actor: User) -> None:
    team, membership = get_team_and_membership(team_id, actor, db)
    require_team_roles(membership, {TeamRole.OWNER}, action="delete this team")
    public_ids = {
        pid
        for pid in db.scalars(
            select(WorkSubmissionAttachment.public_id).where(
                WorkSubmissionAttachment.team_id == team_id,
                WorkSubmissionAttachment.public_id.is_not(None),
            )
        ).all()
        if pid
    }
    public_ids.update(
        pid
        for pid in db.scalars(
            select(WorkSubmission.attachment_public_id).where(
                WorkSubmission.team_id == team_id,
                WorkSubmission.attachment_public_id.is_not(None),
            )
        ).all()
        if pid
    )
    if team.image_public_id:
        public_ids.add(team.image_public_id)
    db.delete(team)
    db.commit()
    for pid in public_ids:
        delete_image_asset(pid)


def _pick_successor_member(team: Team, other_members: list[TeamMember]) -> TeamMember:
    """Choose the next owner: valid backup leader -> senior manager -> senior member."""
    if team.backup_leader_id is not None:
        backup = next((m for m in other_members if m.user_id == team.backup_leader_id), None)
        if backup is not None:
            return backup

    def _join_sort_key(m: TeamMember):
        return (_as_utc(m.joined_at) or datetime.max.replace(tzinfo=timezone.utc), m.id)

    managers = [m for m in other_members if m.role == TeamRole.MANAGER]
    if managers:
        return min(managers, key=_join_sort_key)
    return min(other_members, key=_join_sort_key)


def _unlink_local_upload(url: str | None) -> None:
    if not url or not url.startswith("/uploads/"):
        return
    try:
        rel = url[len("/uploads/"):]
        candidate = (UPLOADS_DIR / rel).resolve()
        if str(candidate).startswith(str(UPLOADS_DIR.resolve())) and candidate.is_file():
            candidate.unlink(missing_ok=True)
    except Exception:
        pass


def delete_user_account(db: Session, user: User) -> None:
    """Permanently delete a user account while preserving team continuity and task details."""
    uid = user.id
    public_ids: set[str] = set()
    local_urls: list[str] = []

    if user.avatar_public_id:
        public_ids.add(user.avatar_public_id)
    if user.avatar_url:
        local_urls.append(user.avatar_url)

    if isinstance(user.appearance_settings, dict):
        bg_pid = user.appearance_settings.get("bg_image_public_id")
        if isinstance(bg_pid, str) and bg_pid:
            public_ids.add(bg_pid)
        bg_url = user.appearance_settings.get("bg_image_url")
        if isinstance(bg_url, str) and bg_url:
            local_urls.append(bg_url)

    # 1. Handle every team owned by this user
    owned_teams = db.scalars(
        select(Team)
        .options(selectinload(Team.members).selectinload(TeamMember.user))
        .where(Team.owner_id == uid)
    ).all()

    for team in owned_teams:
        other_members = [m for m in team.members if m.user_id != uid]
        if other_members:
            successor = _pick_successor_member(team, other_members)
            _execute_atomic_leadership_transfer(
                db,
                team,
                successor.user_id,
                transfer_type=TransferType.AUTOMATIC,
                reason=f"Automatic leadership transfer after {user.full_name} deleted their account",
                notify_all=True,
            )
            db.flush()
        else:
            # Solo team with no other members -> delete team & clean up its images
            for pid in db.scalars(
                select(WorkSubmissionAttachment.public_id).where(
                    WorkSubmissionAttachment.team_id == team.id,
                    WorkSubmissionAttachment.public_id.is_not(None),
                )
            ).all():
                if pid:
                    public_ids.add(pid)
            for pid in db.scalars(
                select(WorkSubmission.attachment_public_id).where(
                    WorkSubmission.team_id == team.id,
                    WorkSubmission.attachment_public_id.is_not(None),
                )
            ).all():
                if pid:
                    public_ids.add(pid)
            if team.image_public_id:
                public_ids.add(team.image_public_id)
            db.delete(team)
            db.flush()

    # 2. Clear backup_leader_id references on other teams
    db.execute(
        update(Team)
        .where(Team.backup_leader_id == uid)
        .values(backup_leader_id=None, backup_prompt_dismissed_at=None)
    )

    # 3. Unpause any tasks waiting on a pending transfer involving this user
    pending_transfers = db.scalars(
        select(TaskTransferRequest)
        .options(selectinload(TaskTransferRequest.task))
        .where(
            TaskTransferRequest.status == TaskTransferStatus.PENDING,
            or_(
                TaskTransferRequest.from_user_id == uid,
                TaskTransferRequest.to_user_id == uid,
            ),
        )
    ).all()
    for req in pending_transfers:
        task = req.task
        if task is not None and task.status == TaskStatus.PAUSED:
            resume = TaskStatus.IN_PROGRESS
            if (
                task.paused_from_status in {s.value for s in TaskStatus}
                and task.paused_from_status != TaskStatus.PAUSED.value
            ):
                resume = TaskStatus(task.paused_from_status)
            task.status = resume
            task.paused_from_status = None

    # 4. Preserve task details, blog posts, leadership history, and attachment metadata
    db.execute(update(Task).where(Task.created_by_id == uid).values(created_by_id=None))
    db.execute(update(Task).where(Task.assignee_id == uid).values(assignee_id=None))
    db.execute(update(Task).where(Task.completed_by_id == uid).values(completed_by_id=None))
    db.execute(update(BlogPost).where(BlogPost.author_id == uid).values(author_id=None))
    db.execute(
        update(LeadershipTransfer)
        .where(LeadershipTransfer.from_user_id == uid)
        .values(from_user_id=None)
    )
    db.execute(
        update(LeadershipTransfer)
        .where(LeadershipTransfer.to_user_id == uid)
        .values(to_user_id=None)
    )
    db.execute(
        update(WorkSubmissionAttachment)
        .where(WorkSubmissionAttachment.uploaded_by_id == uid)
        .values(uploaded_by_id=None)
    )
    db.execute(update(Message).where(Message.pinned_by_id == uid).values(pinned_by_id=None))
    db.execute(
        update(TaskTransferRequest)
        .where(TaskTransferRequest.reviewed_by_id == uid)
        .values(reviewed_by_id=None)
    )
    db.execute(
        update(ContributionRecord)
        .where(ContributionRecord.approved_by_id == uid)
        .values(approved_by_id=None)
    )

    # 5. Clean up direct user-owned relational rows and delete the user
    db.execute(
        delete(TeamInvitation).where(
            or_(TeamInvitation.invited_by_id == uid, TeamInvitation.invitee_id == uid)
        )
    )
    db.execute(
        delete(FriendRequest).where(
            or_(FriendRequest.sender_id == uid, FriendRequest.receiver_id == uid)
        )
    )
    db.execute(
        delete(Friend).where(or_(Friend.user_low_id == uid, Friend.user_high_id == uid))
    )
    db.execute(
        delete(TaskTransferRequest).where(
            or_(
                TaskTransferRequest.from_user_id == uid,
                TaskTransferRequest.to_user_id == uid,
            )
        )
    )
    db.execute(delete(ContributionRecord).where(ContributionRecord.user_id == uid))

    db.delete(user)
    db.commit()

    # 6. Delete user's Cloudinary assets (pfp, background, solo team images) and local fallbacks
    for pid in public_ids:
        delete_image_asset(pid)
    for url in local_urls:
        _unlink_local_upload(url)


def create_invitation(db: Session, team_id: int, identifier: str, actor: User) -> InvitationResponse:
    team, membership = get_team_and_membership(team_id, actor, db)
    require_team_roles(
        membership, {TeamRole.OWNER, TeamRole.MANAGER}, action="invite users to this team"
    )

    invitee = find_user_by_identifier(db, identifier)
    if invitee is None:
        raise HTTPException(
            status_code=404, detail="No registered user found with that username or email."
        )
    if invitee.id == actor.id:
        raise HTTPException(status_code=400, detail="You are already in this team.")

    if db.scalar(
        select(TeamMember).where(TeamMember.team_id == team_id, TeamMember.user_id == invitee.id)
    ):
        raise HTTPException(status_code=409, detail="That user is already a member of this team.")

    if db.scalar(
        select(TeamInvitation).where(
            TeamInvitation.team_id == team_id,
            TeamInvitation.invitee_id == invitee.id,
            TeamInvitation.status == InvitationStatus.PENDING,
        )
    ):
        raise HTTPException(
            status_code=409, detail="A pending invitation already exists for this user."
        )

    inv = TeamInvitation(
        team_id=team_id,
        invited_by_id=actor.id,
        invitee_id=invitee.id,
        status=InvitationStatus.PENDING,
    )
    db.add(inv)
    db.flush()
    create_notification_if_enabled(
        db,
        invitee.id,
        "team_activity",
        "team_invite",
        f"{actor.full_name} invited you to join '{team.name}'.",
        inv.id,
        user=invitee,
    )
    touch_leader_activity(db, team_id, actor.id)
    db.commit()

    loaded = db.scalar(
        select(TeamInvitation)
        .options(
            selectinload(TeamInvitation.team),
            selectinload(TeamInvitation.invited_by),
            selectinload(TeamInvitation.invitee),
        )
        .where(TeamInvitation.id == inv.id)
    )
    assert loaded is not None
    return serialize_invitation(loaded)


def list_invitations(
    db: Session, *, team_id: int | None = None, invitee_id: int | None = None, actor: User
) -> list[InvitationResponse]:
    stmt = select(TeamInvitation).options(
        selectinload(TeamInvitation.team),
        selectinload(TeamInvitation.invited_by),
        selectinload(TeamInvitation.invitee),
    )
    if team_id is not None:
        _, membership = get_team_and_membership(team_id, actor, db)
        require_team_roles(
            membership, {TeamRole.OWNER, TeamRole.MANAGER}, action="view team invitations"
        )
        stmt = stmt.where(TeamInvitation.team_id == team_id)
    elif invitee_id is not None:
        stmt = stmt.where(TeamInvitation.invitee_id == invitee_id)

    rows = db.scalars(
        stmt.where(TeamInvitation.status == InvitationStatus.PENDING).order_by(
            TeamInvitation.created_at.desc()
        )
    ).all()
    return [serialize_invitation(inv) for inv in rows]


def respond_to_invitation(
    db: Session, invitation_id: int, actor: User, *, accept: bool
) -> InvitationResponse:
    inv = db.scalar(
        select(TeamInvitation)
        .options(
            selectinload(TeamInvitation.team),
            selectinload(TeamInvitation.invited_by),
            selectinload(TeamInvitation.invitee),
        )
        .where(TeamInvitation.id == invitation_id)
    )
    if inv is None or inv.invitee_id != actor.id:
        raise HTTPException(status_code=404, detail="Invitation not found.")
    if inv.status != InvitationStatus.PENDING:
        raise HTTPException(
            status_code=400, detail=f"Invitation has already been {inv.status.value}."
        )

    inv.status = InvitationStatus.ACCEPTED if accept else InvitationStatus.REJECTED
    inv.responded_at = datetime.now(timezone.utc)

    if accept:
        exists = db.scalar(
            select(TeamMember).where(
                TeamMember.team_id == inv.team_id, TeamMember.user_id == actor.id
            )
        )
        if exists is None:
            db.add(TeamMember(team_id=inv.team_id, user_id=actor.id, role=TeamRole.MEMBER))
            if inv.team.backup_leader_id is None:
                inv.team.backup_prompt_dismissed_at = None

    db.commit()
    db.refresh(inv)
    return serialize_invitation(inv)


def cancel_team_invitation(db: Session, invitation_id: int, actor: User) -> None:
    inv = db.get(TeamInvitation, invitation_id)
    if inv is None:
        raise HTTPException(status_code=404, detail="Invitation not found.")
    _, membership = get_team_and_membership(inv.team_id, actor, db)
    require_team_roles(membership, {TeamRole.OWNER, TeamRole.MANAGER}, action="cancel invitations")
    if inv.status != InvitationStatus.PENDING:
        raise HTTPException(status_code=400, detail="Only pending invitations can be cancelled.")

    inv.status = InvitationStatus.CANCELLED
    inv.responded_at = datetime.now(timezone.utc)
    touch_leader_activity(db, inv.team_id, actor.id)
    db.commit()
