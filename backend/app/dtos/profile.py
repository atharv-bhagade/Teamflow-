from datetime import datetime
import re
from typing import Literal

from pydantic import BaseModel, Field, field_validator

from app.dtos.auth import UserBrief
from app.models import FriendRequestStatus, VisibilityLevel

USERNAME_PATTERN = re.compile(r"^[a-zA-Z0-9._-]+$")
HEX_COLOR_PATTERN = re.compile(r"^#[0-9a-fA-F]{6}$")


class AppearanceSettingsDTO(BaseModel):
    bg_type: Literal["default", "color", "image"] = "default"
    bg_color: str = "#f6f7f9"
    card_opacity: float = Field(default=1.0, ge=0.35, le=1.0)
    card_border_color: str = ""

    @field_validator("bg_color")
    @classmethod
    def validate_bg_color(cls, value: str) -> str:
        cleaned = value.strip()
        if not HEX_COLOR_PATTERN.match(cleaned):
            raise ValueError("Background color must be a valid 6-digit hex color (e.g. #f6f7f9).")
        return cleaned.lower()

    @field_validator("card_border_color")
    @classmethod
    def validate_border_color(cls, value: str) -> str:
        cleaned = value.strip()
        if cleaned and not HEX_COLOR_PATTERN.match(cleaned):
            raise ValueError("Card border color must be empty or a valid 6-digit hex color.")
        return cleaned.lower()


class VisibilitySettingsDTO(BaseModel):
    basic_info: VisibilityLevel = VisibilityLevel.EVERYONE
    bio: VisibilityLevel = VisibilityLevel.EVERYONE
    teams_joined: VisibilityLevel = VisibilityLevel.EVERYONE
    total_submissions: VisibilityLevel = VisibilityLevel.EVERYONE
    completed_work: VisibilityLevel = VisibilityLevel.EVERYONE
    pending_review: VisibilityLevel = VisibilityLevel.EVERYONE
    submission_breakdown: VisibilityLevel = VisibilityLevel.EVERYONE
    productivity_trends: VisibilityLevel = VisibilityLevel.EVERYONE
    work_by_team: VisibilityLevel = VisibilityLevel.EVERYONE


class ProfileUpdateRequest(BaseModel):
    full_name: str | None = Field(default=None, min_length=2, max_length=120)
    username: str | None = Field(default=None, min_length=3, max_length=50)
    bio: str | None = Field(default=None, max_length=600)
    job_title: str | None = Field(default=None, max_length=100)

    @field_validator("username")
    @classmethod
    def clean_username(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip().lower()
        if len(cleaned) < 3:
            raise ValueError("Username must be at least 3 characters.")
        if not USERNAME_PATTERN.match(cleaned):
            raise ValueError(
                "Username can only contain letters, numbers, dots, hyphens, and underscores."
            )
        return cleaned


class UserSearchResult(BaseModel):
    id: int
    full_name: str
    username: str
    avatar_url: str | None = None
    job_title: str = ""
    bio: str = ""
    relationship: str
    pending_request_id: int | None = None


class FriendRequestCreate(BaseModel):
    receiver_id: int


class FriendRequestResponse(BaseModel):
    id: int
    sender: UserBrief
    receiver: UserBrief
    status: FriendRequestStatus
    created_at: datetime
    responded_at: datetime | None = None


class FriendItemResponse(BaseModel):
    friendship_id: int
    user: UserBrief
    bio: str = ""
    since: datetime


class ActivityPoint(BaseModel):
    label: str
    date_key: str
    submissions: int
    messages: int
    total_activity: int


class TeamWorkBreakdown(BaseModel):
    team_id: int
    team_name: str
    total: int
    completed: int
    pending: int
    reviewed: int


class PersonalAnalyticsResponse(BaseModel):
    range: str
    total_teams_joined: int
    owned_teams: int
    total_submissions: int
    completed_submissions: int
    reviewed_submissions: int
    pending_submissions: int
    completion_rate: float
    total_messages_sent: int
    total_friends: int
    activity_series: list[ActivityPoint]
    submissions_by_team: list[TeamWorkBreakdown]


class SubmissionBreakdownDTO(BaseModel):
    total: int
    completed: int
    reviewed: int
    pending: int


class PublicProfileResponse(BaseModel):
    id: int
    username: str
    relationship: str  # self | friend | request_sent | request_received | none
    pending_request_id: int | None = None
    shares_team: bool = False
    shared_team_id: int | None = None
    shared_team_name: str | None = None
    visible_sections: dict[str, bool]

    # Conditionally populated ONLY when backend visibility rules permit
    full_name: str | None = None
    avatar_url: str | None = None
    job_title: str | None = None
    bio: str | None = None

    total_teams_joined: int | None = None
    owned_teams: int | None = None

    total_submissions: int | None = None
    total_messages_sent: int | None = None

    completed_submissions: int | None = None
    completion_rate: float | None = None

    pending_submissions: int | None = None
    reviewed_submissions: int | None = None

    submission_breakdown: SubmissionBreakdownDTO | None = None
    range: str = "weekly"
    activity_series: list[ActivityPoint] | None = None
    submissions_by_team: list[TeamWorkBreakdown] | None = None


class NotificationResponse(BaseModel):
    id: int
    type: str
    message: str
    related_id: int | None = None
    is_read: bool
    created_at: datetime


class NotificationListResponse(BaseModel):
    unread_count: int
    items: list[NotificationResponse]


class NotificationSettingsDTO(BaseModel):
    task_assigned: bool = True
    deadline_approaching: bool = True
    task_overdue: bool = True
    task_transfer: bool = True
    task_completed: bool = True
    new_blog_post: bool = True
    team_activity: bool = True


class NotificationsReadRequest(BaseModel):
    notification_ids: list[int] | None = None
