from sqlalchemy import inspect

from app.models import Base


def test_health_endpoint(client):
    res = client.get("/api/health")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "ok"
    assert "TeamFlow" in body["service"]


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
