import asyncio
from datetime import datetime, timedelta, timezone
import io
from pathlib import Path
import re
import secrets

import bcrypt
import cloudinary
import cloudinary.uploader
from fastapi import Depends, HTTPException, UploadFile, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
import jwt
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.models import (
    UPLOADS_DIR,
    Team,
    TeamMember,
    TeamRole,
    User,
    get_db,
    get_settings,
)

bearer_scheme = HTTPBearer(auto_error=False)

ALLOWED_IMAGE_EXTENSIONS = {".png", ".jpg", ".jpeg", ".webp", ".gif"}
ALLOWED_ATTACHMENT_EXTENSIONS = ALLOWED_IMAGE_EXTENSIONS | {
    ".pdf",
    ".doc",
    ".docx",
    ".txt",
    ".md",
    ".csv",
    ".zip",
    ".pptx",
    ".xlsx",
}
MAX_AVATAR_BYTES = 5 * 1024 * 1024
MAX_BACKGROUND_BYTES = 8 * 1024 * 1024
MAX_ATTACHMENT_BYTES = 15 * 1024 * 1024


def hash_password(plain_password: str) -> str:
    return bcrypt.hashpw(plain_password.encode("utf-8"), bcrypt.gensalt(rounds=12)).decode("utf-8")


def verify_password(plain_password: str, password_hash: str) -> bool:
    try:
        return bcrypt.checkpw(plain_password.encode("utf-8"), password_hash.encode("utf-8"))
    except ValueError:
        return False


def create_access_token(subject: str | int, expires_delta: timedelta | None = None) -> str:
    settings = get_settings()
    now = datetime.now(timezone.utc)
    expire = now + (expires_delta or timedelta(minutes=settings.jwt_access_token_expire_minutes))
    return jwt.encode(
        {"sub": str(subject), "iat": now, "exp": expire},
        settings.jwt_secret_key,
        algorithm=settings.jwt_algorithm,
    )


def decode_access_token(token: str) -> dict | None:
    settings = get_settings()
    try:
        return jwt.decode(token, settings.jwt_secret_key, algorithms=[settings.jwt_algorithm])
    except jwt.PyJWTError:
        return None


def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> User:
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication credentials were not provided.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    payload = decode_access_token(credentials.credentials)
    if payload is None or "sub" not in payload:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired access token.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    try:
        user_id = int(payload["sub"])
    except (TypeError, ValueError):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid token subject.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    user = db.get(User, user_id)
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User account no longer exists.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return user


def get_team_and_membership(team_id: int, user: User, db: Session) -> tuple[Team, TeamMember]:
    team = db.get(Team, team_id)
    if team is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Team not found.")

    membership = db.scalar(
        select(TeamMember).where(TeamMember.team_id == team_id, TeamMember.user_id == user.id)
    )
    if membership is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You must be a member of this team to access it.",
        )
    return team, membership


def require_team_roles(
    membership: TeamMember, allowed_roles: set[TeamRole], action: str = "perform this action"
) -> None:
    if membership.role not in allowed_roles:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"You do not have permission to {action}.",
        )


def find_user_by_identifier(db: Session, identifier: str) -> User | None:
    cleaned = identifier.strip().lower()
    return db.scalar(
        select(User).where(
            or_(func.lower(User.email) == cleaned, func.lower(User.username) == cleaned)
        )
    )


async def save_upload(
    file: UploadFile, *, subdir: str, allowed_extensions: set[str], max_bytes: int
) -> tuple[str, str]:
    base = Path(file.filename or "upload").name
    original_name = re.sub(r"[^a-zA-Z0-9._-]", "_", base)[:120] or "file"
    ext = Path(original_name).suffix.lower()

    if ext not in allowed_extensions:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unsupported file type '{ext or 'unknown'}'.",
        )

    content = await file.read()
    if not content:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Uploaded file is empty.")
    if len(content) > max_bytes:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"File exceeds the {max_bytes // (1024 * 1024)} MB limit.",
        )

    target_dir = UPLOADS_DIR / subdir
    target_dir.mkdir(parents=True, exist_ok=True)
    stored_name = f"{secrets.token_hex(12)}{ext}"
    (target_dir / stored_name).write_bytes(content)
    return f"/uploads/{subdir}/{stored_name}", original_name


def _configure_cloudinary() -> bool:
    settings = get_settings()
    if not settings.cloudinary_enabled:
        return False
    cloudinary.config(
        cloud_name=settings.cloudinary_cloud_name.strip(),
        api_key=settings.cloudinary_api_key.strip(),
        api_secret=settings.cloudinary_api_secret.strip(),
        secure=True,
    )
    return True


async def upload_image_asset(
    file: UploadFile, *, folder: str, max_bytes: int
) -> tuple[str, str | None, str]:
    """Validate an image upload and store it in Cloudinary (or local fallback when unconfigured)."""
    base = Path(file.filename or "image.png").name
    original_name = re.sub(r"[^a-zA-Z0-9._-]", "_", base)[:120] or "image.png"
    ext = Path(original_name).suffix.lower()

    if ext not in ALLOWED_IMAGE_EXTENSIONS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unsupported image type '{ext or 'unknown'}'. Allowed: PNG, JPG, JPEG, WEBP, GIF.",
        )
    if file.content_type and not file.content_type.lower().startswith("image/"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Uploaded file must be a valid image.",
        )

    content = await file.read()
    if not content:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="Uploaded image is empty."
        )
    if len(content) > max_bytes:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"Image exceeds the {max_bytes // (1024 * 1024)} MB limit.",
        )

    if _configure_cloudinary():
        try:
            result = await asyncio.to_thread(
                cloudinary.uploader.upload,
                io.BytesIO(content),
                folder=f"teamflow/{folder}",
                resource_type="image",
                unique_filename=True,
                overwrite=False,
            )
            secure_url = result.get("secure_url")
            public_id = result.get("public_id")
            if not secure_url or not public_id:
                raise RuntimeError("Cloudinary response missing secure_url or public_id.")
            return str(secure_url), str(public_id), original_name
        except HTTPException:
            raise
        except Exception as exc:
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail=f"Image upload to Cloudinary failed: {exc.__class__.__name__}.",
            ) from exc

    target_dir = UPLOADS_DIR / folder
    target_dir.mkdir(parents=True, exist_ok=True)
    stored_name = f"{secrets.token_hex(12)}{ext}"
    (target_dir / stored_name).write_bytes(content)
    return f"/uploads/{folder}/{stored_name}", None, original_name


def delete_image_asset(public_id: str | None) -> bool:
    """Delete a Cloudinary image asset by public_id without raising on transient cleanup issues."""
    if not public_id or not _configure_cloudinary():
        return False
    try:
        res = cloudinary.uploader.destroy(public_id, resource_type="image", invalidate=True)
        return isinstance(res, dict) and res.get("result") in {"ok", "not found"}
    except Exception:
        return False
