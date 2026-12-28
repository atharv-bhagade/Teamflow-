from datetime import datetime, timedelta, timezone
from unittest.mock import patch

from app.models import Team, User
from app.repo.team_repo import evaluate_team_succession
from tests.conftest import register_and_get_headers


def test_team_creation_invitations_and_ownership_transfer(client):
    alice, alice_h = register_and_get_headers(
        client, full_name="Alice Owner", username="alice", email="alice@tf.dev"
    )
    bob, bob_h = register_and_get_headers(
        client, full_name="Bob Member", username="bob", email="bob@tf.dev"
    )
    charlie, charlie_h = register_and_get_headers(
        client, full_name="Charlie Joiner", username="charlie", email="charlie@tf.dev"
    )

    # 1. Alice creates a team
    create_res = client.post(
        "/api/teams",
        json={"name": "Core Platform", "description": "Backend and API team"},
        headers=alice_h,
    )
    assert create_res.status_code == 201
    team = create_res.json()
    assert team["my_role"] == "owner"
    assert team["member_count"] == 1
    assert team["invite_code"].startswith("TF-")

    # 2. Bob cannot view team before joining
    assert client.get(f"/api/teams/{team['id']}", headers=bob_h).status_code == 403

    # 3. Alice invites Bob -> Bob is NOT auto-added
    inv_res = client.post(
        f"/api/teams/{team['id']}/invitations",
        json={"identifier": "bob"},
        headers=alice_h,
    )
    assert inv_res.status_code == 201
    invitation = inv_res.json()
    assert invitation["status"] == "pending"

    # Still forbidden until Bob accepts
    assert client.get(f"/api/teams/{team['id']}", headers=bob_h).status_code == 403

    # Bob sees pending invitation and accepts
    pending = client.get("/api/invitations/pending", headers=bob_h).json()
    assert len(pending) == 1
    assert pending[0]["id"] == invitation["id"]

    accept_res = client.post(f"/api/invitations/{invitation['id']}/accept", headers=bob_h)
    assert accept_res.status_code == 200
    assert accept_res.json()["status"] == "accepted"

    # Now Bob can view team
    detail = client.get(f"/api/teams/{team['id']}", headers=bob_h).json()
    assert detail["member_count"] == 2
    assert detail["my_role"] == "member"

    # 4. Charlie joins via invite code
    join_res = client.post(
        "/api/teams/join",
        json={"invite_code": team["invite_code"]},
        headers=charlie_h,
    )
    assert join_res.status_code == 200
    assert join_res.json()["member_count"] == 3

    # 5. Bob (member) cannot transfer ownership
    forbid = client.post(
        f"/api/teams/{team['id']}/transfer-ownership",
        json={"new_owner_id": bob["id"]},
        headers=bob_h,
    )
    assert forbid.status_code == 403

    # 6. Alice transfers ownership to Bob
    transfer = client.post(
        f"/api/teams/{team['id']}/transfer-ownership",
        json={"new_owner_id": bob["id"]},
        headers=alice_h,
    )
    assert transfer.status_code == 200
    updated = transfer.json()
    assert updated["owner_id"] == bob["id"]
    assert updated["my_role"] == "member"

    roles_by_user = {m["user_id"]: m["role"] for m in updated["members"]}
    assert roles_by_user[bob["id"]] == "owner"
    assert roles_by_user[alice["id"]] == "member"
    assert roles_by_user[charlie["id"]] == "member"


def test_reject_invitation_does_not_add_member(client):
    _, alice_h = register_and_get_headers(
        client, full_name="Alice Two", username="alice2", email="alice2@tf.dev"
    )
    _, dave_h = register_and_get_headers(
        client, full_name="Dave Decline", username="dave", email="dave@tf.dev"
    )

    team = client.post(
        "/api/teams",
        json={"name": "Design Guild", "description": "UI/UX"},
        headers=alice_h,
    ).json()

    inv = client.post(
        f"/api/teams/{team['id']}/invitations",
        json={"identifier": "dave@tf.dev"},
        headers=alice_h,
    ).json()

    rej = client.post(f"/api/invitations/{inv['id']}/reject", headers=dave_h)
    assert rej.status_code == 200
    assert rej.json()["status"] == "rejected"

    assert client.get(f"/api/teams/{team['id']}", headers=dave_h).status_code == 403
    assert client.get("/api/teams", headers=dave_h).json() == []


def test_backup_recommendation_15min_cooldown_and_auto_succession(client, db_session):
    owner, owner_h = register_and_get_headers(
        client, full_name="Lea Leader", username="lealeader", email="lea@tf.dev"
    )
    backup, backup_h = register_and_get_headers(
        client, full_name="Ben Backup", username="benbackup", email="ben@tf.dev"
    )
    teammate, mate_h = register_and_get_headers(
        client, full_name="Mia Member", username="miamember", email="mia@tf.dev"
    )

    team = client.post(
        "/api/teams",
        json={"name": "Succession Squad", "description": "Continuity test"},
        headers=owner_h,
    ).json()

    # Solo team has no recommendation yet
    assert client.get("/api/teams/backup-recommendations", headers=owner_h).json() == []

    # Ben joins -> immediately recommended as backup leader
    client.post("/api/teams/join", json={"invite_code": team["invite_code"]}, headers=backup_h)
    recs = client.get("/api/teams/backup-recommendations", headers=owner_h).json()
    assert len(recs) == 1
    assert recs[0]["recommended_member"]["id"] == backup["id"]

    # Dismissing hides popup for 15 minutes AND does NOT reset leader_last_active_at
    team_row = db_session.get(Team, team["id"])
    old_active = datetime.now(timezone.utc) - timedelta(days=5)
    team_row.leader_last_active_at = old_active
    db_session.commit()

    assert (
        client.post(
            f"/api/teams/{team['id']}/backup-recommendation/dismiss", headers=owner_h
        ).status_code
        == 204
    )
    assert client.get("/api/teams/backup-recommendations", headers=owner_h).json() == []

    # GET requests and dismiss did NOT reset leader_last_active_at
    db_session.refresh(team_row)
    assert abs((team_row.leader_last_active_at.replace(tzinfo=timezone.utc) - old_active).total_seconds()) < 5

    # Simulate 16 minutes passing -> recommendation reappears
    team_row.backup_prompt_dismissed_at = datetime.now(timezone.utc) - timedelta(minutes=16)
    db_session.commit()
    recs_again = client.get("/api/teams/backup-recommendations", headers=owner_h).json()
    assert len(recs_again) == 1

    # Meaningful action (sending a chat message) DOES reset inactivity timer
    client.post(
        f"/api/teams/{team['id']}/messages",
        json={"content": "Important team update"},
        headers=owner_h,
    )
    db_session.refresh(team_row)
    assert (datetime.now(timezone.utc) - team_row.leader_last_active_at.replace(tzinfo=timezone.utc)).total_seconds() < 60

    # Add work submission & third member so we can verify data preservation + all-member notifications
    client.post("/api/teams/join", json={"invite_code": team["invite_code"]}, headers=mate_h)
    client.post(
        f"/api/teams/{team['id']}/submissions",
        data={"title": "Critical Report", "description": "Must survive transfer"},
        headers=mate_h,
    )

    # Leader selects Ben as backup leader with 7-day timeout
    succ = client.patch(
        f"/api/teams/{team['id']}/succession",
        json={"backup_leader_id": backup["id"], "inactivity_days": 7},
        headers=owner_h,
    )
    assert succ.status_code == 200
    assert succ.json()["backup_leader_id"] == backup["id"]
    assert succ.json()["inactivity_days"] == 7
    assert client.get("/api/teams/backup-recommendations", headers=owner_h).json() == []

    # Fast-forward leader inactivity past 7 days
    team_row = db_session.get(Team, team["id"])
    team_row.leader_last_active_at = datetime.now(timezone.utc) - timedelta(days=8)
    db_session.commit()

    # Accessing team triggers automatic succession atomically
    detail = client.get(f"/api/teams/{team['id']}", headers=backup_h).json()
    assert detail["owner_id"] == backup["id"]
    assert detail["my_role"] == "owner"
    assert detail["backup_leader_id"] is None

    # Strictly one active owner exists
    owners = [m for m in detail["members"] if m["role"] == "owner"]
    assert len(owners) == 1 and owners[0]["user_id"] == backup["id"]

    # Re-evaluating immediately does NOT cause duplicate transfer
    assert evaluate_team_succession(db_session, team["id"]) is False

    # Existing work, messages, and members are 100% preserved
    assert len(client.get(f"/api/teams/{team['id']}/submissions", headers=backup_h).json()) == 1
    assert len(client.get(f"/api/teams/{team['id']}/messages", headers=backup_h).json()) == 1
    assert detail["member_count"] == 3

    # Permanent transfer history recorded
    history = client.get(f"/api/teams/{team['id']}/leadership-history", headers=mate_h).json()
    assert len(history) == 1
    assert history[0]["transfer_type"] == "automatic"
    assert history[0]["from_user"]["id"] == owner["id"]
    assert history[0]["to_user"]["id"] == backup["id"]

    # All 3 team members received notifications
    for hdrs in (owner_h, backup_h, mate_h):
        notifs = client.get("/api/notifications", headers=hdrs).json()
        assert any(n["type"] == "leadership_auto_transfer" for n in notifs["items"])


def test_no_backup_requires_authorized_recovery(client, db_session):
    owner, owner_h = register_and_get_headers(
        client, full_name="Idle Owner", username="idleowner", email="idle@tf.dev"
    )
    mgr, mgr_h = register_and_get_headers(
        client, full_name="Max Manager", username="maxmgr", email="max@tf.dev"
    )
    member, mem_h = register_and_get_headers(
        client, full_name="Zoe Member", username="zoemem", email="zoe@tf.dev"
    )

    team = client.post(
        "/api/teams",
        json={"name": "Recovery Team", "description": "No backup case"},
        headers=owner_h,
    ).json()
    client.post("/api/teams/join", json={"invite_code": team["invite_code"]}, headers=mgr_h)
    client.post("/api/teams/join", json={"invite_code": team["invite_code"]}, headers=mem_h)
    client.patch(
        f"/api/teams/{team['id']}/members/{mgr['id']}",
        json={"role": "manager"},
        headers=owner_h,
    )

    # Make owner inactive past 15 days WITHOUT setting a backup leader
    team_row = db_session.get(Team, team["id"])
    team_row.leader_last_active_at = datetime.now(timezone.utc) - timedelta(days=20)
    db_session.commit()

    # Must NOT auto-transfer; flags needs_leadership_recovery and notifies members
    detail = client.get(f"/api/teams/{team['id']}", headers=mgr_h).json()
    assert detail["owner_id"] == owner["id"]
    assert detail["needs_leadership_recovery"] is True
    assert detail["can_recover_leadership"] is True

    # Regular member cannot execute recovery while a manager exists
    mem_detail = client.get(f"/api/teams/{team['id']}", headers=mem_h).json()
    assert mem_detail["can_recover_leadership"] is False
    assert (
        client.post(
            f"/api/teams/{team['id']}/recover-leadership",
            json={"new_owner_id": member["id"]},
            headers=mem_h,
        ).status_code
        == 403
    )

    # Manager executes authorized recovery -> leadership transfers & history logs 'recovery'
    rec_res = client.post(
        f"/api/teams/{team['id']}/recover-leadership",
        json={"new_owner_id": mgr["id"]},
        headers=mgr_h,
    )
    assert rec_res.status_code == 200
    assert rec_res.json()["owner_id"] == mgr["id"]
    assert rec_res.json()["needs_leadership_recovery"] is False

    history = client.get(f"/api/teams/{team['id']}/leadership-history", headers=mgr_h).json()
    assert len(history) == 1
    assert history[0]["transfer_type"] == "recovery"


def test_team_feature_settings_owner_vs_manager_permissions(client):
    owner, owner_h = register_and_get_headers(
        client, full_name="Settings Owner", username="setowner", email="setowner@tf.dev"
    )
    mgr, mgr_h = register_and_get_headers(
        client, full_name="Settings Manager", username="setmgr", email="setmgr@tf.dev"
    )
    mem, mem_h = register_and_get_headers(
        client, full_name="Settings Member", username="setmem", email="setmem@tf.dev"
    )

    team = client.post(
        "/api/teams",
        json={"name": "Settings Team", "description": "Testing toggles"},
        headers=owner_h,
    ).json()
    assert team["contributions_public"] is False
    assert team["allow_member_blogs"] is True
    assert team["allow_member_self_tasks"] is True

    client.post("/api/teams/join", json={"invite_code": team["invite_code"]}, headers=mgr_h)
    client.post("/api/teams/join", json={"invite_code": team["invite_code"]}, headers=mem_h)
    client.patch(
        f"/api/teams/{team['id']}/members/{mgr['id']}",
        json={"role": "manager"},
        headers=owner_h,
    )

    # Regular member cannot update any setting
    assert (
        client.patch(
            f"/api/teams/{team['id']}", json={"allow_member_blogs": False}, headers=mem_h
        ).status_code
        == 403
    )

    # Manager CAN toggle allow_member_blogs
    mgr_blog_res = client.patch(
        f"/api/teams/{team['id']}", json={"allow_member_blogs": False}, headers=mgr_h
    )
    assert mgr_blog_res.status_code == 200
    assert mgr_blog_res.json()["allow_member_blogs"] is False

    # Manager CANNOT toggle owner-only settings (contributions_public, allow_member_self_tasks, name)
    for forbidden_body in (
        {"contributions_public": True},
        {"allow_member_self_tasks": False},
        {"name": "Hijacked Name"},
    ):
        assert (
            client.patch(
                f"/api/teams/{team['id']}", json=forbidden_body, headers=mgr_h
            ).status_code
            == 403
        )

    # Owner CAN update all settings
    owner_res = client.patch(
        f"/api/teams/{team['id']}",
        json={
            "contributions_public": True,
            "allow_member_self_tasks": False,
            "allow_member_blogs": True,
        },
        headers=owner_h,
    )
    assert owner_res.status_code == 200
    body = owner_res.json()
    assert body["contributions_public"] is True
    assert body["allow_member_self_tasks"] is False
    assert body["allow_member_blogs"] is True


def test_member_and_manager_can_leave_team_but_owner_cannot(client):
    owner, owner_h = register_and_get_headers(
        client, full_name="Leave Owner", username="lowner", email="lowner@tf.dev"
    )
    mgr, mgr_h = register_and_get_headers(
        client, full_name="Leave Manager", username="lmgr", email="lmgr@tf.dev"
    )
    mem, mem_h = register_and_get_headers(
        client, full_name="Leave Member", username="lmem", email="lmem@tf.dev"
    )

    team = client.post(
        "/api/teams", json={"name": "Leave Test Team", "description": "Leave flow"}, headers=owner_h
    ).json()
    tid = team["id"]
    client.post("/api/teams/join", json={"invite_code": team["invite_code"]}, headers=mgr_h)
    client.post("/api/teams/join", json={"invite_code": team["invite_code"]}, headers=mem_h)
    client.patch(f"/api/teams/{tid}/members/{mgr['id']}", json={"role": "manager"}, headers=owner_h)

    # Owner cannot leave directly
    assert client.post(f"/api/teams/{tid}/leave", headers=owner_h).status_code == 400

    # Regular member leaves cleanly
    assert client.post(f"/api/teams/{tid}/leave", headers=mem_h).status_code == 204
    assert client.get(f"/api/teams/{tid}", headers=mem_h).status_code == 403

    # Manager leaves cleanly
    assert client.post(f"/api/teams/{tid}/leave", headers=mgr_h).status_code == 204
    assert client.get(f"/api/teams/{tid}", headers=mgr_h).status_code == 403

    # Owner still has team with 1 member and can delete it
    detail = client.get(f"/api/teams/{tid}", headers=owner_h).json()
    assert detail["member_count"] == 1
    assert client.delete(f"/api/teams/{tid}", headers=owner_h).status_code == 204


def test_delete_user_cleans_cloudinary_transfers_leadership_and_preserves_tasks(client, db_session):
    owner, owner_h = register_and_get_headers(
        client, full_name="Del Owner", username="delowner", email="delowner@tf.dev"
    )
    mgr, mgr_h = register_and_get_headers(
        client, full_name="Del Manager", username="delmgr", email="delmgr@tf.dev"
    )
    mem, mem_h = register_and_get_headers(
        client, full_name="Del Member", username="delmem", email="delmem@tf.dev"
    )

    # Owner creates a shared team + a solo team
    shared = client.post(
        "/api/teams", json={"name": "Shared Crew", "description": "Must transfer"}, headers=owner_h
    ).json()
    solo = client.post(
        "/api/teams", json={"name": "Solo Space", "description": "Deleted with user"}, headers=owner_h
    ).json()

    client.post("/api/teams/join", json={"invite_code": shared["invite_code"]}, headers=mgr_h)
    client.post("/api/teams/join", json={"invite_code": shared["invite_code"]}, headers=mem_h)
    client.patch(
        f"/api/teams/{shared['id']}/members/{mgr['id']}",
        json={"role": "manager"},
        headers=owner_h,
    )

    # Owner creates & completes a task in Shared Crew before deleting account
    task = client.post(
        f"/api/teams/{shared['id']}/tasks",
        json={
            "task_type": "self",
            "title": "Critical Architecture Doc",
            "description": "Detailed design notes by original owner",
        },
        headers=owner_h,
    ).json()
    client.patch(
        f"/api/teams/{shared['id']}/tasks/{task['id']}",
        json={"status": "completed"},
        headers=owner_h,
    )

    # Simulate Cloudinary pfp & background public_ids on owner
    owner_row = db_session.get(User, owner["id"])
    owner_row.avatar_url = "https://res.cloudinary.com/demo/image/upload/v1/teamflow/avatars/pfp1.png"
    owner_row.avatar_public_id = "teamflow/avatars/pfp1"
    owner_row.appearance_settings = {
        "bg_type": "image",
        "bg_color": "#f6f7f9",
        "bg_image_url": "https://res.cloudinary.com/demo/image/upload/v1/teamflow/backgrounds/bg1.png",
        "bg_image_public_id": "teamflow/backgrounds/bg1",
        "card_opacity": 1.0,
        "card_border_color": "",
    }
    db_session.commit()

    deleted_pids = []
    with patch("app.repo.team_repo.delete_image_asset", side_effect=lambda pid: deleted_pids.append(pid) or True):
        res = client.delete("/api/users/me", headers=owner_h)
    assert res.status_code == 204

    # 1. Cloudinary avatar & background were both deleted
    assert "teamflow/avatars/pfp1" in deleted_pids
    assert "teamflow/backgrounds/bg1" in deleted_pids

    # 2. Deleted user token is no longer valid
    assert client.get("/api/auth/me", headers=owner_h).status_code == 401

    # 3. Shared team transferred leadership to manager & solo team was removed
    assert db_session.get(Team, solo["id"]) is None
    detail = client.get(f"/api/teams/{shared['id']}", headers=mgr_h).json()
    assert detail["owner_id"] == mgr["id"]
    assert detail["my_role"] == "owner"
    assert detail["member_count"] == 2

    # 4. Task details done by the deleted user stayed preserved in the team section
    tasks = client.get(f"/api/teams/{shared['id']}/tasks", headers=mgr_h).json()
    assert len(tasks) == 1
    assert tasks[0]["title"] == "Critical Architecture Doc"
    assert tasks[0]["description"] == "Detailed design notes by original owner"
    assert tasks[0]["status"] == "completed"
    assert tasks[0]["assignee"] is None

    # 5. New group leader can delete the team cleanly
    assert client.delete(f"/api/teams/{shared['id']}", headers=mgr_h).status_code == 204


