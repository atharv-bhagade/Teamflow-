import ssl
from pathlib import Path
from unittest.mock import patch

import certifi
import pymysql.connections
import pytest
from sqlalchemy import create_engine, inspect

from app.models import Base
from app.models.database import BACKEND_DIR, Settings


def test_health_endpoint(client):
    res = client.get("/api/health")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "ok"
    assert "TeamFlow" in body["service"]
    assert "database_ssl" in body


def test_gzip_compression_enabled(client):
    res = client.get("/openapi.json", headers={"Accept-Encoding": "gzip"})
    assert res.status_code == 200
    assert res.headers.get("content-encoding") == "gzip"


def test_health_endpoint_hides_password_on_db_error(client):
    secret = "SuperSecretAivenPassword!123"
    with patch("app.main.engine.connect", side_effect=RuntimeError(f"failed with {secret}")):
        res = client.get("/api/health")
    assert res.status_code == 200
    body = res.json()
    assert body["database"] == "unavailable (RuntimeError)"
    assert secret not in str(body)


def test_local_mysql_settings_without_ssl():
    cfg = Settings(
        _env_file=None,
        db_host="127.0.0.1",
        db_port=3306,
        db_user="root",
        db_password="local#pass",
        db_name="teamflow",
        db_ssl_ca="",
    )
    assert cfg.ssl_ca_path is None
    assert "root:local%23pass@127.0.0.1:3306/teamflow" in cfg.sqlalchemy_database_url
    args = cfg.db_connect_args
    assert args == {"connect_timeout": 10}
    assert "ssl" not in args
    assert "no-ssl" in cfg.safe_db_target
    assert "local#pass" not in cfg.safe_db_target


def test_aiven_mysql_ssl_context_and_pymysql_compatibility():
    ca_file = certifi.where()
    cfg = Settings(
        _env_file=None,
        db_host="mysql-demo.aivencloud.com",
        db_port=24567,
        db_user="avnadmin",
        db_password="Aiven*Secret@Pass",
        db_name="defaultdb",
        db_ssl_ca=ca_file,
    )
    assert cfg.ssl_ca_path == Path(ca_file)
    args = cfg.db_connect_args
    assert args["connect_timeout"] == 10
    ctx = args["ssl"]
    assert isinstance(ctx, ssl.SSLContext)
    assert ctx.verify_mode == ssl.CERT_REQUIRED
    assert ctx.check_hostname is True
    assert "ssl-ca" in cfg.safe_db_target
    assert "Aiven*Secret@Pass" not in cfg.safe_db_target

    # Verify PyMySQL accepts the SSLContext object and SQLAlchemy engine creation succeeds
    pymysql_ctx = pymysql.connections.Connection._create_ssl_ctx(None, ctx)
    assert pymysql_ctx is ctx
    test_engine = create_engine(cfg.sqlalchemy_database_url, connect_args=args)
    test_engine.dispose()


def test_missing_ssl_ca_raises_clear_error_without_password():
    secret = "NeverLeakThisPassword999"
    cfg = Settings(
        _env_file=None,
        db_host="mysql-demo.aivencloud.com",
        db_port=24567,
        db_user="avnadmin",
        db_password=secret,
        db_name="defaultdb",
        db_ssl_ca="nonexistent-aiven-ca.pem",
    )
    assert cfg.ssl_ca_path == (BACKEND_DIR / "nonexistent-aiven-ca.pem").resolve()
    with pytest.raises(FileNotFoundError) as exc_info:
        _ = cfg.db_connect_args
    message = str(exc_info.value)
    assert "DB_SSL_CA certificate file not found" in message
    assert secret not in message


def test_relative_ssl_ca_resolves_repo_root_fallback(tmp_path, monkeypatch):
    fake_repo = tmp_path / "repo"
    fake_backend = fake_repo / "backend"
    fake_backend.mkdir(parents=True)
    root_ca = fake_repo / "ca.pem"
    root_ca.write_text(Path(certifi.where()).read_text(encoding="utf-8"), encoding="utf-8")

    monkeypatch.setattr("app.models.database.BACKEND_DIR", fake_backend)
    cfg = Settings(
        _env_file=None,
        db_host="mysql-demo.aivencloud.com",
        db_port=24567,
        db_user="avnadmin",
        db_password="secret",
        db_name="teamflow",
        db_ssl_ca="ca.pem",
    )
    assert cfg.ssl_ca_path == root_ca.resolve()
    assert isinstance(cfg.db_connect_args["ssl"], ssl.SSLContext)


def test_all_schema_tables_created(db_session):
    inspector = inspect(db_session.bind)
    tables = set(inspector.get_table_names())
    expected = {
        "users",
        "teams",
        "team_members",
        "team_invitations",
        "work_submissions",
        "messages",
        "friend_requests",
        "friends",
        "notifications",
        "leadership_transfers",
        "tasks",
        "task_transfer_requests",
        "contribution_records",
        "blog_posts",
        "work_submission_attachments",
    }
    assert expected.issubset(tables)
    assert len(Base.metadata.tables) == 15
