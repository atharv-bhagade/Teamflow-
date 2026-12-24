from datetime import datetime, timedelta, timezone

from app.models import Team
from app.repo.team_repo import evaluate_team_succession
from app.repo.workspace_repo import evaluate_due_task_deadlines
from tests.conftest import register_and_get_headers


def test_team_blog_crud_permissions_and_notifications(client):
    owner, owner_h = register_and_get_headers(
        client, full_name="Blog Owner", username="bowner", email="bowner@tf.dev"
    )
    mgr, mgr_h = register_and_get_headers(
        client, full_name="Blog Manager", username="bmgr", email="bmgr@tf.dev"
    )
    mem1, mem1_h = register_and_get_headers(
        client, full_name="Blog Member 1", username="bmem1", email="bmem1@tf.dev"
    )
    mem2, mem2_h = register_and_get_headers(
        client, full_name="Blog Member 2", username="bmem2", email="bmem2@tf.dev"
    )

    team = client.post(
        "/api/teams", json={"name": "Editorial Team", "description": "Blog tests"}, headers=owner_h
    ).json()
    tid = team["id"]
    assert team["allow_member_blogs"] is True
    for h in (mgr_h, mem1_h, mem2_h):
        client.post("/api/teams/join", json={"invite_code": team["invite_code"]}, headers=h)
    client.patch(f"/api/teams/{tid}/members/{mgr['id']}", json={"role": "manager"}, headers=owner_h)

    # mem2 disables new_blog_post notifications
    pref_res = client.patch(
        "/api/users/me/notifications/settings",
        json={
            "task_assigned": True,
            "deadline_approaching": True,
            "task_overdue": True,
            "task_transfer": True,
            "task_completed": True,
            "new_blog_post": False,
            "team_activity": True,
        },
        headers=mem2_h,
    )
    assert pref_res.status_code == 200
    assert pref_res.json()["notification_settings"]["new_blog_post"] is False

    # mem1 publishes a post (allowed by default)
    post_res = client.post(
        f"/api/teams/{tid}/blog",
        json={"title": "Sprint 1 Kickoff", "content": "Here are our milestones for Sprint 1."},
        headers=mem1_h,
    )
    assert post_res.status_code == 201
    post = post_res.json()

    # Owner received new_blog_post notification; mem2 did NOT (preference respected)
    owner_notifs = client.get("/api/notifications", headers=owner_h).json()["items"]
    mem2_notifs = client.get("/api/notifications", headers=mem2_h).json()["items"]
    assert any(n["type"] == "new_blog_post" for n in owner_notifs)
    assert not any(n["type"] == "new_blog_post" for n in mem2_notifs)

    # mem2 cannot edit or delete mem1's post
    assert (
        client.patch(
            f"/api/teams/{tid}/blog/{post['id']}", json={"title": "Hacked"}, headers=mem2_h
        ).status_code
        == 403
    )
    assert client.delete(f"/api/teams/{tid}/blog/{post['id']}", headers=mem2_h).status_code == 403

    # Manager disables allow_member_blogs -> mem1 cannot create new posts, but CAN still edit own post
    assert (
        client.patch(f"/api/teams/{tid}", json={"allow_member_blogs": False}, headers=mgr_h).status_code
        == 200
    )
    assert (
        client.post(
            f"/api/teams/{tid}/blog",
            json={"title": "Blocked Post", "content": "Nope"},
            headers=mem1_h,
        ).status_code
        == 403
    )
    assert (
        client.patch(
            f"/api/teams/{tid}/blog/{post['id']}",
            json={"title": "Sprint 1 Kickoff (Updated)"},
            headers=mem1_h,
        ).status_code
        == 200
    )

    # Manager CAN still create posts and moderate (edit & delete) mem1's post
    mgr_post = client.post(
        f"/api/teams/{tid}/blog",
        json={"title": "Manager Update", "content": "Leadership announcement"},
        headers=mgr_h,
    )
    assert mgr_post.status_code == 201
    assert (
        client.patch(
            f"/api/teams/{tid}/blog/{post['id']}",
            json={"content": "Moderated content"},
            headers=mgr_h,
        ).status_code
        == 200
    )
    assert client.delete(f"/api/teams/{tid}/blog/{post['id']}", headers=mgr_h).status_code == 204

    # Contribution record from mem1's published post stays preserved even after deletion
    contribs = client.get(f"/api/teams/{tid}/contributions", headers=mem1_h).json()
    assert any(r["action_type"] == "blog_published" for r in contribs["records"])


def test_five_tier_deadline_notifications_dedup_and_reschedule(client, db_session):
    owner, owner_h = register_and_get_headers(
        client, full_name="Dead Owner", username="downer", email="downer@tf.dev"
    )
    mem, mem_h = register_and_get_headers(
        client, full_name="Dead Member", username="dmem", email="dmem@tf.dev"
    )
    team = client.post(
        "/api/teams", json={"name": "Deadline Squad", "description": "Alerts"}, headers=owner_h
    ).json()
    tid = team["id"]
    client.post("/api/teams/join", json={"invite_code": team["invite_code"]}, headers=mem_h)

    base = datetime.now(timezone.utc)
    deadline = base + timedelta(hours=72)
    task = client.post(
        f"/api/teams/{tid}/tasks",
        json={
            "task_type": "assigned",
            "title": "Ship Release",
            "description": "Production deploy",
            "assignee_id": mem["id"],
            "deadline": deadline.isoformat(),
        },
        headers=owner_h,
    ).json()

    # Step through all 5 pre-deadline thresholds + overdue without duplicates
    schedule_points = [
        (deadline - timedelta(hours=47), "deadline_approaching"),
        (deadline - timedelta(hours=23), "deadline_approaching"),
        (deadline - timedelta(hours=4, minutes=30), "deadline_approaching"),
        (deadline - timedelta(minutes=50), "deadline_approaching"),
        (deadline - timedelta(minutes=8), "deadline_urgent_10m"),
        (deadline + timedelta(minutes=5), "task_overdue"),
    ]
    for ts, expected_type in schedule_points:
        assert evaluate_due_task_deadlines(db_session, team_id=tid, now=ts) == 1
        # Running again at same timestamp produces 0 duplicates
        assert evaluate_due_task_deadlines(db_session, team_id=tid, now=ts) == 0
        latest = client.get("/api/notifications", headers=mem_h).json()["items"][0]
        assert latest["type"] == expected_type

    # Reschedule deadline to 72h from now -> notified_thresholds resets so 48h fires again cleanly
    new_deadline = datetime.now(timezone.utc) + timedelta(hours=72)
    upd = client.patch(
        f"/api/teams/{tid}/tasks/{task['id']}",
        json={"deadline": new_deadline.isoformat()},
        headers=owner_h,
    )
    assert upd.status_code == 200
    assert upd.json()["notified_thresholds"] == []
    assert (
        evaluate_due_task_deadlines(
            db_session, team_id=tid, now=new_deadline - timedelta(hours=47)
        )
        == 1
    )


def test_deadline_evaluation_edge_cases_and_preferences(client, db_session):
    """Ensure far-future, completed, unassigned, jump-to-tightest, and preference rules stay exact."""
    owner, owner_h = register_and_get_headers(
        client, full_name="Edge Owner", username="eowner", email="eowner@tf.dev"
    )
    mem, mem_h = register_and_get_headers(
        client, full_name="Edge Member", username="emem", email="emem@tf.dev"
    )
    team = client.post(
        "/api/teams", json={"name": "Edge Squad", "description": "Deadline edge cases"}, headers=owner_h
    ).json()
    tid = team["id"]
    client.post("/api/teams/join", json={"invite_code": team["invite_code"]}, headers=mem_h)

    base = datetime.now(timezone.utc)
    far_deadline = base + timedelta(days=10)
    near_deadline = base + timedelta(hours=72)

    # 1. Far-future task (>48h away) should NOT dispatch any notifications
    far_task = client.post(
        f"/api/teams/{tid}/tasks",
        json={
            "task_type": "assigned",
            "title": "Far Future Task",
            "description": "Due in 10 days",
            "assignee_id": mem["id"],
            "deadline": far_deadline.isoformat(),
        },
        headers=owner_h,
    ).json()

    # 2. Unassigned free task due in 5 minutes should NOT dispatch
    client.post(
        f"/api/teams/{tid}/tasks",
        json={
            "task_type": "free",
            "title": "Unclaimed Urgent Free Task",
            "description": "Nobody claimed yet",
            "deadline": (base + timedelta(minutes=5)).isoformat(),
        },
        headers=owner_h,
    )

    # 3. Completed task due in 5 minutes should NOT dispatch
    done_task = client.post(
        f"/api/teams/{tid}/tasks",
        json={
            "task_type": "assigned",
            "title": "Already Completed Task",
            "description": "Done early",
            "assignee_id": mem["id"],
            "deadline": (base + timedelta(hours=3)).isoformat(),
        },
        headers=owner_h,
    ).json()
    client.patch(
        f"/api/teams/{tid}/tasks/{done_task['id']}", json={"status": "completed"}, headers=owner_h
    )

    # 4. Task jumping straight from 72h to 5m left dispatches ONLY tightest (10m urgent) once
    jump_task = client.post(
        f"/api/teams/{tid}/tasks",
        json={
            "task_type": "assigned",
            "title": "Jump Threshold Task",
            "description": "Skip intermediate tiers",
            "assignee_id": mem["id"],
            "deadline": near_deadline.isoformat(),
        },
        headers=owner_h,
    ).json()

    # Before 48h window: 0 dispatched
    assert evaluate_due_task_deadlines(db_session, team_id=tid, now=base + timedelta(hours=1)) == 0

    # Jump straight to 5 minutes before near_deadline: dispatches 1 urgent 10m alert and marks all tiers
    assert (
        evaluate_due_task_deadlines(
            db_session, team_id=tid, now=near_deadline - timedelta(minutes=5)
        )
        == 1
    )
    notifs = client.get("/api/notifications", headers=mem_h).json()["items"]
    urgent = [
        n
        for n in notifs
        if n["related_id"] == jump_task["id"]
        and n["type"] in {"deadline_approaching", "deadline_urgent_10m", "task_overdue"}
    ]
    assert len(urgent) == 1
    assert urgent[0]["type"] == "deadline_urgent_10m"

    # Re-evaluating 2 minutes later produces 0 duplicates
    assert (
        evaluate_due_task_deadlines(
            db_session, team_id=tid, now=near_deadline - timedelta(minutes=3)
        )
        == 0
    )

    # Member disables task_overdue -> overdue notification is suppressed, but threshold is recorded
    client.patch(
        "/api/users/me/notifications/settings",
        json={
            "task_assigned": True,
            "deadline_approaching": True,
            "task_overdue": False,
            "task_transfer": True,
            "task_completed": True,
            "new_blog_post": True,
            "team_activity": True,
        },
        headers=mem_h,
    )
    assert (
        evaluate_due_task_deadlines(
            db_session, team_id=tid, now=near_deadline + timedelta(minutes=10)
        )
        == 0
    )
    notifs_after = client.get("/api/notifications", headers=mem_h).json()["items"]
    assert not any(
        n["related_id"] == jump_task["id"] and n["type"] == "task_overdue" for n in notifs_after
    )

    # Far-future task finally enters 48h window 8.5 days later -> dispatches cleanly
    assert (
        evaluate_due_task_deadlines(
            db_session, team_id=tid, now=far_deadline - timedelta(hours=36)
        )
        == 1
    )
    notifs_far = client.get("/api/notifications", headers=mem_h).json()["items"]
    assert any(
        n["related_id"] == far_task["id"] and n["type"] == "deadline_approaching"
        for n in notifs_far
    )


def test_succession_notifications_strictly_respect_user_preferences(client, db_session):
    owner, owner_h = register_and_get_headers(
        client, full_name="Pref Owner", username="powner", email="powner@tf.dev"
    )
    backup, backup_h = register_and_get_headers(
        client, full_name="Pref Backup", username="pbackup", email="pbackup@tf.dev"
    )
    team = client.post(
        "/api/teams", json={"name": "Quiet Succession", "description": "Prefs"}, headers=owner_h
    ).json()
    tid = team["id"]
    client.post("/api/teams/join", json={"invite_code": team["invite_code"]}, headers=backup_h)
    client.patch(
        f"/api/teams/{tid}/succession",
        json={"backup_leader_id": backup["id"], "inactivity_days": 7},
        headers=owner_h,
    )

    # Backup leader disables team_activity notifications
    client.patch(
        "/api/users/me/notifications/settings",
        json={
            "task_assigned": True,
            "deadline_approaching": True,
            "task_overdue": True,
            "task_transfer": True,
            "task_completed": True,
            "new_blog_post": True,
            "team_activity": False,
        },
        headers=backup_h,
    )

    # Trigger automatic leadership succession
    team_row = db_session.get(Team, tid)
    team_row.leader_last_active_at = datetime.now(timezone.utc) - timedelta(days=10)
    db_session.commit()
    assert evaluate_team_succession(db_session, tid) is True

    # Owner (team_activity=True) receives succession alert; Backup (team_activity=False) does NOT
    owner_notifs = client.get("/api/notifications", headers=owner_h).json()["items"]
    backup_notifs = client.get("/api/notifications", headers=backup_h).json()["items"]
    assert any(n["type"] == "leadership_auto_transfer" for n in owner_notifs)
    assert not any(n["type"] == "leadership_auto_transfer" for n in backup_notifs)

    # Selective read marks only the chosen notification ID read
    first_id = owner_notifs[0]["id"]
    assert (
        client.post(
            "/api/notifications/read", json={"notification_ids": [first_id]}, headers=owner_h
        ).status_code
        == 204
    )
    refreshed = client.get("/api/notifications", headers=owner_h).json()["items"]
    assert next(n for n in refreshed if n["id"] == first_id)["is_read"] is True
