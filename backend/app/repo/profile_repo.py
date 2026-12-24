from collections import defaultdict
from datetime import datetime, timedelta, timezone

from fastapi import HTTPException
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, selectinload

from app.dtos.auth import UserBrief
from app.dtos.profile import (
    ActivityPoint,
    FriendItemResponse,
    FriendRequestResponse,
    NotificationListResponse,
    NotificationResponse,
    PersonalAnalyticsResponse,
    PublicProfileResponse,
    SubmissionBreakdownDTO,
    TeamWorkBreakdown,
    UserSearchResult,
)
from app.models import (
    DEFAULT_NOTIFICATION_SETTINGS,
    DEFAULT_VISIBILITY_SETTINGS,
    Friend,
    FriendRequest,
    FriendRequestStatus,
    Message,
    Notification,
    SubmissionStatus,
    Team,
    TeamMember,
    TeamRole,
    User,
    VisibilityLevel,
    WorkSubmission,
)

ANALYTICS_SECTIONS = {
    "teams_joined",
    "total_submissions",
    "completed_work",
    "pending_review",
    "submission_breakdown",
    "productivity_trends",
    "work_by_team",
}


def ordered_pair(user_a: int, user_b: int) -> tuple[int, int]:
    return (user_a, user_b) if user_a < user_b else (user_b, user_a)


def get_effective_visibility(user: User) -> dict[str, str]:
    merged = dict(DEFAULT_VISIBILITY_SETTINGS)
    if isinstance(user.visibility_settings, dict):
        for key, val in user.visibility_settings.items():
            if key in merged and isinstance(val, str):
                merged[key] = val
    return merged


def get_effective_notification_settings(user: User) -> dict[str, bool]:
    merged = dict(DEFAULT_NOTIFICATION_SETTINGS)
    if isinstance(user.notification_settings, dict):
        for key, val in user.notification_settings.items():
            if key in merged and isinstance(val, bool):
                merged[key] = val
    return merged


def create_notification_if_enabled(
    db: Session,
    user_id: int,
    category: str,
    notif_type: str,
    message: str,
    related_id: int | None = None,
    *,
    user: User | None = None,
) -> Notification | None:
    """Create a Notification ONLY if the recipient's preference for `category` is enabled."""
    target = user or db.get(User, user_id)
    if target is None:
        return None
    if not get_effective_notification_settings(target).get(category, True):
        return None
    notif = Notification(
        user_id=target.id,
        type=notif_type,
        message=message[:500],
        related_id=related_id,
    )
    db.add(notif)
    return notif


def can_view_section(mode: str, *, is_self: bool, is_friend: bool, shares_team: bool) -> bool:
    if is_self:
        return True
    if mode == VisibilityLevel.EVERYONE.value:
        return True
    if mode == VisibilityLevel.FRIENDS.value:
        return is_friend
    if mode == VisibilityLevel.TEAM_MEMBERS.value:
        return shares_team
    return False  # only_me


def _to_utc_date(dt: datetime):
    return dt.date() if dt.tzinfo is None else dt.astimezone(timezone.utc).date()


def compute_user_analytics(
    db: Session, user_id: int, time_range: str = "weekly"
) -> PersonalAnalyticsResponse:
    memberships = db.execute(
        select(TeamMember.team_id, TeamMember.role, Team.name)
        .join(Team, Team.id == TeamMember.team_id)
        .where(TeamMember.user_id == user_id)
    ).all()
    submission_rows = db.execute(
        select(
            WorkSubmission.team_id,
            WorkSubmission.status,
            WorkSubmission.submitted_at,
            Team.name,
        )
        .outerjoin(Team, Team.id == WorkSubmission.team_id)
        .where(WorkSubmission.user_id == user_id)
    ).all()
    message_timestamps = db.scalars(
        select(Message.created_at).where(Message.sender_id == user_id)
    ).all()

    total_friends = (
        db.scalar(
            select(func.count(Friend.id)).where(
                or_(Friend.user_low_id == user_id, Friend.user_high_id == user_id)
            )
        )
        or 0
    )

    total_subs = len(submission_rows)
    completed = sum(1 for _, st, _, _ in submission_rows if st == SubmissionStatus.COMPLETED)
    reviewed = sum(1 for _, st, _, _ in submission_rows if st == SubmissionStatus.REVIEWED)
    pending = sum(1 for _, st, _, _ in submission_rows if st == SubmissionStatus.PENDING)
    completion_rate = round((completed / total_subs) * 100, 1) if total_subs > 0 else 0.0

    today = datetime.now(timezone.utc).date()
    activity_series: list[ActivityPoint] = []
    if time_range == "weekly":
        sub_by_day: dict = defaultdict(int)
        msg_by_day: dict = defaultdict(int)
        for _, _, submitted_at, _ in submission_rows:
            sub_by_day[_to_utc_date(submitted_at)] += 1
        for created_at in message_timestamps:
            msg_by_day[_to_utc_date(created_at)] += 1
        for offset in range(6, -1, -1):
            day = today - timedelta(days=offset)
            subs, msgs = sub_by_day.get(day, 0), msg_by_day.get(day, 0)
            activity_series.append(
                ActivityPoint(
                    label=day.strftime("%a"),
                    date_key=day.isoformat(),
                    submissions=subs,
                    messages=msgs,
                    total_activity=subs + msgs,
                )
            )
    else:
        sub_dates = [_to_utc_date(submitted_at) for _, _, submitted_at, _ in submission_rows]
        msg_dates = [_to_utc_date(created_at) for created_at in message_timestamps]
        for bucket_idx in range(3, -1, -1):
            end = today - timedelta(days=bucket_idx * 7)
            start = end - timedelta(days=6)
            subs = sum(1 for d in sub_dates if start <= d <= end)
            msgs = sum(1 for d in msg_dates if start <= d <= end)
            activity_series.append(
                ActivityPoint(
                    label=start.strftime("%b %d"),
                    date_key=f"{start.isoformat()}..{end.isoformat()}",
                    submissions=subs,
                    messages=msgs,
                    total_activity=subs + msgs,
                )
            )

    team_map: dict[int, dict] = {
        team_id: {
            "team_id": team_id,
            "team_name": team_name,
            "total": 0,
            "completed": 0,
            "pending": 0,
            "reviewed": 0,
        }
        for team_id, _, team_name in memberships
    }
    for team_id, status_val, _, team_name in submission_rows:
        entry = team_map.setdefault(
            team_id,
            {
                "team_id": team_id,
                "team_name": team_name or f"Team #{team_id}",
                "total": 0,
                "completed": 0,
                "pending": 0,
                "reviewed": 0,
            },
        )
        entry["total"] += 1
        entry[status_val.value] += 1

    return PersonalAnalyticsResponse(
        range=time_range,
        total_teams_joined=len(memberships),
        owned_teams=sum(1 for _, role, _ in memberships if role == TeamRole.OWNER),
        total_submissions=total_subs,
        completed_submissions=completed,
        reviewed_submissions=reviewed,
        pending_submissions=pending,
        completion_rate=completion_rate,
        total_messages_sent=len(message_timestamps),
        total_friends=total_friends,
        activity_series=activity_series,
        submissions_by_team=[
            TeamWorkBreakdown(**e)
            for e in sorted(team_map.values(), key=lambda x: (-x["total"], x["team_name"]))
        ],
    )


def build_public_profile(
    db: Session, viewer: User, target_user_id: int, time_range: str = "weekly"
) -> PublicProfileResponse:
    target = db.get(User, target_user_id)
    if target is None:
        raise HTTPException(status_code=404, detail="User not found.")

    is_self = viewer.id == target.id
    is_friend = False
    relationship = "self" if is_self else "none"
    pending_request_id: int | None = None

    if not is_self:
        low_id, high_id = ordered_pair(viewer.id, target.id)
        if db.scalar(
            select(Friend.id).where(Friend.user_low_id == low_id, Friend.user_high_id == high_id)
        ):
            is_friend = True
            relationship = "friend"
        else:
            pending = db.scalar(
                select(FriendRequest).where(
                    FriendRequest.status == FriendRequestStatus.PENDING,
                    or_(
                        (FriendRequest.sender_id == viewer.id)
                        & (FriendRequest.receiver_id == target.id),
                        (FriendRequest.sender_id == target.id)
                        & (FriendRequest.receiver_id == viewer.id),
                    ),
                )
            )
            if pending is not None:
                pending_request_id = pending.id
                relationship = (
                    "request_sent" if pending.sender_id == viewer.id else "request_received"
                )

    shared_team: Team | None = None
    if not is_self:
        viewer_team_ids = select(TeamMember.team_id).where(TeamMember.user_id == viewer.id)
        shared_team = db.scalar(
            select(Team)
            .join(TeamMember, TeamMember.team_id == Team.id)
            .where(TeamMember.user_id == target.id, TeamMember.team_id.in_(viewer_team_ids))
            .limit(1)
        )
    shares_team = is_self or shared_team is not None

    settings = get_effective_visibility(target)
    visible = {
        section: can_view_section(
            mode, is_self=is_self, is_friend=is_friend, shares_team=shares_team
        )
        for section, mode in settings.items()
    }

    payload: dict = {
        "id": target.id,
        "username": target.username,
        "relationship": relationship,
        "pending_request_id": pending_request_id,
        "shares_team": shared_team is not None,
        "shared_team_id": shared_team.id if shared_team else None,
        "shared_team_name": shared_team.name if shared_team else None,
        "visible_sections": visible,
        "range": time_range,
    }

    if visible["basic_info"]:
        payload["full_name"] = target.full_name
        payload["avatar_url"] = target.avatar_url
        payload["job_title"] = target.job_title
    if visible["bio"]:
        payload["bio"] = target.bio

    if any(visible[key] for key in ANALYTICS_SECTIONS):
        stats = compute_user_analytics(db, target.id, time_range)
        if visible["teams_joined"]:
            payload["total_teams_joined"] = stats.total_teams_joined
            payload["owned_teams"] = stats.owned_teams
        if visible["total_submissions"]:
            payload["total_submissions"] = stats.total_submissions
            payload["total_messages_sent"] = stats.total_messages_sent
        if visible["completed_work"]:
            payload["completed_submissions"] = stats.completed_submissions
            payload["completion_rate"] = stats.completion_rate
        if visible["pending_review"]:
            payload["pending_submissions"] = stats.pending_submissions
            payload["reviewed_submissions"] = stats.reviewed_submissions
        if visible["submission_breakdown"]:
            payload["submission_breakdown"] = SubmissionBreakdownDTO(
                total=stats.total_submissions,
                completed=stats.completed_submissions,
                reviewed=stats.reviewed_submissions,
                pending=stats.pending_submissions,
            )
        if visible["productivity_trends"]:
            payload["activity_series"] = stats.activity_series
        if visible["work_by_team"]:
            payload["submissions_by_team"] = stats.submissions_by_team

    return PublicProfileResponse(**payload)


def search_registered_users(db: Session, viewer: User, q: str) -> list[UserSearchResult]:
    query = q.strip().lower()
    stmt = select(User).where(User.id != viewer.id)
    if query:
        pattern = f"%{query}%"
        stmt = stmt.where(
            or_(
                func.lower(User.username).like(pattern),
                func.lower(User.full_name).like(pattern),
                func.lower(User.email).like(pattern),
            )
        )

    users = db.scalars(stmt.order_by(User.full_name.asc()).limit(20)).all()
    if not users:
        return []

    found_ids = [u.id for u in users]
    friend_rows = db.scalars(
        select(Friend).where(or_(Friend.user_low_id == viewer.id, Friend.user_high_id == viewer.id))
    ).all()
    friend_ids = {
        r.user_high_id if r.user_low_id == viewer.id else r.user_low_id for r in friend_rows
    }

    viewer_team_ids = select(TeamMember.team_id).where(TeamMember.user_id == viewer.id)
    teammate_ids = set(
        db.scalars(
            select(TeamMember.user_id).where(
                TeamMember.user_id.in_(found_ids),
                TeamMember.team_id.in_(viewer_team_ids),
            )
        ).all()
    )

    pending_reqs = db.scalars(
        select(FriendRequest).where(
            FriendRequest.status == FriendRequestStatus.PENDING,
            or_(
                (FriendRequest.sender_id == viewer.id) & (FriendRequest.receiver_id.in_(found_ids)),
                (FriendRequest.receiver_id == viewer.id) & (FriendRequest.sender_id.in_(found_ids)),
            ),
        )
    ).all()
    sent_map = {r.receiver_id: r.id for r in pending_reqs if r.sender_id == viewer.id}
    received_map = {r.sender_id: r.id for r in pending_reqs if r.receiver_id == viewer.id}

    results: list[UserSearchResult] = []
    for u in users:
        is_friend = u.id in friend_ids
        shares_team = u.id in teammate_ids
        vis = get_effective_visibility(u)
        show_basic = can_view_section(
            vis["basic_info"], is_self=False, is_friend=is_friend, shares_team=shares_team
        )
        show_bio = can_view_section(
            vis["bio"], is_self=False, is_friend=is_friend, shares_team=shares_team
        )

        if is_friend:
            rel, req_id = "friend", None
        elif u.id in sent_map:
            rel, req_id = "request_sent", sent_map[u.id]
        elif u.id in received_map:
            rel, req_id = "request_received", received_map[u.id]
        else:
            rel, req_id = "none", None

        results.append(
            UserSearchResult(
                id=u.id,
                full_name=u.full_name if show_basic else f"@{u.username}",
                username=u.username,
                avatar_url=u.avatar_url if show_basic else None,
                job_title=u.job_title if show_basic else "",
                bio=u.bio if show_bio else "",
                relationship=rel,
                pending_request_id=req_id,
            )
        )
    return results


def serialize_friend_request(req: FriendRequest) -> FriendRequestResponse:
    return FriendRequestResponse(
        id=req.id,
        sender=UserBrief.model_validate(req.sender),
        receiver=UserBrief.model_validate(req.receiver),
        status=req.status,
        created_at=req.created_at,
        responded_at=req.responded_at,
    )


def list_user_friends(db: Session, user: User) -> list[FriendItemResponse]:
    rows = db.scalars(
        select(Friend)
        .options(selectinload(Friend.user_low), selectinload(Friend.user_high))
        .where(or_(Friend.user_low_id == user.id, Friend.user_high_id == user.id))
        .order_by(Friend.created_at.desc())
    ).all()
    return [
        FriendItemResponse(
            friendship_id=r.id,
            user=UserBrief.model_validate(r.user_high if r.user_low_id == user.id else r.user_low),
            bio=(r.user_high if r.user_low_id == user.id else r.user_low).bio,
            since=r.created_at,
        )
        for r in rows
    ]


def list_pending_friend_requests(
    db: Session, user: User
) -> dict[str, list[FriendRequestResponse]]:
    incoming = db.scalars(
        select(FriendRequest)
        .options(selectinload(FriendRequest.sender), selectinload(FriendRequest.receiver))
        .where(
            FriendRequest.receiver_id == user.id,
            FriendRequest.status == FriendRequestStatus.PENDING,
        )
        .order_by(FriendRequest.created_at.desc())
    ).all()
    outgoing = db.scalars(
        select(FriendRequest)
        .options(selectinload(FriendRequest.sender), selectinload(FriendRequest.receiver))
        .where(
            FriendRequest.sender_id == user.id,
            FriendRequest.status == FriendRequestStatus.PENDING,
        )
        .order_by(FriendRequest.created_at.desc())
    ).all()
    return {
        "incoming": [serialize_friend_request(r) for r in incoming],
        "outgoing": [serialize_friend_request(r) for r in outgoing],
    }


def create_friend_request(db: Session, sender: User, receiver_id: int) -> FriendRequestResponse:
    if receiver_id == sender.id:
        raise HTTPException(status_code=400, detail="You cannot send a friend request to yourself.")
    receiver = db.get(User, receiver_id)
    if receiver is None:
        raise HTTPException(status_code=404, detail="User not found.")

    low_id, high_id = ordered_pair(sender.id, receiver.id)
    if db.scalar(select(Friend.id).where(Friend.user_low_id == low_id, Friend.user_high_id == high_id)):
        raise HTTPException(status_code=409, detail="You are already friends with this user.")

    if db.scalar(
        select(FriendRequest.id).where(
            FriendRequest.status == FriendRequestStatus.PENDING,
            or_(
                (FriendRequest.sender_id == sender.id) & (FriendRequest.receiver_id == receiver.id),
                (FriendRequest.sender_id == receiver.id) & (FriendRequest.receiver_id == sender.id),
            ),
        )
    ):
        raise HTTPException(
            status_code=409, detail="A pending friend request already exists between you and this user."
        )

    req = FriendRequest(
        sender_id=sender.id, receiver_id=receiver.id, status=FriendRequestStatus.PENDING
    )
    db.add(req)
    db.flush()
    create_notification_if_enabled(
        db,
        receiver.id,
        "team_activity",
        "friend_request",
        f"{sender.full_name} sent you a friend request.",
        req.id,
        user=receiver,
    )
    db.commit()
    db.refresh(req)
    req.sender = sender
    req.receiver = receiver
    return serialize_friend_request(req)


def respond_friend_request(
    db: Session, request_id: int, actor: User, *, accept: bool
) -> FriendRequestResponse:
    req = db.scalar(
        select(FriendRequest)
        .options(selectinload(FriendRequest.sender), selectinload(FriendRequest.receiver))
        .where(FriendRequest.id == request_id)
    )
    if req is None or req.receiver_id != actor.id:
        raise HTTPException(status_code=404, detail="Friend request not found.")
    if req.status != FriendRequestStatus.PENDING:
        raise HTTPException(
            status_code=400, detail=f"Friend request has already been {req.status.value}."
        )

    req.status = FriendRequestStatus.ACCEPTED if accept else FriendRequestStatus.REJECTED
    req.responded_at = datetime.now(timezone.utc)
    if accept:
        low_id, high_id = ordered_pair(req.sender_id, req.receiver_id)
        if not db.scalar(
            select(Friend.id).where(Friend.user_low_id == low_id, Friend.user_high_id == high_id)
        ):
            db.add(Friend(user_low_id=low_id, user_high_id=high_id))

    db.commit()
    db.refresh(req)
    return serialize_friend_request(req)


def delete_friendship(db: Session, user: User, friend_user_id: int) -> None:
    if friend_user_id == user.id:
        raise HTTPException(status_code=400, detail="Invalid friend user ID.")
    low_id, high_id = ordered_pair(user.id, friend_user_id)
    row = db.scalar(
        select(Friend).where(Friend.user_low_id == low_id, Friend.user_high_id == high_id)
    )
    if row is None:
        raise HTTPException(status_code=404, detail="Friendship not found.")
    db.delete(row)
    db.commit()


def list_notifications(db: Session, user: User, limit: int = 30) -> NotificationListResponse:
    rows = db.scalars(
        select(Notification)
        .where(Notification.user_id == user.id)
        .order_by(Notification.created_at.desc(), Notification.id.desc())
        .limit(limit)
    ).all()
    unread = (
        db.scalar(
            select(func.count(Notification.id)).where(
                Notification.user_id == user.id, Notification.is_read.is_(False)
            )
        )
        or 0
    )
    return NotificationListResponse(
        unread_count=unread,
        items=[
            NotificationResponse(
                id=n.id,
                type=n.type,
                message=n.message,
                related_id=n.related_id,
                is_read=n.is_read,
                created_at=n.created_at,
            )
            for n in rows
        ],
    )


def mark_notifications_read(
    db: Session, user: User, notification_ids: list[int] | None = None
) -> None:
    stmt = select(Notification).where(
        Notification.user_id == user.id, Notification.is_read.is_(False)
    )
    if notification_ids:
        stmt = stmt.where(Notification.id.in_(notification_ids))
    unread_rows = db.scalars(stmt).all()
    for n in unread_rows:
        n.is_read = True
    db.commit()
