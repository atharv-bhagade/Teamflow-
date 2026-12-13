from datetime import datetime, timedelta, timezone

from fastapi import HTTPException, UploadFile
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.dtos.auth import UserBrief
from app.dtos.workspace import MessageResponse, SubmissionResponse, TeamActivityItem
from app.models import (
    Message,
    Notification,
    SubmissionStatus,
    TeamMember,
    TeamRole,
    User,
    WorkSubmission,
)
from app.repo.auth_repo import (
    ALLOWED_ATTACHMENT_EXTENSIONS,
    MAX_ATTACHMENT_BYTES,
    get_team_and_membership,
    require_team_roles,
    save_upload,
)
from app.repo.team_repo import touch_leader_activity


def _serialize_submission(sub: WorkSubmission) -> SubmissionResponse:
    return SubmissionResponse(
        id=sub.id,
        team_id=sub.team_id,
        user_id=sub.user_id,
        author=UserBrief.model_validate(sub.user),
        title=sub.title,
        description=sub.description,
        attachment_url=sub.attachment_url,
        attachment_name=sub.attachment_name,
        status=sub.status,
        reviewer_note=sub.reviewer_note,
        submitted_at=sub.submitted_at,
        updated_at=sub.updated_at,
    )


async def create_submission_record(
    db: Session,
    team_id: int,
    user: User,
    title: str,
    description: str,
    attachment: UploadFile | None,
) -> SubmissionResponse:
    get_team_and_membership(team_id, user, db)
    clean_title = title.strip()
    clean_desc = description.strip()
    if len(clean_title) < 2:
        raise HTTPException(status_code=400, detail="Work title must be at least 2 characters.")
    if len(clean_desc) < 2:
        raise HTTPException(status_code=400, detail="Work description is required.")

    attachment_url, attachment_name = None, None
    if attachment is not None and attachment.filename:
        attachment_url, attachment_name = await save_upload(
            attachment,
            subdir="attachments",
            allowed_extensions=ALLOWED_ATTACHMENT_EXTENSIONS,
            max_bytes=MAX_ATTACHMENT_BYTES,
        )

    sub = WorkSubmission(
        team_id=team_id,
        user_id=user.id,
        title=clean_title,
        description=clean_desc,
        attachment_url=attachment_url,
        attachment_name=attachment_name,
        status=SubmissionStatus.PENDING,
    )
    db.add(sub)
    touch_leader_activity(db, team_id, user.id)
    db.commit()
    db.refresh(sub)
    sub.user = user
    return _serialize_submission(sub)


def list_submissions(
    db: Session, team_id: int, user: User, *, mine_only: bool
) -> list[SubmissionResponse]:
    get_team_and_membership(team_id, user, db)
    stmt = (
        select(WorkSubmission)
        .options(selectinload(WorkSubmission.user))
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
        .options(selectinload(WorkSubmission.user))
        .where(WorkSubmission.id == submission_id, WorkSubmission.team_id == team_id)
    )
    if sub is None:
        raise HTTPException(status_code=404, detail="Work submission not found.")

    sub.status = new_status
    if reviewer_note is not None:
        sub.reviewer_note = reviewer_note.strip() or None

    if sub.user_id != actor.id:
        db.add(
            Notification(
                user_id=sub.user_id,
                type="submission_status",
                message=f"Your work '{sub.title}' in '{team.name}' was marked as {new_status.value}.",
                related_id=sub.id,
            )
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
