from datetime import datetime

from pydantic import BaseModel, Field

from app.dtos.auth import UserBrief
from app.models import (
    ContributionActionType,
    SubmissionStatus,
    TaskPriority,
    TaskStatus,
    TaskTransferStatus,
    TaskType,
)


class SubmissionAttachmentResponse(BaseModel):
    id: int
    url: str
    file_name: str
    is_image: bool = False
    created_at: datetime


class SubmissionResponse(BaseModel):
    id: int
    team_id: int
    user_id: int
    author: UserBrief
    title: str
    description: str
    attachment_url: str | None = None
    attachment_name: str | None = None
    attachments: list[SubmissionAttachmentResponse] = []
    status: SubmissionStatus
    reviewer_note: str | None = None
    submitted_at: datetime
    updated_at: datetime


class SubmissionStatusUpdateRequest(BaseModel):
    status: SubmissionStatus
    reviewer_note: str | None = Field(default=None, max_length=1000)


class MessageCreateRequest(BaseModel):
    content: str = Field(..., min_length=1, max_length=2000)


class MessageEditRequest(BaseModel):
    content: str = Field(..., min_length=1, max_length=2000)


class MessagePinRequest(BaseModel):
    is_pinned: bool


class MessageResponse(BaseModel):
    id: int
    team_id: int
    sender_id: int
    sender: UserBrief
    content: str
    edited_at: datetime | None = None
    is_unsent: bool = False
    is_pinned: bool = False
    pinned_at: datetime | None = None
    pinned_by: UserBrief | None = None
    created_at: datetime


class TeamActivityItem(BaseModel):
    id: str
    type: str
    actor: UserBrief
    title: str
    detail: str
    status: str | None = None
    timestamp: datetime


class TaskCreateRequest(BaseModel):
    task_type: TaskType
    title: str = Field(..., min_length=2, max_length=200)
    description: str = Field(default="", max_length=4000)
    priority: TaskPriority = TaskPriority.MEDIUM
    deadline: datetime | None = None
    assignee_id: int | None = None


class TaskUpdateRequest(BaseModel):
    title: str | None = Field(default=None, min_length=2, max_length=200)
    description: str | None = Field(default=None, max_length=4000)
    priority: TaskPriority | None = None
    deadline: datetime | None = None
    assignee_id: int | None = None
    status: TaskStatus | None = None


class TaskResponse(BaseModel):
    id: int
    team_id: int
    task_type: TaskType
    title: str
    description: str
    priority: TaskPriority
    status: TaskStatus
    paused_from_status: str | None = None
    deadline: datetime | None = None
    notified_thresholds: list[str] = []
    is_deadline_urgent_10m: bool = False
    is_overdue: bool = False
    created_by: UserBrief | None = None
    assignee: UserBrief | None = None
    completed_by: UserBrief | None = None
    claimed_at: datetime | None = None
    completed_at: datetime | None = None
    created_at: datetime
    updated_at: datetime


class TaskTransferCreateRequest(BaseModel):
    to_user_id: int
    reason: str = Field(default="", max_length=1000)
    progress_summary: str = Field(default="", max_length=2000)


class TaskTransferResponse(BaseModel):
    id: int
    task_id: int
    task_title: str
    team_id: int
    from_user: UserBrief
    to_user: UserBrief
    reason: str
    progress_summary: str
    status: TaskTransferStatus
    reviewed_by: UserBrief | None = None
    created_at: datetime
    responded_at: datetime | None = None


class ContributionRecordResponse(BaseModel):
    id: int
    team_id: int
    user: UserBrief
    approved_by: UserBrief | None = None
    action_type: ContributionActionType
    reference_type: str | None = None
    reference_id: int | None = None
    summary: str
    points: int
    created_at: datetime


class MemberContributionSummary(BaseModel):
    user: UserBrief
    total_points: int
    total_records: int
    tasks_completed: int
    partial_transfers: int
    work_submitted: int
    work_completed: int
    blogs_published: int


class TeamContributionsResponse(BaseModel):
    team_id: int
    contributions_public: bool
    viewing_all: bool
    summaries: list[MemberContributionSummary]
    records: list[ContributionRecordResponse]


class BlogPostCreateRequest(BaseModel):
    title: str = Field(..., min_length=2, max_length=200)
    content: str = Field(..., min_length=1, max_length=20000)


class BlogPostUpdateRequest(BaseModel):
    title: str | None = Field(default=None, min_length=2, max_length=200)
    content: str | None = Field(default=None, min_length=1, max_length=20000)


class BlogPostResponse(BaseModel):
    id: int
    team_id: int
    author: UserBrief | None = None
    title: str
    content: str
    created_at: datetime
    updated_at: datetime
