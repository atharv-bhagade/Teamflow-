from datetime import datetime
import re

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator

from app.models import (
    DEFAULT_APPEARANCE_SETTINGS,
    DEFAULT_NOTIFICATION_SETTINGS,
    DEFAULT_VISIBILITY_SETTINGS,
)

USERNAME_PATTERN = re.compile(r"^[a-zA-Z0-9._-]+$")


class UserPublic(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    full_name: str
    username: str
    email: EmailStr
    bio: str = ""
    job_title: str = ""
    avatar_url: str | None = None
    visibility_settings: dict[str, str] = Field(
        default_factory=lambda: dict(DEFAULT_VISIBILITY_SETTINGS)
    )
    appearance_settings: dict = Field(
        default_factory=lambda: dict(DEFAULT_APPEARANCE_SETTINGS)
    )
    notification_settings: dict[str, bool] = Field(
        default_factory=lambda: dict(DEFAULT_NOTIFICATION_SETTINGS)
    )
    created_at: datetime

    @field_validator("visibility_settings", mode="before")
    @classmethod
    def merge_visibility_defaults(cls, value):
        merged = dict(DEFAULT_VISIBILITY_SETTINGS)
        if isinstance(value, dict):
            for key, mode in value.items():
                if key in merged and isinstance(mode, str):
                    merged[key] = mode
        return merged

    @field_validator("appearance_settings", mode="before")
    @classmethod
    def merge_appearance_defaults(cls, value):
        merged = dict(DEFAULT_APPEARANCE_SETTINGS)
        if isinstance(value, dict):
            for key in merged:
                if key in value:
                    merged[key] = value[key]
        return merged

    @field_validator("notification_settings", mode="before")
    @classmethod
    def merge_notification_defaults(cls, value):
        merged = dict(DEFAULT_NOTIFICATION_SETTINGS)
        if isinstance(value, dict):
            for key in merged:
                if key in value and isinstance(value[key], bool):
                    merged[key] = value[key]
        return merged


class UserBrief(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    full_name: str
    username: str
    avatar_url: str | None = None
    job_title: str = ""


class RegisterRequest(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=120)
    username: str = Field(..., min_length=3, max_length=50)
    email: EmailStr
    password: str = Field(..., min_length=8, max_length=128)

    @field_validator("full_name")
    @classmethod
    def clean_full_name(cls, value: str) -> str:
        cleaned = value.strip()
        if len(cleaned) < 2:
            raise ValueError("Full name must be at least 2 characters.")
        return cleaned

    @field_validator("username")
    @classmethod
    def clean_username(cls, value: str) -> str:
        cleaned = value.strip()
        if len(cleaned) < 3:
            raise ValueError("Username must be at least 3 characters.")
        if not USERNAME_PATTERN.match(cleaned):
            raise ValueError(
                "Username can only contain letters, numbers, dots, hyphens, and underscores."
            )
        return cleaned.lower()

    @field_validator("email")
    @classmethod
    def clean_email(cls, value: EmailStr) -> str:
        return str(value).strip().lower()


class LoginRequest(BaseModel):
    identifier: str = Field(..., min_length=2, max_length=255)
    password: str = Field(..., min_length=1, max_length=128)


class AuthResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserPublic
