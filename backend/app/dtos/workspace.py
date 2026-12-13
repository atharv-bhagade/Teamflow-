from datetime import datetime

from pydantic import BaseModel, Field

from app.dtos.auth import UserBrief
from app.models import SubmissionStatus


class SubmissionResponse(BaseModel):
    id: int
    team_id: int
    user_id: int
    author: UserBrief
    title: str
    description: str
    attachment_url: str | None = None
    attachment_name: str | None = None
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
