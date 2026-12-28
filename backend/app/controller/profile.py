from fastapi import APIRouter, Body, Depends, File, HTTPException, Query, UploadFile, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.dtos.auth import UserPublic
from app.dtos.profile import (
    AppearanceSettingsDTO,
    FriendItemResponse,
    FriendRequestCreate,
    FriendRequestResponse,
    NotificationListResponse,
    NotificationSettingsDTO,
    NotificationsReadRequest,
    PersonalAnalyticsResponse,
    ProfileUpdateRequest,
    PublicProfileResponse,
    UserSearchResult,
    VisibilitySettingsDTO,
)
from app.models import DEFAULT_APPEARANCE_SETTINGS, User, get_db
from app.repo import profile_repo, team_repo
from app.repo.auth_repo import (
    MAX_AVATAR_BYTES,
    MAX_BACKGROUND_BYTES,
    delete_image_asset,
    get_current_user,
    upload_image_asset,
)

router = APIRouter(tags=["Profile, Friends & Analytics"])


@router.get("/api/users/me", response_model=UserPublic)
def get_my_profile(current_user: User = Depends(get_current_user)) -> UserPublic:
    return UserPublic.model_validate(current_user)


@router.delete("/api/users/me", status_code=status.HTTP_204_NO_CONTENT)
def delete_my_account(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> None:
    team_repo.delete_user_account(db, current_user)


@router.patch("/api/users/me", response_model=UserPublic)
def update_my_profile(
    payload: ProfileUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> UserPublic:
    if payload.full_name is not None:
        cleaned = payload.full_name.strip()
        if len(cleaned) < 2:
            raise HTTPException(status_code=400, detail="Full name must be at least 2 characters.")
        current_user.full_name = cleaned

    if payload.username is not None and payload.username != current_user.username:
        taken = db.scalar(
            select(User.id).where(
                func.lower(User.username) == payload.username.lower(),
                User.id != current_user.id,
            )
        )
        if taken is not None:
            raise HTTPException(status_code=409, detail="This username is already taken.")
        current_user.username = payload.username

    if payload.bio is not None:
        current_user.bio = payload.bio.strip()
    if payload.job_title is not None:
        current_user.job_title = payload.job_title.strip()

    db.commit()
    db.refresh(current_user)
    return UserPublic.model_validate(current_user)


@router.get("/api/users/me/visibility", response_model=VisibilitySettingsDTO)
def get_my_visibility(current_user: User = Depends(get_current_user)) -> VisibilitySettingsDTO:
    return VisibilitySettingsDTO(**profile_repo.get_effective_visibility(current_user))


@router.patch("/api/users/me/visibility", response_model=UserPublic)
def update_my_visibility(
    payload: VisibilitySettingsDTO,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> UserPublic:
    current_user.visibility_settings = payload.model_dump(mode="json")
    db.commit()
    db.refresh(current_user)
    return UserPublic.model_validate(current_user)


@router.patch("/api/users/me/appearance", response_model=UserPublic)
def update_my_appearance(
    payload: AppearanceSettingsDTO,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> UserPublic:
    existing = dict(DEFAULT_APPEARANCE_SETTINGS)
    if isinstance(current_user.appearance_settings, dict):
        existing.update(current_user.appearance_settings)

    updated = {
        "bg_type": payload.bg_type,
        "bg_color": payload.bg_color,
        "bg_image_url": existing.get("bg_image_url"),
        "bg_image_public_id": existing.get("bg_image_public_id"),
        "card_opacity": round(payload.card_opacity, 2),
        "card_border_color": payload.card_border_color,
    }
    if payload.bg_type == "image" and not updated["bg_image_url"]:
        raise HTTPException(
            status_code=400, detail="Upload a background image before selecting image mode."
        )
    if payload.bg_type == "default":
        updated["bg_color"] = DEFAULT_APPEARANCE_SETTINGS["bg_color"]

    current_user.appearance_settings = updated
    db.commit()
    db.refresh(current_user)
    return UserPublic.model_validate(current_user)


@router.post("/api/users/me/appearance/background", response_model=UserPublic)
async def upload_background_image(
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> UserPublic:
    bg_url, public_id, _ = await upload_image_asset(
        file,
        folder="backgrounds",
        max_bytes=MAX_BACKGROUND_BYTES,
    )
    existing = dict(DEFAULT_APPEARANCE_SETTINGS)
    if isinstance(current_user.appearance_settings, dict):
        existing.update(current_user.appearance_settings)

    old_public_id = existing.get("bg_image_public_id")
    existing["bg_type"] = "image"
    existing["bg_image_url"] = bg_url
    existing["bg_image_public_id"] = public_id
    current_user.appearance_settings = existing
    try:
        db.commit()
    except Exception:
        db.rollback()
        if public_id:
            delete_image_asset(public_id)
        raise
    if old_public_id and old_public_id != public_id:
        delete_image_asset(old_public_id)
    db.refresh(current_user)
    return UserPublic.model_validate(current_user)


@router.delete("/api/users/me/appearance/background", response_model=UserPublic)
def delete_background_image(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> UserPublic:
    existing = dict(DEFAULT_APPEARANCE_SETTINGS)
    if isinstance(current_user.appearance_settings, dict):
        existing.update(current_user.appearance_settings)

    old_public_id = existing.get("bg_image_public_id")
    existing["bg_image_url"] = None
    existing["bg_image_public_id"] = None
    if existing.get("bg_type") == "image":
        existing["bg_type"] = "default"
    current_user.appearance_settings = existing
    db.commit()
    if old_public_id:
        delete_image_asset(old_public_id)
    db.refresh(current_user)
    return UserPublic.model_validate(current_user)


@router.post("/api/users/me/avatar", response_model=UserPublic)
async def upload_avatar(
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> UserPublic:
    avatar_url, public_id, _ = await upload_image_asset(
        file,
        folder="avatars",
        max_bytes=MAX_AVATAR_BYTES,
    )
    old_public_id = current_user.avatar_public_id
    current_user.avatar_url = avatar_url
    current_user.avatar_public_id = public_id
    try:
        db.commit()
    except Exception:
        db.rollback()
        if public_id:
            delete_image_asset(public_id)
        raise
    if old_public_id and old_public_id != public_id:
        delete_image_asset(old_public_id)
    db.refresh(current_user)
    return UserPublic.model_validate(current_user)


@router.delete("/api/users/me/avatar", response_model=UserPublic)
def delete_avatar(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> UserPublic:
    old_public_id = current_user.avatar_public_id
    current_user.avatar_url = None
    current_user.avatar_public_id = None
    db.commit()
    if old_public_id:
        delete_image_asset(old_public_id)
    db.refresh(current_user)
    return UserPublic.model_validate(current_user)


@router.get("/api/users/search", response_model=list[UserSearchResult])
def search_users(
    q: str = Query(default="", max_length=100),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[UserSearchResult]:
    return profile_repo.search_registered_users(db, current_user, q)


@router.get("/api/users/{user_id}/profile", response_model=PublicProfileResponse)
def get_public_profile(
    user_id: int,
    time_range: str = Query(default="weekly", alias="range", pattern="^(weekly|monthly)$"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> PublicProfileResponse:
    return profile_repo.build_public_profile(db, current_user, user_id, time_range)


@router.get("/api/friends", response_model=list[FriendItemResponse])
def list_friends(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[FriendItemResponse]:
    return profile_repo.list_user_friends(db, current_user)


@router.get("/api/friends/requests", response_model=dict[str, list[FriendRequestResponse]])
def list_friend_requests(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, list[FriendRequestResponse]]:
    return profile_repo.list_pending_friend_requests(db, current_user)


@router.post(
    "/api/friends/requests",
    response_model=FriendRequestResponse,
    status_code=status.HTTP_201_CREATED,
)
def send_friend_request(
    payload: FriendRequestCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> FriendRequestResponse:
    return profile_repo.create_friend_request(db, current_user, payload.receiver_id)


@router.post("/api/friends/requests/{request_id}/accept", response_model=FriendRequestResponse)
def accept_friend_request(
    request_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> FriendRequestResponse:
    return profile_repo.respond_friend_request(db, request_id, current_user, accept=True)


@router.post("/api/friends/requests/{request_id}/reject", response_model=FriendRequestResponse)
def reject_friend_request(
    request_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> FriendRequestResponse:
    return profile_repo.respond_friend_request(db, request_id, current_user, accept=False)


@router.delete("/api/friends/{friend_user_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_friend(
    friend_user_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> None:
    profile_repo.delete_friendship(db, current_user, friend_user_id)


@router.get("/api/analytics/me", response_model=PersonalAnalyticsResponse)
def get_my_analytics(
    time_range: str = Query(default="weekly", alias="range", pattern="^(weekly|monthly)$"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> PersonalAnalyticsResponse:
    return profile_repo.compute_user_analytics(db, current_user.id, time_range)


@router.get("/api/users/me/notifications/settings", response_model=NotificationSettingsDTO)
def get_my_notification_settings(
    current_user: User = Depends(get_current_user),
) -> NotificationSettingsDTO:
    return NotificationSettingsDTO(**profile_repo.get_effective_notification_settings(current_user))


@router.patch("/api/users/me/notifications/settings", response_model=UserPublic)
def update_my_notification_settings(
    payload: NotificationSettingsDTO,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> UserPublic:
    current_user.notification_settings = payload.model_dump(mode="json")
    db.commit()
    db.refresh(current_user)
    return UserPublic.model_validate(current_user)


@router.get("/api/notifications", response_model=NotificationListResponse)
def get_my_notifications(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> NotificationListResponse:
    return profile_repo.list_notifications(db, current_user)


@router.post("/api/notifications/read", status_code=status.HTTP_204_NO_CONTENT)
def read_all_notifications(
    payload: NotificationsReadRequest | None = Body(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> None:
    profile_repo.mark_notifications_read(
        db, current_user, payload.notification_ids if payload else None
    )
