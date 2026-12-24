import asyncio
from contextlib import asynccontextmanager
import logging

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text
from sqlalchemy.exc import OperationalError

from app.controller import auth, profile, teams, workspace
from app.models import SessionLocal, UPLOADS_DIR, engine, get_settings
from app.repo.team_repo import evaluate_due_successions
from app.repo.workspace_repo import evaluate_due_task_deadlines

logger = logging.getLogger("teamflow.db")
settings = get_settings()
UPLOADS_DIR.mkdir(parents=True, exist_ok=True)


async def _succession_watcher() -> None:
    while True:
        await asyncio.sleep(60)
        try:
            with SessionLocal() as db:
                evaluate_due_successions(db)
                evaluate_due_task_deadlines(db)
        except Exception:
            # Never crash the API server if DB is temporarily unavailable
            pass


@asynccontextmanager
async def lifespan(_app: FastAPI):
    task = asyncio.create_task(_succession_watcher())
    try:
        yield
    finally:
        task.cancel()
        try:
            await task
        except asyncio.CancelledError:
            pass


app = FastAPI(
    title=settings.app_name,
    version="1.0.0",
    docs_url="/docs",
    redoc_url="/redoc",
    lifespan=lifespan,
)

app.add_middleware(GZipMiddleware, minimum_size=500)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.mount("/uploads", StaticFiles(directory=str(UPLOADS_DIR)), name="uploads")

app.include_router(auth.router)
app.include_router(teams.router)
app.include_router(workspace.router)
app.include_router(profile.router)


@app.exception_handler(OperationalError)
async def db_operational_error_handler(_request: Request, exc: OperationalError) -> JSONResponse:
    logger.error(
        "Database connection error on %s (%s)",
        settings.safe_db_target,
        exc.__class__.__name__,
    )
    return JSONResponse(
        status_code=503,
        content={
            "detail": "Database connection unavailable. Verify database credentials, SSL CA path, and network access."
        },
    )


@app.get("/api/health", tags=["System"])
def health_check() -> dict:
    db_status = "connected"
    try:
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
    except Exception as exc:
        logger.warning(
            "Health check database probe failed on %s (%s)",
            settings.safe_db_target,
            exc.__class__.__name__,
        )
        db_status = f"unavailable ({exc.__class__.__name__})"
    return {
        "status": "ok",
        "service": settings.app_name,
        "database": db_status,
        "database_ssl": bool(settings.ssl_ca_path),
    }
