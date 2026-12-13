from fastapi import APIRouter, Depends, File, Form, Query, UploadFile, status
from sqlalchemy.orm import Session

from app.dtos.workspace import (
    BlogPostCreateRequest,
    BlogPostResponse,
    BlogPostUpdateRequest,
    MessageCreateRequest,
    MessageEditRequest,
    MessagePinRequest,
    MessageResponse,
    SubmissionResponse,
    SubmissionStatusUpdateRequest,
    TaskCreateRequest,
    TaskResponse,
    TaskTransferCreateRequest,
    TaskTransferResponse,
    TaskUpdateRequest,
    TeamActivityItem,
    TeamContributionsResponse,
)
from app.models import TaskStatus, TaskTransferStatus, TaskType, User, get_db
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
    attachments: list[UploadFile] | None = File(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> SubmissionResponse:
    files: list[UploadFile] = []
    if attachment is not None:
        files.append(attachment)
    if attachments:
        files.extend(attachments)
    return await workspace_repo.create_submission_record(
        db, team_id, current_user, title, description, files
    )


@router.post(
    "/api/teams/{team_id}/submissions/{submission_id}/attachments",
    response_model=SubmissionResponse,
    status_code=status.HTTP_201_CREATED,
)
async def add_submission_attachments(
    team_id: int,
    submission_id: int,
    attachments: list[UploadFile] = File(...),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> SubmissionResponse:
    return await workspace_repo.append_submission_attachments(
        db, team_id, submission_id, current_user, attachments
    )


@router.delete(
    "/api/teams/{team_id}/submissions/{submission_id}/attachments/{attachment_id}",
    response_model=SubmissionResponse,
)
def delete_submission_attachment(
    team_id: int,
    submission_id: int,
    attachment_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> SubmissionResponse:
    return workspace_repo.remove_submission_attachment(
        db, team_id, submission_id, attachment_id, current_user
    )


@router.delete(
    "/api/teams/{team_id}/submissions/{submission_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def delete_submission(
    team_id: int,
    submission_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> None:
    workspace_repo.delete_submission_record(db, team_id, submission_id, current_user)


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


# ---------------------------------------------------------------------------
# Phase 2: Tasks & Task Transfers
# ---------------------------------------------------------------------------


@router.get("/api/teams/{team_id}/tasks", response_model=list[TaskResponse])
def list_team_tasks(
    team_id: int,
    task_type: TaskType | None = Query(default=None),
    status_filter: TaskStatus | None = Query(default=None, alias="status"),
    mine_only: bool = Query(default=False),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[TaskResponse]:
    return workspace_repo.list_tasks(
        db,
        team_id,
        current_user,
        task_type=task_type,
        status_filter=status_filter,
        mine_only=mine_only,
    )


@router.post(
    "/api/teams/{team_id}/tasks",
    response_model=TaskResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_team_task(
    team_id: int,
    payload: TaskCreateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> TaskResponse:
    return workspace_repo.create_task(db, team_id, current_user, payload)


@router.patch("/api/teams/{team_id}/tasks/{task_id}", response_model=TaskResponse)
def update_team_task(
    team_id: int,
    task_id: int,
    payload: TaskUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> TaskResponse:
    return workspace_repo.update_task(
        db, team_id, task_id, current_user, payload, set(payload.model_fields_set)
    )


@router.post("/api/teams/{team_id}/tasks/{task_id}/claim", response_model=TaskResponse)
def claim_free_task(
    team_id: int,
    task_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> TaskResponse:
    return workspace_repo.claim_task_atomic(db, team_id, task_id, current_user)


@router.delete(
    "/api/teams/{team_id}/tasks/{task_id}", status_code=status.HTTP_204_NO_CONTENT
)
def delete_team_task(
    team_id: int,
    task_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> None:
    workspace_repo.delete_task(db, team_id, task_id, current_user)


@router.post(
    "/api/teams/{team_id}/tasks/{task_id}/transfer-requests",
    response_model=TaskTransferResponse,
    status_code=status.HTTP_201_CREATED,
)
def request_task_transfer(
    team_id: int,
    task_id: int,
    payload: TaskTransferCreateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> TaskTransferResponse:
    return workspace_repo.create_transfer_request(db, team_id, task_id, current_user, payload)


@router.get("/api/teams/{team_id}/task-transfers", response_model=list[TaskTransferResponse])
def list_task_transfers(
    team_id: int,
    status_filter: TaskTransferStatus | None = Query(default=None, alias="status"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[TaskTransferResponse]:
    return workspace_repo.list_transfer_requests(
        db, team_id, current_user, status_filter=status_filter
    )


@router.post(
    "/api/teams/{team_id}/task-transfers/{request_id}/approve",
    response_model=TaskTransferResponse,
)
def approve_task_transfer(
    team_id: int,
    request_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> TaskTransferResponse:
    return workspace_repo.review_transfer_request(
        db, team_id, request_id, current_user, approve=True
    )


@router.post(
    "/api/teams/{team_id}/task-transfers/{request_id}/reject",
    response_model=TaskTransferResponse,
)
def reject_task_transfer(
    team_id: int,
    request_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> TaskTransferResponse:
    return workspace_repo.review_transfer_request(
        db, team_id, request_id, current_user, approve=False
    )


# ---------------------------------------------------------------------------
# Phase 3: Member Contribution Tracking
# ---------------------------------------------------------------------------


@router.get("/api/teams/{team_id}/contributions", response_model=TeamContributionsResponse)
def get_team_contributions(
    team_id: int,
    user_id: int | None = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> TeamContributionsResponse:
    return workspace_repo.list_contributions(
        db, team_id, current_user, target_user_id=user_id
    )


# ---------------------------------------------------------------------------
# Phase 4: Team Blog
# ---------------------------------------------------------------------------


@router.get("/api/teams/{team_id}/blog", response_model=list[BlogPostResponse])
def list_team_blog(
    team_id: int,
    limit: int = Query(default=50, ge=1, le=200),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[BlogPostResponse]:
    return workspace_repo.list_blog_posts(db, team_id, current_user, limit=limit)


@router.post(
    "/api/teams/{team_id}/blog",
    response_model=BlogPostResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_team_blog_post(
    team_id: int,
    payload: BlogPostCreateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> BlogPostResponse:
    return workspace_repo.create_blog_post(db, team_id, current_user, payload)


@router.patch("/api/teams/{team_id}/blog/{post_id}", response_model=BlogPostResponse)
def update_team_blog_post(
    team_id: int,
    post_id: int,
    payload: BlogPostUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> BlogPostResponse:
    return workspace_repo.update_blog_post(db, team_id, post_id, current_user, payload)


@router.delete(
    "/api/teams/{team_id}/blog/{post_id}", status_code=status.HTTP_204_NO_CONTENT
)
def delete_team_blog_post(
    team_id: int,
    post_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> None:
    workspace_repo.delete_blog_post(db, team_id, post_id, current_user)
