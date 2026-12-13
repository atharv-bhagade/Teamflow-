from datetime import datetime, timedelta, timezone

from sqlalchemy import select

from app.models import ContributionActionType, ContributionRecord
from tests.conftest import register_and_get_headers


def _setup_team_with_roles(client):
    owner, owner_h = register_and_get_headers(
        client, full_name="Owen Owner", username="towner", email="towner@tf.dev"
    )
    mgr, mgr_h = register_and_get_headers(
        client, full_name="Maya Manager", username="tmgr", email="tmgr@tf.dev"
    )
    mem1, mem1_h = register_and_get_headers(
        client, full_name="Liam Member", username="tmem1", email="tmem1@tf.dev"
    )
    mem2, mem2_h = register_and_get_headers(
        client, full_name="Nora Member", username="tmem2", email="tmem2@tf.dev"
    )
    team = client.post(
        "/api/teams",
        json={"name": "Task Force", "description": "Task testing team"},
        headers=owner_h,
    ).json()
    for hdrs in (mgr_h, mem1_h, mem2_h):
        client.post("/api/teams/join", json={"invite_code": team["invite_code"]}, headers=hdrs)
    client.patch(
        f"/api/teams/{team['id']}/members/{mgr['id']}",
        json={"role": "manager"},
        headers=owner_h,
    )
    return team, (owner, owner_h), (mgr, mgr_h), (mem1, mem1_h), (mem2, mem2_h)


def test_self_assigned_free_tasks_and_atomic_claiming(client, db_session):
    team, (owner, owner_h), (mgr, mgr_h), (mem1, mem1_h), (mem2, mem2_h) = _setup_team_with_roles(
        client
    )
    tid = team["id"]

    # 1. Member creates a Self-Created task (allowed by default)
    self_res = client.post(
        f"/api/teams/{tid}/tasks",
        json={"task_type": "self", "title": "Refactor CSS", "description": "Clean card styles"},
        headers=mem1_h,
    )
    assert self_res.status_code == 201
    self_task = self_res.json()
    assert self_task["task_type"] == "self"
    assert self_task["assignee"]["id"] == mem1["id"]

    # Member CAN edit own uncompleted self-task, CANNOT change assignee
    assert (
        client.patch(
            f"/api/teams/{tid}/tasks/{self_task['id']}",
            json={"title": "Refactor CSS v2"},
            headers=mem1_h,
        ).status_code
        == 200
    )
    assert (
        client.patch(
            f"/api/teams/{tid}/tasks/{self_task['id']}",
            json={"assignee_id": mem2["id"]},
            headers=mem1_h,
        ).status_code
        == 403
    )

    # Member CANNOT mark task completed directly (must submit for review); Owner/Manager marks completed
    assert (
        client.patch(
            f"/api/teams/{tid}/tasks/{self_task['id']}",
            json={"status": "completed"},
            headers=mem1_h,
        ).status_code
        == 403
    )
    assert (
        client.patch(
            f"/api/teams/{tid}/tasks/{self_task['id']}",
            json={"status": "review"},
            headers=mem1_h,
        ).status_code
        == 200
    )
    comp = client.patch(
        f"/api/teams/{tid}/tasks/{self_task['id']}",
        json={"status": "completed"},
        headers=owner_h,
    )
    assert comp.status_code == 200
    assert comp.json()["assignee"]["id"] == mem1["id"]
    assert comp.json()["completed_by"]["id"] == owner["id"]
    assert (
        client.delete(f"/api/teams/{tid}/tasks/{self_task['id']}", headers=mem1_h).status_code
        == 403
    )

    # Member CAN delete another uncompleted self-task
    self2 = client.post(
        f"/api/teams/{tid}/tasks",
        json={"task_type": "self", "title": "Scratch note", "description": "Temp"},
        headers=mem1_h,
    ).json()
    assert client.delete(f"/api/teams/{tid}/tasks/{self2['id']}", headers=mem1_h).status_code == 204

    # Owner disables allow_member_self_tasks -> Member blocked with 403
    client.patch(f"/api/teams/{tid}", json={"allow_member_self_tasks": False}, headers=owner_h)
    assert (
        client.post(
            f"/api/teams/{tid}/tasks",
            json={"task_type": "self", "title": "Blocked self", "description": "Nope"},
            headers=mem1_h,
        ).status_code
        == 403
    )

    # 2. Regular member CANNOT create assigned or free tasks
    for ttype in ("assigned", "free"):
        assert (
            client.post(
                f"/api/teams/{tid}/tasks",
                json={"task_type": ttype, "title": "Forbidden", "assignee_id": mem1["id"]},
                headers=mem1_h,
            ).status_code
            == 403
        )

    # 3. Manager creates an Assigned task for mem1; Manager marks it completed -> attribution distinguishes performer & approver
    deadline = (datetime.now(timezone.utc) + timedelta(hours=30)).isoformat()
    assigned_res = client.post(
        f"/api/teams/{tid}/tasks",
        json={
            "task_type": "assigned",
            "title": "Build API Endpoint",
            "description": "Implement /v1/items",
            "assignee_id": mem1["id"],
            "deadline": deadline,
        },
        headers=mgr_h,
    )
    assert assigned_res.status_code == 201
    assigned_task = assigned_res.json()
    assert assigned_task["assignee"]["id"] == mem1["id"]

    # Member CANNOT delete or edit title of assigned task
    assert (
        client.delete(f"/api/teams/{tid}/tasks/{assigned_task['id']}", headers=mem1_h).status_code
        == 403
    )
    assert (
        client.patch(
            f"/api/teams/{tid}/tasks/{assigned_task['id']}",
            json={"title": "Renamed"},
            headers=mem1_h,
        ).status_code
        == 403
    )

    # Manager marks assigned task completed directly -> performer is mem1, completed_by is mgr
    mgr_complete = client.patch(
        f"/api/teams/{tid}/tasks/{assigned_task['id']}",
        json={"status": "completed"},
        headers=mgr_h,
    )
    assert mgr_complete.status_code == 200
    assert mgr_complete.json()["assignee"]["id"] == mem1["id"]
    assert mgr_complete.json()["completed_by"]["id"] == mgr["id"]

    contrib = db_session.scalar(
        select(ContributionRecord).where(
            ContributionRecord.reference_type == "task",
            ContributionRecord.reference_id == assigned_task["id"],
            ContributionRecord.action_type == ContributionActionType.TASK_COMPLETED,
        )
    )
    assert contrib is not None
    assert contrib.user_id == mem1["id"]
    assert contrib.approved_by_id == mgr["id"]

    # 4. Manager creates Free task -> mem1 claims atomically -> mem2 gets 409 Conflict -> mem1 cannot delete -> Manager CAN delete
    free_task = client.post(
        f"/api/teams/{tid}/tasks",
        json={"task_type": "free", "title": "Write Unit Tests", "description": "Open task"},
        headers=mgr_h,
    ).json()
    assert free_task["assignee"] is None

    claim1 = client.post(f"/api/teams/{tid}/tasks/{free_task['id']}/claim", headers=mem1_h)
    assert claim1.status_code == 200
    assert claim1.json()["assignee"]["id"] == mem1["id"]

    claim2 = client.post(f"/api/teams/{tid}/tasks/{free_task['id']}/claim", headers=mem2_h)
    assert claim2.status_code == 409

    # Claiming member cannot delete a free task
    assert (
        client.delete(f"/api/teams/{tid}/tasks/{free_task['id']}", headers=mem1_h).status_code
        == 403
    )
    # Manager CAN delete it
    assert (
        client.delete(f"/api/teams/{tid}/tasks/{free_task['id']}", headers=mgr_h).status_code == 204
    )


def test_task_transfer_pause_approve_reject_and_contribution_preservation(client, db_session):
    team, (owner, owner_h), (mgr, mgr_h), (mem1, mem1_h), (mem2, mem2_h) = _setup_team_with_roles(
        client
    )
    tid = team["id"]

    task = client.post(
        f"/api/teams/{tid}/tasks",
        json={
            "task_type": "assigned",
            "title": "Database Indexing",
            "description": "Add composite indexes",
            "assignee_id": mem1["id"],
        },
        headers=owner_h,
    ).json()

    # Cannot request transfer while still to_do
    assert (
        client.post(
            f"/api/teams/{tid}/tasks/{task['id']}/transfer-requests",
            json={"to_user_id": mem2["id"], "reason": "Too early"},
            headers=mem1_h,
        ).status_code
        == 400
    )

    # Start task -> in_progress
    assert (
        client.patch(
            f"/api/teams/{tid}/tasks/{task['id']}",
            json={"status": "in_progress"},
            headers=mem1_h,
        ).status_code
        == 200
    )

    # Request transfer -> task immediately pauses
    tr_res = client.post(
        f"/api/teams/{tid}/tasks/{task['id']}/transfer-requests",
        json={
            "to_user_id": mem2["id"],
            "reason": "Going on leave",
            "progress_summary": "Benchmarked slow queries",
        },
        headers=mem1_h,
    )
    assert tr_res.status_code == 201
    tr = tr_res.json()
    assert tr["status"] == "pending"

    paused_task = client.get(f"/api/teams/{tid}/tasks", headers=mem1_h).json()[0]
    assert paused_task["status"] == "paused"

    # Status changes are blocked while paused (409)
    assert (
        client.patch(
            f"/api/teams/{tid}/tasks/{task['id']}",
            json={"status": "completed"},
            headers=mem1_h,
        ).status_code
        == 409
    )

    # Regular member cannot approve/reject
    assert (
        client.post(
            f"/api/teams/{tid}/task-transfers/{tr['id']}/reject", headers=mem2_h
        ).status_code
        == 403
    )

    # Manager rejects first request -> task resumes for mem1
    rej = client.post(f"/api/teams/{tid}/task-transfers/{tr['id']}/reject", headers=mgr_h)
    assert rej.status_code == 200
    assert rej.json()["status"] == "rejected"
    resumed = client.get(f"/api/teams/{tid}/tasks", headers=mem1_h).json()[0]
    assert resumed["status"] == "in_progress"
    assert resumed["assignee"]["id"] == mem1["id"]

    # Second transfer request -> Owner approves -> mem1 partial progress preserved, mem2 takes over
    tr2 = client.post(
        f"/api/teams/{tid}/tasks/{task['id']}/transfer-requests",
        json={
            "to_user_id": mem2["id"],
            "reason": "Reassigning for final rollout",
            "progress_summary": "Wrote migration script",
        },
        headers=mem1_h,
    ).json()
    app_res = client.post(f"/api/teams/{tid}/task-transfers/{tr2['id']}/approve", headers=owner_h)
    assert app_res.status_code == 200
    assert app_res.json()["status"] == "approved"

    # Duplicate approve returns 409
    assert (
        client.post(
            f"/api/teams/{tid}/task-transfers/{tr2['id']}/approve", headers=owner_h
        ).status_code
        == 409
    )

    # mem2 submits for review -> Manager approves completion -> mem1 keeps partial credit, mem2 gets completion credit ONLY
    assert (
        client.patch(
            f"/api/teams/{tid}/tasks/{task['id']}",
            json={"status": "completed"},
            headers=mem2_h,
        ).status_code
        == 403
    )
    assert (
        client.patch(
            f"/api/teams/{tid}/tasks/{task['id']}",
            json={"status": "review"},
            headers=mem2_h,
        ).status_code
        == 200
    )
    comp = client.patch(
        f"/api/teams/{tid}/tasks/{task['id']}",
        json={"status": "completed"},
        headers=mgr_h,
    )
    assert comp.status_code == 200

    records = db_session.scalars(
        select(ContributionRecord).where(
            ContributionRecord.team_id == tid,
            ContributionRecord.reference_type == "task",
            ContributionRecord.reference_id == task["id"],
        )
    ).all()
    assert len(records) == 2
    by_user = {r.user_id: r for r in records}
    assert by_user[mem1["id"]].action_type == ContributionActionType.TASK_PARTIAL_PROGRESS
    assert by_user[mem1["id"]].approved_by_id == owner["id"]
    assert by_user[mem2["id"]].action_type == ContributionActionType.TASK_COMPLETED
    assert by_user[mem2["id"]].approved_by_id == mgr["id"]


def test_contributions_privacy_work_submissions_and_team_isolation(client):
    team, (owner, owner_h), (mgr, mgr_h), (mem1, mem1_h), (mem2, mem2_h) = _setup_team_with_roles(
        client
    )
    tid = team["id"]

    # Create a second team to verify per-team isolation
    team2 = client.post(
        "/api/teams", json={"name": "Other Project", "description": "Isolated"}, headers=owner_h
    ).json()
    client.post("/api/teams/join", json={"invite_code": team2["invite_code"]}, headers=mem1_h)

    # mem1 submits work in Team 1 & owner marks it completed; mem2 completes a self-task in Team 1
    sub = client.post(
        f"/api/teams/{tid}/submissions",
        data={"title": "Design Spec", "description": "Full wireframe pack"},
        headers=mem1_h,
    ).json()
    client.patch(
        f"/api/teams/{tid}/submissions/{sub['id']}",
        json={"status": "completed"},
        headers=owner_h,
    )
    t2 = client.post(
        f"/api/teams/{tid}/tasks",
        json={"task_type": "self", "title": "Docs cleanup", "description": "Fix links"},
        headers=mem2_h,
    ).json()
    client.patch(f"/api/teams/{tid}/tasks/{t2['id']}", json={"status": "review"}, headers=mem2_h)
    client.patch(f"/api/teams/{tid}/tasks/{t2['id']}", json={"status": "completed"}, headers=owner_h)
    # Delete t2 as Owner -> historical contribution must remain preserved
    assert client.delete(f"/api/teams/{tid}/tasks/{t2['id']}", headers=owner_h).status_code == 204

    # Default contributions_public = False:
    # Owner sees everyone
    owner_view = client.get(f"/api/teams/{tid}/contributions", headers=owner_h).json()
    assert owner_view["viewing_all"] is True
    assert len(owner_view["records"]) == 3  # work_submitted, work_completed, task_completed

    # Member 1 sees ONLY own records and gets 403 requesting mem2
    mem1_view = client.get(f"/api/teams/{tid}/contributions", headers=mem1_h).json()
    assert mem1_view["viewing_all"] is False
    assert all(r["user"]["id"] == mem1["id"] for r in mem1_view["records"])
    assert len(mem1_view["records"]) == 2
    assert (
        client.get(f"/api/teams/{tid}/contributions?user_id={mem2['id']}", headers=mem1_h).status_code
        == 403
    )

    # Manager also respects private default
    mgr_view = client.get(f"/api/teams/{tid}/contributions", headers=mgr_h).json()
    assert mgr_view["viewing_all"] is False
    assert mgr_view["records"] == []

    # Owner toggles contributions_public = True -> Members and Managers see all teammates
    assert (
        client.patch(f"/api/teams/{tid}", json={"contributions_public": True}, headers=owner_h).status_code
        == 200
    )
    mem1_public = client.get(f"/api/teams/{tid}/contributions", headers=mem1_h).json()
    assert mem1_public["viewing_all"] is True
    assert len(mem1_public["records"]) == 3

    # Team 2 remains completely isolated (0 records)
    team2_view = client.get(f"/api/teams/{team2['id']}/contributions", headers=owner_h).json()
    assert team2_view["records"] == []

