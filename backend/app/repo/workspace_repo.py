from datetime import datetime, timedelta, timezone
from pathlib import Path

from fastapi import HTTPException, UploadFile
from sqlalchemy import or_, select, update
from sqlalchemy.orm import Session, selectinload

from app.dtos.auth import UserBrief
from app.dtos.workspace import (
    BlogPostCreateRequest,
    BlogPostResponse,
    BlogPostUpdateRequest,
    ContributionRecordResponse,
    MemberContributionSummary,
    MessageResponse,
    SubmissionAttachmentResponse,
    SubmissionResponse,
    TaskCreateRequest,
    TaskResponse,
    TaskTransferCreateRequest,
    TaskTransferResponse,
    TaskUpdateRequest,
    TeamActivityItem,
    TeamContributionsResponse,
)
from app.models import (
    BlogPost,
    ContributionActionType,
    ContributionRecord,
    Message,
    SubmissionStatus,
    Task,
    TaskPriority,
    TaskStatus,
    TaskTransferRequest,
    TaskTransferStatus,
    TaskType,
    TeamMember,
    TeamRole,
    User,
    WorkSubmission,
    WorkSubmissionAttachment,
)
from app.repo.auth_repo import (
    ALLOWED_ATTACHMENT_EXTENSIONS,
    ALLOWED_IMAGE_EXTENSIONS,
    MAX_ATTACHMENT_BYTES,
    delete_image_asset,
    get_team_and_membership,
    require_team_roles,
    save_upload,
    upload_image_asset,
)
from app.repo.profile_repo import create_notification_if_enabled
from app.repo.team_repo import touch_leader_activity

DEADLINE_THRESHOLDS: list[tuple[str, timedelta]] = [
    ("48h", timedelta(hours=48)),
    ("24h", timedelta(hours=24)),
    ("5h", timedelta(hours=5)),
    ("1h", timedelta(hours=1)),
    ("10m", timedelta(minutes=10)),
]


def _serialize_submission(sub: WorkSubmission) -> SubmissionResponse:
    atts = list(sub.attachments or [])
    first_url = atts[0].url if atts else sub.attachment_url
    first_name = atts[0].file_name if atts else sub.attachment_name
    return SubmissionResponse(
        id=sub.id,
        team_id=sub.team_id,
        user_id=sub.user_id,
        author=UserBrief.model_validate(sub.user),
        title=sub.title,
        description=sub.description,
        attachment_url=first_url,
        attachment_name=first_name,
        attachments=[
            SubmissionAttachmentResponse(
                id=a.id,
                url=a.url,
                file_name=a.file_name,
                is_image=bool(a.is_image),
                created_at=a.created_at,
            )
            for a in atts
        ],
        status=sub.status,
        reviewer_note=sub.reviewer_note,
        submitted_at=sub.submitted_at,
        updated_at=sub.updated_at,
    )


async def _upload_submission_files(
    files: list[UploadFile],
) -> list[tuple[str, str | None, str, bool]]:
    """Upload one or more independent submission attachments without deleting older ones."""
    valid_files = [f for f in files if f is not None and f.filename]
    uploaded: list[tuple[str, str | None, str, bool]] = []
    try:
        for f in valid_files:
            ext = Path(f.filename or "").suffix.lower()
            if ext in ALLOWED_IMAGE_EXTENSIONS:
                url, pid, clean_name = await upload_image_asset(
                    f, folder="attachments", max_bytes=MAX_ATTACHMENT_BYTES
                )
                uploaded.append((url, pid, clean_name, True))
            else:
                url, clean_name = await save_upload(
                    f,
                    subdir="attachments",
                    allowed_extensions=ALLOWED_ATTACHMENT_EXTENSIONS,
                    max_bytes=MAX_ATTACHMENT_BYTES,
                )
                uploaded.append((url, None, clean_name, False))
    except Exception:
        for _, pid, _, _ in uploaded:
            if pid:
                delete_image_asset(pid)
        raise
    return uploaded


def _sync_submission_legacy_fields(sub: WorkSubmission) -> None:
    if sub.attachments:
        first = sub.attachments[0]
        sub.attachment_url = first.url
        sub.attachment_public_id = first.public_id
        sub.attachment_name = first.file_name
    else:
        sub.attachment_url = None
        sub.attachment_public_id = None
        sub.attachment_name = None


async def create_submission_record(
    db: Session,
    team_id: int,
    user: User,
    title: str,
    description: str,
    files: list[UploadFile],
) -> SubmissionResponse:
    get_team_and_membership(team_id, user, db)
    clean_title = title.strip()
    clean_desc = description.strip()
    if len(clean_title) < 2:
        raise HTTPException(status_code=400, detail="Work title must be at least 2 characters.")
    if len(clean_desc) < 2:
        raise HTTPException(status_code=400, detail="Work description is required.")

    uploaded = await _upload_submission_files(files)
    first_url, first_pid, first_name = (
        (uploaded[0][0], uploaded[0][1], uploaded[0][2]) if uploaded else (None, None, None)
    )

    sub = WorkSubmission(
        team_id=team_id,
        user_id=user.id,
        title=clean_title,
        description=clean_desc,
        attachment_url=first_url,
        attachment_public_id=first_pid,
        attachment_name=first_name,
        status=SubmissionStatus.PENDING,
    )
    db.add(sub)
    db.flush()

    for url, pid, clean_name, is_img in uploaded:
        db.add(
            WorkSubmissionAttachment(
                submission_id=sub.id,
                team_id=team_id,
                uploaded_by_id=user.id,
                url=url,
                public_id=pid,
                file_name=clean_name,
                is_image=is_img,
            )
        )

    _record_contribution(
        db,
        team_id=team_id,
        user_id=user.id,
        approved_by_id=user.id,
        action_type=ContributionActionType.WORK_SUBMITTED,
        reference_type="submission",
        reference_id=sub.id,
        summary=f"Submitted work: {clean_title}",
        points=1,
    )
    touch_leader_activity(db, team_id, user.id)
    try:
        db.commit()
    except Exception:
        db.rollback()
        for _, pid, _, _ in uploaded:
            if pid:
                delete_image_asset(pid)
        raise

    loaded = db.scalar(
        select(WorkSubmission)
        .options(selectinload(WorkSubmission.user), selectinload(WorkSubmission.attachments))
        .where(WorkSubmission.id == sub.id)
        .execution_options(populate_existing=True)
    )
    assert loaded is not None
    return _serialize_submission(loaded)


async def append_submission_attachments(
    db: Session,
    team_id: int,
    submission_id: int,
    actor: User,
    files: list[UploadFile],
) -> SubmissionResponse:
    """Append additional independent attachments to an existing submission without replacing old ones."""
    get_team_and_membership(team_id, actor, db)
    sub = db.scalar(
        select(WorkSubmission)
        .options(selectinload(WorkSubmission.user), selectinload(WorkSubmission.attachments))
        .where(WorkSubmission.id == submission_id, WorkSubmission.team_id == team_id)
    )
    if sub is None:
        raise HTTPException(status_code=404, detail="Work submission not found.")
    if sub.user_id != actor.id:
        raise HTTPException(
            status_code=403,
            detail="Only the submission author can add attachments to this submission.",
        )

    valid_files = [f for f in files if f is not None and f.filename]
    if not valid_files:
        raise HTTPException(status_code=400, detail="Please attach at least one file.")

    uploaded = await _upload_submission_files(valid_files)
    for url, pid, clean_name, is_img in uploaded:
        sub.attachments.append(
            WorkSubmissionAttachment(
                submission_id=sub.id,
                team_id=team_id,
                uploaded_by_id=actor.id,
                url=url,
                public_id=pid,
                file_name=clean_name,
                is_image=is_img,
            )
        )
    _sync_submission_legacy_fields(sub)
    touch_leader_activity(db, team_id, actor.id)
    try:
        db.commit()
    except Exception:
        db.rollback()
        for _, pid, _, _ in uploaded:
            if pid:
                delete_image_asset(pid)
        raise

    loaded = db.scalar(
        select(WorkSubmission)
        .options(selectinload(WorkSubmission.user), selectinload(WorkSubmission.attachments))
        .where(WorkSubmission.id == sub.id)
        .execution_options(populate_existing=True)
    )
    assert loaded is not None
    return _serialize_submission(loaded)


def remove_submission_attachment(
    db: Session,
    team_id: int,
    submission_id: int,
    attachment_id: int,
    actor: User,
) -> SubmissionResponse:
    """Explicitly remove a single attachment and delete its Cloudinary image asset."""
    _, membership = get_team_and_membership(team_id, actor, db)
    sub = db.scalar(
        select(WorkSubmission)
        .options(selectinload(WorkSubmission.user), selectinload(WorkSubmission.attachments))
        .where(WorkSubmission.id == submission_id, WorkSubmission.team_id == team_id)
    )
    if sub is None:
        raise HTTPException(status_code=404, detail="Work submission not found.")
    if sub.user_id != actor.id and membership.role not in {TeamRole.OWNER, TeamRole.MANAGER}:
        raise HTTPException(
            status_code=403,
            detail="Only the submission author or team owner/manager can remove attachments.",
        )

    target = next((a for a in sub.attachments if a.id == attachment_id), None)
    if target is None:
        raise HTTPException(status_code=404, detail="Attachment not found on this submission.")

    old_pid = target.public_id
    sub.attachments.remove(target)
    db.delete(target)
    _sync_submission_legacy_fields(sub)
    touch_leader_activity(db, team_id, actor.id)
    db.commit()

    if old_pid:
        delete_image_asset(old_pid)

    loaded = db.scalar(
        select(WorkSubmission)
        .options(selectinload(WorkSubmission.user), selectinload(WorkSubmission.attachments))
        .where(WorkSubmission.id == sub.id)
        .execution_options(populate_existing=True)
    )
    assert loaded is not None
    return _serialize_submission(loaded)


def delete_submission_record(
    db: Session, team_id: int, submission_id: int, actor: User
) -> None:
    """Permanently delete a submission and clean up all of its Cloudinary image attachments."""
    _, membership = get_team_and_membership(team_id, actor, db)
    sub = db.scalar(
        select(WorkSubmission)
        .options(selectinload(WorkSubmission.attachments))
        .where(WorkSubmission.id == submission_id, WorkSubmission.team_id == team_id)
    )
    if sub is None:
        raise HTTPException(status_code=404, detail="Work submission not found.")
    if sub.user_id != actor.id and membership.role not in {TeamRole.OWNER, TeamRole.MANAGER}:
        raise HTTPException(
            status_code=403,
            detail="Only the submission author or team owner/manager can delete this submission.",
        )

    public_ids = {a.public_id for a in sub.attachments if a.public_id}
    if sub.attachment_public_id:
        public_ids.add(sub.attachment_public_id)

    db.delete(sub)
    touch_leader_activity(db, team_id, actor.id)
    db.commit()

    for pid in public_ids:
        delete_image_asset(pid)


def list_submissions(
    db: Session, team_id: int, user: User, *, mine_only: bool
) -> list[SubmissionResponse]:
    get_team_and_membership(team_id, user, db)
    stmt = (
        select(WorkSubmission)
        .options(selectinload(WorkSubmission.user), selectinload(WorkSubmission.attachments))
        .where(WorkSubmission.team_id == team_id)
    )
    if mine_only:
        stmt = stmt.where(WorkSubmission.user_id == user.id)
    rows = db.scalars(stmt.order_by(WorkSubmission.submitted_at.desc())).all()
    return [_serialize_submission(sub) for sub in rows]


def update_submission_record(
    db: Session,
    team_id: int,
    submission_id: int,
    new_status: SubmissionStatus,
    reviewer_note: str | None,
    actor: User,
) -> SubmissionResponse:
    team, membership = get_team_and_membership(team_id, actor, db)
    require_team_roles(
        membership,
        {TeamRole.OWNER, TeamRole.MANAGER},
        action="review or update work submission status",
    )

    sub = db.scalar(
        select(WorkSubmission)
        .options(selectinload(WorkSubmission.user), selectinload(WorkSubmission.attachments))
        .where(WorkSubmission.id == submission_id, WorkSubmission.team_id == team_id)
    )
    if sub is None:
        raise HTTPException(status_code=404, detail="Work submission not found.")

    prev_status = sub.status
    sub.status = new_status
    if reviewer_note is not None:
        sub.reviewer_note = reviewer_note.strip() or None

    if new_status == SubmissionStatus.COMPLETED and prev_status != SubmissionStatus.COMPLETED:
        _record_contribution(
            db,
            team_id=team_id,
            user_id=sub.user_id,
            approved_by_id=actor.id,
            action_type=ContributionActionType.WORK_COMPLETED,
            reference_type="submission",
            reference_id=sub.id,
            summary=f"Work completed: {sub.title}",
            points=2,
        )

    if sub.user_id != actor.id:
        create_notification_if_enabled(
            db,
            sub.user_id,
            "team_activity",
            "submission_status",
            f"Your work '{sub.title}' in '{team.name}' was marked as {new_status.value}.",
            sub.id,
            user=sub.user,
        )
    touch_leader_activity(db, team_id, actor.id)
    db.commit()
    db.refresh(sub)
    return _serialize_submission(sub)


EDIT_WINDOW_MINUTES = 5


def _as_utc(dt: datetime) -> datetime:
    return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt.astimezone(timezone.utc)


def _serialize_message(m: Message) -> MessageResponse:
    return MessageResponse(
        id=m.id,
        team_id=m.team_id,
        sender_id=m.sender_id,
        sender=UserBrief.model_validate(m.sender),
        content="" if m.is_unsent else m.content,
        edited_at=m.edited_at,
        is_unsent=bool(m.is_unsent),
        is_pinned=bool(m.is_pinned),
        pinned_at=m.pinned_at,
        pinned_by=UserBrief.model_validate(m.pinned_by) if m.pinned_by else None,
        created_at=m.created_at,
    )


def list_messages(db: Session, team_id: int, user: User, limit: int) -> list[MessageResponse]:
    get_team_and_membership(team_id, user, db)
    recent = db.scalars(
        select(Message)
        .options(selectinload(Message.sender), selectinload(Message.pinned_by))
        .where(Message.team_id == team_id)
        .order_by(Message.created_at.desc(), Message.id.desc())
        .limit(limit)
    ).all()
    recent.reverse()
    return [_serialize_message(m) for m in recent]


def create_message(db: Session, team_id: int, user: User, content: str) -> MessageResponse:
    get_team_and_membership(team_id, user, db)
    cleaned = content.strip()
    if not cleaned:
        raise HTTPException(status_code=400, detail="Message cannot be empty.")

    msg = Message(team_id=team_id, sender_id=user.id, content=cleaned)
    db.add(msg)
    touch_leader_activity(db, team_id, user.id)
    db.commit()
    db.refresh(msg)
    msg.sender = user
    msg.pinned_by = None
    return _serialize_message(msg)


def set_message_pin(
    db: Session, team_id: int, message_id: int, is_pinned: bool, user: User
) -> MessageResponse:
    get_team_and_membership(team_id, user, db)
    msg = db.scalar(
        select(Message)
        .options(selectinload(Message.sender), selectinload(Message.pinned_by))
        .where(Message.id == message_id, Message.team_id == team_id)
    )
    if msg is None:
        raise HTTPException(status_code=404, detail="Message not found.")
    if is_pinned and msg.is_unsent:
        raise HTTPException(status_code=400, detail="Unsent messages cannot be pinned.")

    msg.is_pinned = is_pinned
    msg.pinned_at = datetime.now(timezone.utc) if is_pinned else None
    msg.pinned_by_id = user.id if is_pinned else None
    touch_leader_activity(db, team_id, user.id)
    db.commit()
    db.refresh(msg)
    msg.pinned_by = user if is_pinned else None
    return _serialize_message(msg)


def edit_message(
    db: Session, team_id: int, message_id: int, content: str, user: User
) -> MessageResponse:
    get_team_and_membership(team_id, user, db)
    msg = db.scalar(
        select(Message)
        .options(selectinload(Message.sender), selectinload(Message.pinned_by))
        .where(Message.id == message_id, Message.team_id == team_id)
    )
    if msg is None:
        raise HTTPException(status_code=404, detail="Message not found.")
    if msg.sender_id != user.id:
        raise HTTPException(status_code=403, detail="You can only edit your own messages.")
    if msg.is_unsent:
        raise HTTPException(status_code=400, detail="Unsent messages cannot be edited.")

    now = datetime.now(timezone.utc)
    if (now - _as_utc(msg.created_at)) > timedelta(minutes=EDIT_WINDOW_MINUTES):
        raise HTTPException(
            status_code=400,
            detail=f"Messages can only be edited within {EDIT_WINDOW_MINUTES} minutes of sending.",
        )

    cleaned = content.strip()
    if not cleaned:
        raise HTTPException(status_code=400, detail="Message cannot be empty.")

    msg.content = cleaned
    msg.edited_at = now
    touch_leader_activity(db, team_id, user.id)
    db.commit()
    db.refresh(msg)
    return _serialize_message(msg)


def unsend_message(db: Session, team_id: int, message_id: int, user: User) -> MessageResponse:
    get_team_and_membership(team_id, user, db)
    msg = db.scalar(
        select(Message)
        .options(selectinload(Message.sender), selectinload(Message.pinned_by))
        .where(Message.id == message_id, Message.team_id == team_id)
    )
    if msg is None:
        raise HTTPException(status_code=404, detail="Message not found.")
    if msg.sender_id != user.id:
        raise HTTPException(status_code=403, detail="You can only unsend your own messages.")

    msg.is_unsent = True
    msg.content = ""
    msg.is_pinned = False
    msg.pinned_at = None
    msg.pinned_by_id = None
    touch_leader_activity(db, team_id, user.id)
    db.commit()
    db.refresh(msg)
    msg.pinned_by = None
    return _serialize_message(msg)


def delete_message(db: Session, team_id: int, message_id: int, user: User) -> None:
    _, membership = get_team_and_membership(team_id, user, db)
    msg = db.scalar(
        select(Message).where(Message.id == message_id, Message.team_id == team_id)
    )
    if msg is None:
        raise HTTPException(status_code=404, detail="Message not found.")
    if msg.sender_id != user.id and membership.role not in {TeamRole.OWNER, TeamRole.MANAGER}:
        raise HTTPException(
            status_code=403, detail="Only the sender or team owner/manager can delete this message."
        )

    db.delete(msg)
    touch_leader_activity(db, team_id, user.id)
    db.commit()


def list_activity(db: Session, team_id: int, user: User, limit: int) -> list[TeamActivityItem]:
    get_team_and_membership(team_id, user, db)

    submissions = db.scalars(
        select(WorkSubmission)
        .options(selectinload(WorkSubmission.user))
        .where(WorkSubmission.team_id == team_id)
        .order_by(WorkSubmission.submitted_at.desc())
        .limit(15)
    ).all()
    members = db.scalars(
        select(TeamMember)
        .options(selectinload(TeamMember.user))
        .where(TeamMember.team_id == team_id)
        .order_by(TeamMember.joined_at.desc())
        .limit(10)
    ).all()

    items: list[TeamActivityItem] = [
        TeamActivityItem(
            id=f"sub-{s.id}",
            type="submission",
            actor=UserBrief.model_validate(s.user),
            title=f"Submitted work: {s.title}",
            detail=s.description[:140],
            status=s.status.value,
            timestamp=s.submitted_at,
        )
        for s in submissions
    ]
    items.extend(
        TeamActivityItem(
            id=f"mem-{mem.id}",
            type="member_joined",
            actor=UserBrief.model_validate(mem.user),
            title=f"Joined the team as {mem.role.value}",
            detail=f"@{mem.user.username}",
            status=mem.role.value,
            timestamp=mem.joined_at,
        )
        for mem in members
    )
    items.sort(key=lambda i: i.timestamp, reverse=True)
    return items[:limit]


# ---------------------------------------------------------------------------
# Phase 2: Contribution Helper, Tasks & Pause-and-Review Transfers
# ---------------------------------------------------------------------------


def _record_contribution(
    db: Session,
    *,
    team_id: int,
    user_id: int,
    action_type: ContributionActionType,
    summary: str,
    points: int = 1,
    reference_type: str | None = None,
    reference_id: int | None = None,
    approved_by_id: int | None = None,
) -> ContributionRecord:
    rec = ContributionRecord(
        team_id=team_id,
        user_id=user_id,
        approved_by_id=approved_by_id,
        action_type=action_type,
        reference_type=reference_type,
        reference_id=reference_id,
        summary=summary[:255],
        points=points,
    )
    db.add(rec)
    return rec


def _notify_team_leaders(
    db: Session,
    team_id: int,
    category: str,
    notif_type: str,
    message: str,
    related_id: int | None = None,
    *,
    exclude_user_id: int | None = None,
) -> None:
    leaders = db.scalars(
        select(TeamMember)
        .options(selectinload(TeamMember.user))
        .where(
            TeamMember.team_id == team_id,
            TeamMember.role.in_([TeamRole.OWNER, TeamRole.MANAGER]),
        )
    ).all()
    for mem in leaders:
        if exclude_user_id is not None and mem.user_id == exclude_user_id:
            continue
        create_notification_if_enabled(
            db, mem.user_id, category, notif_type, message, related_id, user=mem.user
        )


def _initial_notified_thresholds(
    deadline: datetime | None, now: datetime | None = None
) -> list[str]:
    """Pre-mark thresholds already passed at creation/reschedule to avoid retroactive spam."""
    if deadline is None:
        return []
    current = now or datetime.now(timezone.utc)
    remaining = _as_utc(deadline) - current
    if remaining <= timedelta(0):
        return [key for key, _ in DEADLINE_THRESHOLDS]
    skipped: list[str] = []
    for key, delta in DEADLINE_THRESHOLDS:
        if remaining <= delta:
            # Keep 10m urgent alert eligible if task is within the final 10 minutes
            if key == "10m":
                continue
            skipped.append(key)
    return skipped


def _serialize_task(task: Task, now: datetime | None = None) -> TaskResponse:
    current = now or datetime.now(timezone.utc)
    is_urgent_10m = False
    is_overdue = False
    if task.deadline is not None and task.status != TaskStatus.COMPLETED:
        remaining = _as_utc(task.deadline) - current
        is_overdue = remaining <= timedelta(0)
        is_urgent_10m = timedelta(0) < remaining <= timedelta(minutes=10)

    thresholds = [t for t in (task.notified_thresholds or []) if isinstance(t, str)]
    return TaskResponse(
        id=task.id,
        team_id=task.team_id,
        task_type=task.task_type,
        title=task.title,
        description=task.description,
        priority=task.priority,
        status=task.status,
        paused_from_status=task.paused_from_status,
        deadline=task.deadline,
        notified_thresholds=thresholds,
        is_deadline_urgent_10m=is_urgent_10m,
        is_overdue=is_overdue,
        created_by=UserBrief.model_validate(task.created_by) if task.created_by else None,
        assignee=UserBrief.model_validate(task.assignee) if task.assignee else None,
        completed_by=UserBrief.model_validate(task.completed_by) if task.completed_by else None,
        claimed_at=task.claimed_at,
        completed_at=task.completed_at,
        created_at=task.created_at,
        updated_at=task.updated_at,
    )


def _load_task_with_users(db: Session, team_id: int, task_id: int) -> Task | None:
    return db.scalar(
        select(Task)
        .options(
            selectinload(Task.created_by),
            selectinload(Task.assignee),
            selectinload(Task.completed_by),
        )
        .where(Task.id == task_id, Task.team_id == team_id)
        .execution_options(populate_existing=True)
    )


def list_tasks(
    db: Session,
    team_id: int,
    user: User,
    *,
    task_type: TaskType | None = None,
    status_filter: TaskStatus | None = None,
    mine_only: bool = False,
) -> list[TaskResponse]:
    get_team_and_membership(team_id, user, db)
    evaluate_due_task_deadlines(db, team_id=team_id)
    stmt = (
        select(Task)
        .options(
            selectinload(Task.created_by),
            selectinload(Task.assignee),
            selectinload(Task.completed_by),
        )
        .where(Task.team_id == team_id)
    )
    if task_type is not None:
        stmt = stmt.where(Task.task_type == task_type)
    if status_filter is not None:
        stmt = stmt.where(Task.status == status_filter)
    if mine_only:
        stmt = stmt.where(Task.assignee_id == user.id)
    rows = db.scalars(stmt.order_by(Task.created_at.desc(), Task.id.desc())).all()
    now = datetime.now(timezone.utc)
    return [_serialize_task(t, now) for t in rows]


def create_task(
    db: Session, team_id: int, actor: User, payload: TaskCreateRequest
) -> TaskResponse:
    team, membership = get_team_and_membership(team_id, actor, db)
    is_leader_or_mgr = membership.role in {TeamRole.OWNER, TeamRole.MANAGER}

    clean_title = payload.title.strip()
    if len(clean_title) < 2:
        raise HTTPException(status_code=400, detail="Task title must be at least 2 characters.")

    assignee_user: User | None = None
    assignee_id: int | None = None

    if payload.task_type in {TaskType.ASSIGNED, TaskType.FREE}:
        if not is_leader_or_mgr:
            raise HTTPException(
                status_code=403,
                detail="Only team owners and managers can create assigned or free tasks.",
            )
        if payload.task_type == TaskType.ASSIGNED:
            if payload.assignee_id is None:
                raise HTTPException(
                    status_code=400, detail="An assigned task must specify a team member."
                )
            target_mem = db.scalar(
                select(TeamMember)
                .options(selectinload(TeamMember.user))
                .where(TeamMember.team_id == team_id, TeamMember.user_id == payload.assignee_id)
            )
            if target_mem is None:
                raise HTTPException(
                    status_code=404, detail="Selected assignee is not a member of this team."
                )
            assignee_id = target_mem.user_id
            assignee_user = target_mem.user
    else:
        # Self-created task
        if not is_leader_or_mgr and not team.allow_member_self_tasks:
            raise HTTPException(
                status_code=403,
                detail="The team leader has disabled member self-created tasks.",
            )
        assignee_id = actor.id
        assignee_user = actor

    deadline_utc = _as_utc(payload.deadline) if payload.deadline is not None else None
    task = Task(
        team_id=team_id,
        created_by_id=actor.id,
        assignee_id=assignee_id,
        task_type=payload.task_type,
        title=clean_title,
        description=payload.description.strip(),
        priority=payload.priority,
        status=TaskStatus.TO_DO,
        deadline=deadline_utc,
        notified_thresholds=_initial_notified_thresholds(deadline_utc),
    )
    db.add(task)
    db.flush()

    if payload.task_type == TaskType.ASSIGNED and assignee_id is not None and assignee_id != actor.id:
        create_notification_if_enabled(
            db,
            assignee_id,
            "task_assigned",
            "task_assigned",
            f"{actor.full_name} assigned you a task in '{team.name}': {clean_title}",
            task.id,
            user=assignee_user,
        )

    touch_leader_activity(db, team_id, actor.id)
    db.commit()
    loaded = _load_task_with_users(db, team_id, task.id)
    assert loaded is not None
    return _serialize_task(loaded)


def claim_task_atomic(db: Session, team_id: int, task_id: int, actor: User) -> TaskResponse:
    team, _ = get_team_and_membership(team_id, actor, db)

    if db.bind is not None and db.bind.dialect.name != "sqlite":
        db.scalar(select(Task.id).where(Task.id == task_id, Task.team_id == team_id).with_for_update())

    now = datetime.now(timezone.utc)
    result = db.execute(
        update(Task)
        .where(
            Task.id == task_id,
            Task.team_id == team_id,
            Task.task_type == TaskType.FREE,
            Task.assignee_id.is_(None),
        )
        .values(assignee_id=actor.id, claimed_at=now, updated_at=now)
    )
    if result.rowcount == 0:
        existing = db.scalar(select(Task).where(Task.id == task_id, Task.team_id == team_id))
        if existing is None:
            raise HTTPException(status_code=404, detail="Task not found.")
        if existing.task_type != TaskType.FREE:
            raise HTTPException(status_code=400, detail="Only free tasks can be claimed.")
        raise HTTPException(
            status_code=409, detail="This free task has already been claimed by another member."
        )

    loaded = _load_task_with_users(db, team_id, task_id)
    assert loaded is not None
    create_notification_if_enabled(
        db,
        actor.id,
        "task_assigned",
        "task_claimed",
        f"You claimed free task '{loaded.title}' in '{team.name}'.",
        loaded.id,
        user=actor,
    )
    touch_leader_activity(db, team_id, actor.id)
    db.commit()
    loaded = _load_task_with_users(db, team_id, task_id)
    assert loaded is not None
    return _serialize_task(loaded)


def update_task(
    db: Session,
    team_id: int,
    task_id: int,
    actor: User,
    payload: TaskUpdateRequest,
    fields_set: set[str],
) -> TaskResponse:
    team, membership = get_team_and_membership(team_id, actor, db)
    task = _load_task_with_users(db, team_id, task_id)
    if task is None:
        raise HTTPException(status_code=404, detail="Task not found.")

    is_leader_or_mgr = membership.role in {TeamRole.OWNER, TeamRole.MANAGER}
    is_assignee = task.assignee_id == actor.id
    is_own_uncompleted_self = (
        task.task_type == TaskType.SELF
        and task.created_by_id == actor.id
        and task.status != TaskStatus.COMPLETED
    )

    if not is_leader_or_mgr and not is_assignee and not is_own_uncompleted_self:
        raise HTTPException(status_code=403, detail="You do not have permission to update this task.")

    detail_fields = {"title", "description", "priority", "deadline"}
    if fields_set & detail_fields:
        if not is_leader_or_mgr and not is_own_uncompleted_self:
            raise HTTPException(
                status_code=403,
                detail="Members can only edit details on their own uncompleted self-created tasks.",
            )

    if "assignee_id" in fields_set:
        if not is_leader_or_mgr:
            raise HTTPException(
                status_code=403,
                detail="Only owners and managers can change task assignments directly. Use task transfer instead.",
            )
        if task.status == TaskStatus.PAUSED:
            raise HTTPException(
                status_code=409, detail="Resolve the pending transfer request before reassigning."
            )
        if payload.assignee_id is None:
            if task.task_type != TaskType.FREE:
                raise HTTPException(status_code=400, detail="Only free tasks can be unassigned.")
            task.assignee_id = None
            task.claimed_at = None
        else:
            mem = db.scalar(
                select(TeamMember)
                .options(selectinload(TeamMember.user))
                .where(TeamMember.team_id == team_id, TeamMember.user_id == payload.assignee_id)
            )
            if mem is None:
                raise HTTPException(
                    status_code=404, detail="Selected assignee is not a member of this team."
                )
            prev_assignee = task.assignee_id
            task.assignee_id = mem.user_id
            if mem.user_id != prev_assignee and mem.user_id != actor.id:
                create_notification_if_enabled(
                    db,
                    mem.user_id,
                    "task_assigned",
                    "task_assigned",
                    f"{actor.full_name} assigned you task '{task.title}' in '{team.name}'.",
                    task.id,
                    user=mem.user,
                )

    if "title" in fields_set and payload.title is not None:
        cleaned = payload.title.strip()
        if len(cleaned) < 2:
            raise HTTPException(status_code=400, detail="Task title must be at least 2 characters.")
        task.title = cleaned
    if "description" in fields_set and payload.description is not None:
        task.description = payload.description.strip()
    if "priority" in fields_set and payload.priority is not None:
        task.priority = payload.priority
    if "deadline" in fields_set:
        new_deadline = _as_utc(payload.deadline) if payload.deadline is not None else None
        if new_deadline != (_as_utc(task.deadline) if task.deadline else None):
            task.deadline = new_deadline
            task.notified_thresholds = _initial_notified_thresholds(new_deadline)

    if "status" in fields_set and payload.status is not None:
        if payload.status == TaskStatus.PAUSED:
            raise HTTPException(
                status_code=400,
                detail="Tasks are paused automatically when a transfer request is submitted.",
            )
        if task.status == TaskStatus.PAUSED:
            raise HTTPException(
                status_code=409,
                detail="This task is paused pending transfer review and cannot change status.",
            )
        if not is_leader_or_mgr and not is_assignee:
            raise HTTPException(status_code=403, detail="Only the assignee or leadership can change status.")
        if payload.status == TaskStatus.COMPLETED and not is_leader_or_mgr:
            raise HTTPException(
                status_code=403,
                detail="Only team owners and managers can mark tasks as completed. Submit the task for review instead.",
            )
        if task.status == TaskStatus.COMPLETED and not is_leader_or_mgr:
            raise HTTPException(
                status_code=403,
                detail="Completed tasks can only be reopened by a team owner or manager.",
            )
        if payload.status == TaskStatus.COMPLETED and task.status != TaskStatus.COMPLETED:
            now = datetime.now(timezone.utc)
            task.status = TaskStatus.COMPLETED
            task.completed_at = now
            task.completed_by_id = actor.id
            performer_id = task.assignee_id or actor.id
            _record_contribution(
                db,
                team_id=team_id,
                user_id=performer_id,
                approved_by_id=actor.id,
                action_type=ContributionActionType.TASK_COMPLETED,
                reference_type="task",
                reference_id=task.id,
                summary=f"Completed task: {task.title}",
                points=3,
            )
            _notify_team_leaders(
                db,
                team_id,
                "task_completed",
                "task_completed",
                f"Task '{task.title}' in '{team.name}' was marked completed by {actor.full_name}.",
                task.id,
                exclude_user_id=actor.id,
            )
            if task.assignee_id is not None and task.assignee_id != actor.id:
                create_notification_if_enabled(
                    db,
                    task.assignee_id,
                    "task_completed",
                    "task_completed",
                    f"{actor.full_name} marked your task '{task.title}' in '{team.name}' as completed.",
                    task.id,
                    user=task.assignee,
                )
        else:
            prev_status = task.status
            task.status = payload.status
            if payload.status == TaskStatus.REVIEW and prev_status != TaskStatus.REVIEW:
                _notify_team_leaders(
                    db,
                    team_id,
                    "team_activity",
                    "task_submitted_review",
                    f"{actor.full_name} submitted task '{task.title}' in '{team.name}' for review.",
                    task.id,
                    exclude_user_id=actor.id,
                )
            if payload.status != TaskStatus.COMPLETED:
                task.completed_at = None
                task.completed_by_id = None

    touch_leader_activity(db, team_id, actor.id)
    db.commit()
    loaded = _load_task_with_users(db, team_id, task.id)
    assert loaded is not None
    return _serialize_task(loaded)


def delete_task(db: Session, team_id: int, task_id: int, actor: User) -> None:
    _, membership = get_team_and_membership(team_id, actor, db)
    task = db.scalar(select(Task).where(Task.id == task_id, Task.team_id == team_id))
    if task is None:
        raise HTTPException(status_code=404, detail="Task not found.")

    is_leader_or_mgr = membership.role in {TeamRole.OWNER, TeamRole.MANAGER}
    if not is_leader_or_mgr:
        if task.task_type != TaskType.SELF or task.created_by_id != actor.id:
            raise HTTPException(
                status_code=403,
                detail="Members cannot delete assigned, free, or other members' tasks.",
            )
        if task.status == TaskStatus.COMPLETED:
            raise HTTPException(
                status_code=403,
                detail="Completed self-created tasks cannot be deleted by members.",
            )

    db.delete(task)
    touch_leader_activity(db, team_id, actor.id)
    db.commit()


def _serialize_transfer(req: TaskTransferRequest) -> TaskTransferResponse:
    return TaskTransferResponse(
        id=req.id,
        task_id=req.task_id,
        task_title=req.task.title if req.task else f"Task #{req.task_id}",
        team_id=req.team_id,
        from_user=UserBrief.model_validate(req.from_user),
        to_user=UserBrief.model_validate(req.to_user),
        reason=req.reason,
        progress_summary=req.progress_summary,
        status=req.status,
        reviewed_by=UserBrief.model_validate(req.reviewed_by) if req.reviewed_by else None,
        created_at=req.created_at,
        responded_at=req.responded_at,
    )


def _load_transfer(db: Session, team_id: int, request_id: int) -> TaskTransferRequest | None:
    return db.scalar(
        select(TaskTransferRequest)
        .options(
            selectinload(TaskTransferRequest.task),
            selectinload(TaskTransferRequest.from_user),
            selectinload(TaskTransferRequest.to_user),
            selectinload(TaskTransferRequest.reviewed_by),
        )
        .where(TaskTransferRequest.id == request_id, TaskTransferRequest.team_id == team_id)
        .execution_options(populate_existing=True)
    )


def create_transfer_request(
    db: Session, team_id: int, task_id: int, actor: User, payload: TaskTransferCreateRequest
) -> TaskTransferResponse:
    team, _ = get_team_and_membership(team_id, actor, db)
    stmt = select(Task).where(Task.id == task_id, Task.team_id == team_id)
    if db.bind is not None and db.bind.dialect.name != "sqlite":
        stmt = stmt.with_for_update()
    task = db.scalar(stmt)
    if task is None:
        raise HTTPException(status_code=404, detail="Task not found.")
    if task.assignee_id != actor.id:
        raise HTTPException(status_code=403, detail="Only the current assignee can request a task transfer.")
    if task.status != TaskStatus.IN_PROGRESS:
        raise HTTPException(
            status_code=400, detail="Only tasks currently In Progress can be requested for transfer."
        )
    if payload.to_user_id == actor.id:
        raise HTTPException(status_code=400, detail="Cannot transfer a task to yourself.")

    target_mem = db.scalar(
        select(TeamMember)
        .options(selectinload(TeamMember.user))
        .where(TeamMember.team_id == team_id, TeamMember.user_id == payload.to_user_id)
    )
    if target_mem is None:
        raise HTTPException(status_code=404, detail="Target user is not a member of this team.")

    existing_pending = db.scalar(
        select(TaskTransferRequest.id).where(
            TaskTransferRequest.task_id == task_id,
            TaskTransferRequest.status == TaskTransferStatus.PENDING,
        )
    )
    if existing_pending is not None:
        raise HTTPException(status_code=409, detail="A pending transfer request already exists for this task.")

    task.paused_from_status = task.status.value
    task.status = TaskStatus.PAUSED
    req = TaskTransferRequest(
        task_id=task.id,
        team_id=team_id,
        from_user_id=actor.id,
        to_user_id=target_mem.user_id,
        reason=payload.reason.strip(),
        progress_summary=payload.progress_summary.strip(),
        status=TaskTransferStatus.PENDING,
    )
    db.add(req)
    db.flush()

    _notify_team_leaders(
        db,
        team_id,
        "task_transfer",
        "task_transfer_request",
        f"{actor.full_name} requested to transfer '{task.title}' to {target_mem.user.full_name} in '{team.name}'.",
        req.id,
        exclude_user_id=actor.id,
    )
    db.commit()
    loaded = _load_transfer(db, team_id, req.id)
    assert loaded is not None
    return _serialize_transfer(loaded)


def list_transfer_requests(
    db: Session,
    team_id: int,
    actor: User,
    *,
    status_filter: TaskTransferStatus | None = None,
) -> list[TaskTransferResponse]:
    _, membership = get_team_and_membership(team_id, actor, db)
    stmt = (
        select(TaskTransferRequest)
        .options(
            selectinload(TaskTransferRequest.task),
            selectinload(TaskTransferRequest.from_user),
            selectinload(TaskTransferRequest.to_user),
            selectinload(TaskTransferRequest.reviewed_by),
        )
        .where(TaskTransferRequest.team_id == team_id)
    )
    if membership.role not in {TeamRole.OWNER, TeamRole.MANAGER}:
        stmt = stmt.where(
            or_(
                TaskTransferRequest.from_user_id == actor.id,
                TaskTransferRequest.to_user_id == actor.id,
            )
        )
    if status_filter is not None:
        stmt = stmt.where(TaskTransferRequest.status == status_filter)
    rows = db.scalars(
        stmt.order_by(TaskTransferRequest.created_at.desc(), TaskTransferRequest.id.desc())
    ).all()
    return [_serialize_transfer(r) for r in rows]


def review_transfer_request(
    db: Session, team_id: int, request_id: int, actor: User, *, approve: bool
) -> TaskTransferResponse:
    team, membership = get_team_and_membership(team_id, actor, db)
    require_team_roles(
        membership, {TeamRole.OWNER, TeamRole.MANAGER}, action="review task transfer requests"
    )

    req_stmt = select(TaskTransferRequest).where(
        TaskTransferRequest.id == request_id, TaskTransferRequest.team_id == team_id
    )
    if db.bind is not None and db.bind.dialect.name != "sqlite":
        req_stmt = req_stmt.with_for_update()
    req = db.scalar(req_stmt)
    if req is None:
        raise HTTPException(status_code=404, detail="Task transfer request not found.")
    if req.status != TaskTransferStatus.PENDING:
        raise HTTPException(
            status_code=409, detail=f"Transfer request has already been {req.status.value}."
        )

    task_stmt = select(Task).where(Task.id == req.task_id, Task.team_id == team_id)
    if db.bind is not None and db.bind.dialect.name != "sqlite":
        task_stmt = task_stmt.with_for_update()
    task = db.scalar(task_stmt)
    if task is None:
        raise HTTPException(status_code=404, detail="Associated task not found.")

    now = datetime.now(timezone.utc)
    resume_status = TaskStatus.IN_PROGRESS
    if task.paused_from_status in {s.value for s in TaskStatus} and task.paused_from_status != TaskStatus.PAUSED.value:
        resume_status = TaskStatus(task.paused_from_status)

    if approve:
        target_mem = db.scalar(
            select(TeamMember).where(
                TeamMember.team_id == team_id, TeamMember.user_id == req.to_user_id
            )
        )
        if target_mem is None:
            raise HTTPException(
                status_code=400, detail="Target member is no longer part of this team."
            )
        progress_note = f" ({req.progress_summary[:120]})" if req.progress_summary else ""
        _record_contribution(
            db,
            team_id=team_id,
            user_id=req.from_user_id,
            approved_by_id=actor.id,
            action_type=ContributionActionType.TASK_PARTIAL_PROGRESS,
            reference_type="task",
            reference_id=task.id,
            summary=f"Partial progress before transfer on '{task.title}'{progress_note}",
            points=1,
        )
        task.assignee_id = req.to_user_id
        task.status = resume_status
        task.paused_from_status = None
        req.status = TaskTransferStatus.APPROVED
        req.reviewed_by_id = actor.id
        req.responded_at = now

        create_notification_if_enabled(
            db,
            req.from_user_id,
            "task_transfer",
            "task_transfer_approved",
            f"Your transfer request for '{task.title}' in '{team.name}' was approved. Your prior progress has been preserved.",
            task.id,
        )
        create_notification_if_enabled(
            db,
            req.to_user_id,
            "task_transfer",
            "task_transfer_approved",
            f"Task '{task.title}' in '{team.name}' has been transferred to you and resumed.",
            task.id,
        )
    else:
        task.status = resume_status
        task.paused_from_status = None
        req.status = TaskTransferStatus.REJECTED
        req.reviewed_by_id = actor.id
        req.responded_at = now

        create_notification_if_enabled(
            db,
            req.from_user_id,
            "task_transfer",
            "task_transfer_rejected",
            f"Your transfer request for '{task.title}' in '{team.name}' was rejected; the task has resumed.",
            task.id,
        )

    touch_leader_activity(db, team_id, actor.id)
    db.commit()
    loaded = _load_transfer(db, team_id, req.id)
    assert loaded is not None
    return _serialize_transfer(loaded)


# ---------------------------------------------------------------------------
# Phase 3: Project-Specific Member Contribution Tracking
# ---------------------------------------------------------------------------


def list_contributions(
    db: Session,
    team_id: int,
    actor: User,
    *,
    target_user_id: int | None = None,
) -> TeamContributionsResponse:
    team, membership = get_team_and_membership(team_id, actor, db)
    viewing_all = membership.role == TeamRole.OWNER or bool(team.contributions_public)

    if not viewing_all and target_user_id is not None and target_user_id != actor.id:
        raise HTTPException(
            status_code=403,
            detail="Other members' contribution records are private for this team.",
        )

    stmt = (
        select(ContributionRecord)
        .options(
            selectinload(ContributionRecord.user),
            selectinload(ContributionRecord.approved_by),
        )
        .where(ContributionRecord.team_id == team_id)
    )
    if not viewing_all:
        stmt = stmt.where(ContributionRecord.user_id == actor.id)
    elif target_user_id is not None:
        stmt = stmt.where(ContributionRecord.user_id == target_user_id)

    rows = db.scalars(
        stmt.order_by(ContributionRecord.created_at.desc(), ContributionRecord.id.desc())
    ).all()

    summary_map: dict[int, dict] = {}
    if viewing_all and target_user_id is None:
        members = db.scalars(
            select(TeamMember)
            .options(selectinload(TeamMember.user))
            .where(TeamMember.team_id == team_id)
        ).all()
        for m in members:
            summary_map[m.user_id] = {
                "user": UserBrief.model_validate(m.user),
                "total_points": 0,
                "total_records": 0,
                "tasks_completed": 0,
                "partial_transfers": 0,
                "work_submitted": 0,
                "work_completed": 0,
                "blogs_published": 0,
            }
    elif not viewing_all:
        summary_map[actor.id] = {
            "user": UserBrief.model_validate(actor),
            "total_points": 0,
            "total_records": 0,
            "tasks_completed": 0,
            "partial_transfers": 0,
            "work_submitted": 0,
            "work_completed": 0,
            "blogs_published": 0,
        }

    for r in rows:
        entry = summary_map.setdefault(
            r.user_id,
            {
                "user": UserBrief.model_validate(r.user),
                "total_points": 0,
                "total_records": 0,
                "tasks_completed": 0,
                "partial_transfers": 0,
                "work_submitted": 0,
                "work_completed": 0,
                "blogs_published": 0,
            },
        )
        entry["total_points"] += r.points
        entry["total_records"] += 1
        if r.action_type == ContributionActionType.TASK_COMPLETED:
            entry["tasks_completed"] += 1
        elif r.action_type == ContributionActionType.TASK_PARTIAL_PROGRESS:
            entry["partial_transfers"] += 1
        elif r.action_type == ContributionActionType.WORK_SUBMITTED:
            entry["work_submitted"] += 1
        elif r.action_type == ContributionActionType.WORK_COMPLETED:
            entry["work_completed"] += 1
        elif r.action_type == ContributionActionType.BLOG_PUBLISHED:
            entry["blogs_published"] += 1

    summaries = [
        MemberContributionSummary(**entry)
        for entry in sorted(
            summary_map.values(),
            key=lambda x: (-x["total_points"], -x["total_records"], x["user"].full_name.lower()),
        )
    ]
    records = [
        ContributionRecordResponse(
            id=r.id,
            team_id=r.team_id,
            user=UserBrief.model_validate(r.user),
            approved_by=UserBrief.model_validate(r.approved_by) if r.approved_by else None,
            action_type=r.action_type,
            reference_type=r.reference_type,
            reference_id=r.reference_id,
            summary=r.summary,
            points=r.points,
            created_at=r.created_at,
        )
        for r in rows
    ]
    return TeamContributionsResponse(
        team_id=team_id,
        contributions_public=bool(team.contributions_public),
        viewing_all=viewing_all,
        summaries=summaries,
        records=records,
    )


# ---------------------------------------------------------------------------
# Phase 4: Team Blog CRUD & Multi-Tier Task Deadline Notification Scheduler
# ---------------------------------------------------------------------------

DEADLINE_LABELS: dict[str, str] = {
    "48h": "2 days",
    "24h": "24 hours",
    "5h": "5 hours",
    "1h": "1 hour",
    "10m": "10 minutes",
}


def _serialize_blog_post(post: BlogPost) -> BlogPostResponse:
    return BlogPostResponse(
        id=post.id,
        team_id=post.team_id,
        author=UserBrief.model_validate(post.author) if post.author else None,
        title=post.title,
        content=post.content,
        created_at=post.created_at,
        updated_at=post.updated_at,
    )


def list_blog_posts(
    db: Session, team_id: int, user: User, limit: int = 50
) -> list[BlogPostResponse]:
    get_team_and_membership(team_id, user, db)
    rows = db.scalars(
        select(BlogPost)
        .options(selectinload(BlogPost.author))
        .where(BlogPost.team_id == team_id)
        .order_by(BlogPost.created_at.desc(), BlogPost.id.desc())
        .limit(limit)
    ).all()
    return [_serialize_blog_post(p) for p in rows]


def create_blog_post(
    db: Session, team_id: int, actor: User, payload: BlogPostCreateRequest
) -> BlogPostResponse:
    team, membership = get_team_and_membership(team_id, actor, db)
    is_leader_or_mgr = membership.role in {TeamRole.OWNER, TeamRole.MANAGER}
    if not is_leader_or_mgr and not team.allow_member_blogs:
        raise HTTPException(
            status_code=403,
            detail="Only team owners and managers can publish blog posts right now.",
        )

    clean_title = payload.title.strip()
    clean_content = payload.content.strip()
    if len(clean_title) < 2:
        raise HTTPException(status_code=400, detail="Blog post title must be at least 2 characters.")
    if not clean_content:
        raise HTTPException(status_code=400, detail="Blog post content cannot be empty.")

    post = BlogPost(
        team_id=team_id,
        author_id=actor.id,
        title=clean_title,
        content=clean_content,
    )
    db.add(post)
    db.flush()

    _record_contribution(
        db,
        team_id=team_id,
        user_id=actor.id,
        approved_by_id=actor.id,
        action_type=ContributionActionType.BLOG_PUBLISHED,
        reference_type="blog_post",
        reference_id=post.id,
        summary=f"Published blog post: {clean_title}",
        points=1,
    )

    members = db.scalars(
        select(TeamMember)
        .options(selectinload(TeamMember.user))
        .where(TeamMember.team_id == team_id)
    ).all()
    for mem in members:
        if mem.user_id == actor.id:
            continue
        create_notification_if_enabled(
            db,
            mem.user_id,
            "new_blog_post",
            "new_blog_post",
            f"{actor.full_name} published a blog post in '{team.name}': {clean_title}",
            post.id,
            user=mem.user,
        )

    touch_leader_activity(db, team_id, actor.id)
    db.commit()
    db.refresh(post)
    post.author = actor
    return _serialize_blog_post(post)


def update_blog_post(
    db: Session, team_id: int, post_id: int, actor: User, payload: BlogPostUpdateRequest
) -> BlogPostResponse:
    _, membership = get_team_and_membership(team_id, actor, db)
    post = db.scalar(
        select(BlogPost)
        .options(selectinload(BlogPost.author))
        .where(BlogPost.id == post_id, BlogPost.team_id == team_id)
    )
    if post is None:
        raise HTTPException(status_code=404, detail="Blog post not found.")

    is_leader_or_mgr = membership.role in {TeamRole.OWNER, TeamRole.MANAGER}
    if post.author_id != actor.id and not is_leader_or_mgr:
        raise HTTPException(
            status_code=403, detail="Only the post author, owner, or manager can edit this post."
        )

    if payload.title is not None:
        cleaned = payload.title.strip()
        if len(cleaned) < 2:
            raise HTTPException(
                status_code=400, detail="Blog post title must be at least 2 characters."
            )
        post.title = cleaned
    if payload.content is not None:
        cleaned = payload.content.strip()
        if not cleaned:
            raise HTTPException(status_code=400, detail="Blog post content cannot be empty.")
        post.content = cleaned

    touch_leader_activity(db, team_id, actor.id)
    db.commit()
    db.refresh(post)
    return _serialize_blog_post(post)


def delete_blog_post(db: Session, team_id: int, post_id: int, actor: User) -> None:
    _, membership = get_team_and_membership(team_id, actor, db)
    post = db.scalar(
        select(BlogPost).where(BlogPost.id == post_id, BlogPost.team_id == team_id)
    )
    if post is None:
        raise HTTPException(status_code=404, detail="Blog post not found.")

    is_leader_or_mgr = membership.role in {TeamRole.OWNER, TeamRole.MANAGER}
    if post.author_id != actor.id and not is_leader_or_mgr:
        raise HTTPException(
            status_code=403, detail="Only the post author, owner, or manager can delete this post."
        )

    db.delete(post)
    touch_leader_activity(db, team_id, actor.id)
    db.commit()


def evaluate_due_task_deadlines(
    db: Session,
    *,
    team_id: int | None = None,
    now: datetime | None = None,
) -> int:
    """Dispatch deduplicated 48h, 24h, 5h, 1h, 10m (urgent), and overdue task alerts."""
    current = now or datetime.now(timezone.utc)
    cutoff = current + timedelta(hours=48, minutes=1)
    if db.bind is not None and db.bind.dialect.name == "sqlite":
        cutoff = cutoff.replace(tzinfo=None)
    stmt = (
        select(Task)
        .options(selectinload(Task.assignee), selectinload(Task.team))
        .where(
            Task.status != TaskStatus.COMPLETED,
            Task.deadline.is_not(None),
            Task.deadline <= cutoff,
            Task.assignee_id.is_not(None),
        )
    )
    if team_id is not None:
        stmt = stmt.where(Task.team_id == team_id)

    tasks = db.scalars(stmt).all()
    dispatched = 0
    changed = False

    for task in tasks:
        if task.deadline is None or task.assignee_id is None:
            continue
        remaining = _as_utc(task.deadline) - current
        sent = set(t for t in (task.notified_thresholds or []) if isinstance(t, str))
        team_name = task.team.name if task.team else f"Team #{task.team_id}"
        task_changed = False

        if remaining <= timedelta(0):
            if "overdue" not in sent:
                notif = create_notification_if_enabled(
                    db,
                    task.assignee_id,
                    "task_overdue",
                    "task_overdue",
                    f"Overdue task in '{team_name}': '{task.title}' has passed its deadline.",
                    task.id,
                    user=task.assignee,
                )
                if notif is not None:
                    dispatched += 1
                sent.add("overdue")
                for key, _ in DEADLINE_THRESHOLDS:
                    sent.add(key)
                task_changed = True
        else:
            # Find the tightest crossed threshold so we never send multiple redundant tiers in one tick
            crossed = [key for key, delta in DEADLINE_THRESHOLDS if remaining <= delta]
            if crossed:
                tightest = crossed[-1]
                if tightest not in sent:
                    if tightest == "10m":
                        notif_type = "deadline_urgent_10m"
                        msg = (
                            f"URGENT (10 min left): Task '{task.title}' in '{team_name}' "
                            "is due in less than 10 minutes!"
                        )
                    else:
                        notif_type = "deadline_approaching"
                        label = DEADLINE_LABELS.get(tightest, tightest)
                        msg = (
                            f"Deadline reminder ({label} left): Task '{task.title}' "
                            f"in '{team_name}' is approaching its deadline."
                        )
                    notif = create_notification_if_enabled(
                        db,
                        task.assignee_id,
                        "deadline_approaching",
                        notif_type,
                        msg,
                        task.id,
                        user=task.assignee,
                    )
                    if notif is not None:
                        dispatched += 1
                    for k in crossed:
                        sent.add(k)
                    task_changed = True

        if task_changed:
            task.notified_thresholds = sorted(sent)
            changed = True

    if changed:
        db.commit()
    return dispatched
