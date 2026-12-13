from datetime import datetime, timedelta, timezone

from app.models import Message
from tests.conftest import register_and_get_headers


def test_workspace_submissions_chat_and_activity(client):
    _, owner_h = register_and_get_headers(
        client, full_name="Owner One", username="wowner", email="wowner@tf.dev"
    )
    _, member_h = register_and_get_headers(
        client, full_name="Member One", username="wmember", email="wmember@tf.dev"
    )
    _, outsider_h = register_and_get_headers(
        client, full_name="Outsider One", username="outsider", email="out@tf.dev"
    )

    team = client.post(
        "/api/teams",
        json={"name": "Sprint Alpha", "description": "Q4 Launch"},
        headers=owner_h,
    ).json()

    client.post(
        "/api/teams/join",
        json={"invite_code": team["invite_code"]},
        headers=member_h,
    )

    # Non-member cannot read/write messages or submissions
    assert client.get(f"/api/teams/{team['id']}/messages", headers=outsider_h).status_code == 403
    assert (
        client.post(
            f"/api/teams/{team['id']}/messages",
            json={"content": "Sneak in"},
            headers=outsider_h,
        ).status_code
        == 403
    )
    assert client.get(f"/api/teams/{team['id']}/submissions", headers=outsider_h).status_code == 403

    # Member submits work with an attachment
    sub_res = client.post(
        f"/api/teams/{team['id']}/submissions",
        data={"title": "API Spec v1", "description": "Completed OpenAPI contract"},
        files={"attachment": ("spec.txt", b"openapi: 3.1.0", "text/plain")},
        headers=member_h,
    )
    assert sub_res.status_code == 201
    submission = sub_res.json()
    assert submission["status"] == "pending"
    assert submission["attachment_name"] == "spec.txt"
    assert submission["attachment_url"].startswith("/uploads/attachments/")

    # Regular member cannot approve own submission
    assert (
        client.patch(
            f"/api/teams/{team['id']}/submissions/{submission['id']}",
            json={"status": "completed"},
            headers=member_h,
        ).status_code
        == 403
    )

    # Owner marks submission as completed with a note
    upd = client.patch(
        f"/api/teams/{team['id']}/submissions/{submission['id']}",
        json={"status": "completed", "reviewer_note": "Great work!"},
        headers=owner_h,
    )
    assert upd.status_code == 200
    assert upd.json()["status"] == "completed"
    assert upd.json()["reviewer_note"] == "Great work!"

    # Chronological chat messages
    m1 = client.post(
        f"/api/teams/{team['id']}/messages",
        json={"content": "First message"},
        headers=owner_h,
    )
    m2 = client.post(
        f"/api/teams/{team['id']}/messages",
        json={"content": "Second reply"},
        headers=member_h,
    )
    assert m1.status_code == 201 and m2.status_code == 201

    msgs = client.get(f"/api/teams/{team['id']}/messages", headers=member_h).json()
    assert [m["content"] for m in msgs] == ["First message", "Second reply"]
    assert msgs[0]["is_pinned"] is False

    # Non-member cannot pin a message
    assert (
        client.patch(
            f"/api/teams/{team['id']}/messages/{msgs[0]['id']}/pin",
            json={"is_pinned": True},
            headers=outsider_h,
        ).status_code
        == 403
    )

    # Member pins and unpins a message
    pin_res = client.patch(
        f"/api/teams/{team['id']}/messages/{msgs[0]['id']}/pin",
        json={"is_pinned": True},
        headers=member_h,
    )
    assert pin_res.status_code == 200
    assert pin_res.json()["is_pinned"] is True
    assert pin_res.json()["pinned_by"]["username"] == "wmember"

    unpin_res = client.patch(
        f"/api/teams/{team['id']}/messages/{msgs[0]['id']}/pin",
        json={"is_pinned": False},
        headers=owner_h,
    )
    assert unpin_res.status_code == 200
    assert unpin_res.json()["is_pinned"] is False
    assert unpin_res.json()["pinned_by"] is None

    # Team activity includes submissions and joins, but excludes chat messages
    activity = client.get(f"/api/teams/{team['id']}/activity", headers=owner_h).json()
    activity_types = {item["type"] for item in activity}
    assert {"submission", "member_joined"}.issubset(activity_types)
    assert "message" not in activity_types


def test_message_edit_5min_unsend_and_delete(client, db_session):
    _, owner_h = register_and_get_headers(
        client, full_name="Owner Chat", username="ownchat", email="ownchat@tf.dev"
    )
    _, member_h = register_and_get_headers(
        client, full_name="Member Chat", username="memchat", email="memchat@tf.dev"
    )

    team = client.post(
        "/api/teams",
        json={"name": "Chat Room", "description": "Edit/Unsend/Delete"},
        headers=owner_h,
    ).json()
    client.post("/api/teams/join", json={"invite_code": team["invite_code"]}, headers=member_h)

    m1 = client.post(
        f"/api/teams/{team['id']}/messages",
        json={"content": "Original text"},
        headers=member_h,
    ).json()

    # Non-sender cannot edit
    assert (
        client.patch(
            f"/api/teams/{team['id']}/messages/{m1['id']}",
            json={"content": "Hacked"},
            headers=owner_h,
        ).status_code
        == 403
    )

    # Sender edits within 5 minutes -> succeeds
    ed = client.patch(
        f"/api/teams/{team['id']}/messages/{m1['id']}",
        json={"content": "Edited text"},
        headers=member_h,
    )
    assert ed.status_code == 200
    assert ed.json()["content"] == "Edited text"
    assert ed.json()["edited_at"] is not None

    # After 6 minutes, edit is blocked with 400
    row = db_session.get(Message, m1["id"])
    row.created_at = datetime.now(timezone.utc) - timedelta(minutes=6)
    db_session.commit()
    expired = client.patch(
        f"/api/teams/{team['id']}/messages/{m1['id']}",
        json={"content": "Too late"},
        headers=member_h,
    )
    assert expired.status_code == 400

    # Pin then unsend -> clears content, marks is_unsent, automatically unpins
    client.patch(
        f"/api/teams/{team['id']}/messages/{m1['id']}/pin",
        json={"is_pinned": True},
        headers=owner_h,
    )
    uns = client.post(
        f"/api/teams/{team['id']}/messages/{m1['id']}/unsend", headers=member_h
    )
    assert uns.status_code == 200
    assert uns.json()["is_unsent"] is True
    assert uns.json()["content"] == ""
    assert uns.json()["is_pinned"] is False

    # Owner deletes message -> 204 and removed from messages list
    m2 = client.post(
        f"/api/teams/{team['id']}/messages",
        json={"content": "Owner msg"},
        headers=owner_h,
    ).json()
    # Member cannot delete owner's message
    assert (
        client.delete(
            f"/api/teams/{team['id']}/messages/{m2['id']}", headers=member_h
        ).status_code
        == 403
    )
    # Owner can delete member's message
    assert (
        client.delete(
            f"/api/teams/{team['id']}/messages/{m1['id']}", headers=owner_h
        ).status_code
        == 204
    )
    remaining = client.get(f"/api/teams/{team['id']}/messages", headers=owner_h).json()
    assert [m["id"] for m in remaining] == [m2["id"]]

