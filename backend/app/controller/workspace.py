from fastapi import APIRouter, Depends, File, Form, Query, UploadFile, status
from sqlalchemy.orm import Session

from app.dtos.workspace import (
    MessageCreateRequest,
    MessageEditRequest,
    MessagePinRequest,
    MessageResponse,
    SubmissionResponse,
    SubmissionStatusUpdateRequest,
    TeamActivityItem,
)
from app.models import User, get_db
from app.repo import workspace_repo
from app.repo.auth_repo import get_current_user

router = APIRouter(tags=["Workspace"])


@router.post(
    "/api/teams/{team_id}/submissions",
    response_model=SubmissionResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_submission(
    team_id: int,
    title: str = Form(...),
    description: str = Form(...),
    attachment: UploadFile | None = File(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> SubmissionResponse:
    return await workspace_repo.create_submission_record(
        db, team_id, current_user, title, description, attachment
    )


@router.get("/api/teams/{team_id}/submissions", response_model=list[SubmissionResponse])
def list_team_submissions(
    team_id: int,
    mine_only: bool = Query(default=False),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[SubmissionResponse]:
    return workspace_repo.list_submissions(db, team_id, current_user, mine_only=mine_only)


@router.patch(
    "/api/teams/{team_id}/submissions/{submission_id}",
    response_model=SubmissionResponse,
)
def update_submission_status(
    team_id: int,
    submission_id: int,
    payload: SubmissionStatusUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> SubmissionResponse:
    return workspace_repo.update_submission_record(
        db, team_id, submission_id, payload.status, payload.reviewer_note, current_user
    )


@router.get("/api/teams/{team_id}/messages", response_model=list[MessageResponse])
def list_team_messages(
    team_id: int,
    limit: int = Query(default=100, ge=1, le=300),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[MessageResponse]:
    return workspace_repo.list_messages(db, team_id, current_user, limit)


@router.post(
    "/api/teams/{team_id}/messages",
    response_model=MessageResponse,
    status_code=status.HTTP_201_CREATED,
)
def send_team_message(
    team_id: int,
    payload: MessageCreateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> MessageResponse:
    return workspace_repo.create_message(db, team_id, current_user, payload.content)


@router.patch("/api/teams/{team_id}/messages/{message_id}/pin", response_model=MessageResponse)
def pin_team_message(
    team_id: int,
    message_id: int,
    payload: MessagePinRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> MessageResponse:
    return workspace_repo.set_message_pin(db, team_id, message_id, payload.is_pinned, current_user)


@router.patch("/api/teams/{team_id}/messages/{message_id}", response_model=MessageResponse)
def edit_team_message(
    team_id: int,
    message_id: int,
    payload: MessageEditRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> MessageResponse:
    return workspace_repo.edit_message(db, team_id, message_id, payload.content, current_user)


@router.post("/api/teams/{team_id}/messages/{message_id}/unsend", response_model=MessageResponse)
def unsend_team_message(
    team_id: int,
    message_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> MessageResponse:
    return workspace_repo.unsend_message(db, team_id, message_id, current_user)


@router.delete(
    "/api/teams/{team_id}/messages/{message_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def delete_team_message(
    team_id: int,
    message_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> None:
    workspace_repo.delete_message(db, team_id, message_id, current_user)


@router.get("/api/teams/{team_id}/activity", response_model=list[TeamActivityItem])
def list_team_activity(
    team_id: int,
    limit: int = Query(default=25, ge=1, le=100),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[TeamActivityItem]:
    return workspace_repo.list_activity(db, team_id, current_user, limit)
