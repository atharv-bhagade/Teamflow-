from collections.abc import Generator
from functools import lru_cache
from pathlib import Path
import ssl
from urllib.parse import quote_plus

from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy import create_engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

BACKEND_DIR = Path(__file__).resolve().parents[2]
UPLOADS_DIR = BACKEND_DIR / "uploads"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(BACKEND_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "TeamFlow API"
    environment: str = "development"
    frontend_origin: str = "http://localhost:5173"

    db_host: str = "127.0.0.1"
    db_port: int = 3306
    db_user: str = "root"
    db_password: str = ""
    db_name: str = "teamflow"
    db_ssl_ca: str = ""
    db_connect_timeout: int = 10
    database_url: str | None = None

    jwt_secret_key: str = "teamflow-dev-secret-key-change-in-production-9f4e2a8c1b7d3e60"
    jwt_algorithm: str = "HS256"
    jwt_access_token_expire_minutes: int = 1440

    cloudinary_cloud_name: str = ""
    cloudinary_api_key: str = ""
    cloudinary_api_secret: str = ""

    @property
    def cloudinary_enabled(self) -> bool:
        return bool(
            self.cloudinary_cloud_name.strip()
            and self.cloudinary_api_key.strip()
            and self.cloudinary_api_secret.strip()
        )

    @property
    def sqlalchemy_database_url(self) -> str:
        if self.database_url:
            return self.database_url
        user = quote_plus(self.db_user)
        password = quote_plus(self.db_password)
        auth = f"{user}:{password}" if self.db_password else user
        return f"mysql+pymysql://{auth}@{self.db_host}:{self.db_port}/{self.db_name}?charset=utf8mb4"

    @property
    def ssl_ca_path(self) -> Path | None:
        raw = self.db_ssl_ca.strip()
        if not raw:
            return None
        path = Path(raw).expanduser()
        if path.is_absolute():
            return path
        backend_candidate = (BACKEND_DIR / path).resolve()
        if backend_candidate.is_file():
            return backend_candidate
        repo_candidate = (BACKEND_DIR.parent / path).resolve()
        if repo_candidate.is_file():
            return repo_candidate
        return backend_candidate

    @property
    def db_connect_args(self) -> dict:
        if not self.sqlalchemy_database_url.startswith("mysql"):
            return {}
        args: dict = {"connect_timeout": self.db_connect_timeout}
        ca_path = self.ssl_ca_path
        if ca_path is not None:
            if not ca_path.is_file():
                raise FileNotFoundError(
                    f"DB_SSL_CA certificate file not found at '{ca_path}'. "
                    "Verify DB_SSL_CA in backend/.env."
                )
            ssl_context = ssl.create_default_context(cafile=str(ca_path))
            ssl_context.check_hostname = True
            ssl_context.verify_mode = ssl.CERT_REQUIRED
            args["ssl"] = ssl_context
        return args

    @property
    def safe_db_target(self) -> str:
        ssl_mode = "ssl-ca" if self.ssl_ca_path else "no-ssl"
        return f"{self.db_host}:{self.db_port}/{self.db_name} ({ssl_mode})"

    @property
    def cors_origins(self) -> list[str]:
        origins = [o.strip() for o in self.frontend_origin.split(",") if o.strip()]
        for default_origin in ("http://localhost:5173", "http://127.0.0.1:5173"):
            if default_origin not in origins:
                origins.append(default_origin)
        return origins


@lru_cache
def get_settings() -> Settings:
    return Settings()


class Base(DeclarativeBase):
    pass


settings = get_settings()
engine_kwargs: dict = {"pool_pre_ping": True}
if settings.sqlalchemy_database_url.startswith("mysql"):
    engine_kwargs["pool_recycle"] = 1800
    engine_kwargs["connect_args"] = settings.db_connect_args

engine = create_engine(settings.sqlalchemy_database_url, **engine_kwargs)
SessionLocal = sessionmaker(
    bind=engine,
    autoflush=False,
    autocommit=False,
    expire_on_commit=False,
)


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
