from tests.conftest import register_and_get_headers


def test_profile_update_avatar_and_friends_flow(client):
    u1, h1 = register_and_get_headers(
        client, full_name="Maya Lin", username="mayalin", email="maya@tf.dev"
    )
    u2, h2 = register_and_get_headers(
        client, full_name="Noah Patel", username="noahp", email="noah@tf.dev"
    )

    # Profile update
    upd = client.patch(
        "/api/users/me",
        json={"bio": "Full-stack builder", "job_title": "Lead Engineer"},
        headers=h1,
    )
    assert upd.status_code == 200
    assert upd.json()["bio"] == "Full-stack builder"
    assert upd.json()["job_title"] == "Lead Engineer"

    # Cannot steal another user's username
    dup = client.patch(
        "/api/users/me",
        json={"username": "noahp"},
        headers=h1,
    )
    assert dup.status_code == 409

    # Upload avatar
    av = client.post(
        "/api/users/me/avatar",
        files={"file": ("avatar.png", b"\x89PNG\r\n\x1a\nfakeimage", "image/png")},
        headers=h1,
    )
    assert av.status_code == 200
    assert av.json()["avatar_url"].startswith("/uploads/avatars/")

    # Search users
    found = client.get("/api/users/search?q=noah", headers=h1).json()
    assert len(found) == 1
    assert found[0]["id"] == u2["id"]
    assert found[0]["relationship"] == "none"

    # Send friend request
    req = client.post(
        "/api/friends/requests",
        json={"receiver_id": u2["id"]},
        headers=h1,
    )
    assert req.status_code == 201
    req_id = req.json()["id"]

    # Reverse duplicate request blocked
    rev = client.post(
        "/api/friends/requests",
        json={"receiver_id": u1["id"]},
        headers=h2,
    )
    assert rev.status_code == 409

    # Noah sees incoming request and accepts
    reqs = client.get("/api/friends/requests", headers=h2).json()
    assert len(reqs["incoming"]) == 1
    acc = client.post(f"/api/friends/requests/{req_id}/accept", headers=h2)
    assert acc.status_code == 200
    assert acc.json()["status"] == "accepted"

    # Both users see each other in friends list
    f1 = client.get("/api/friends", headers=h1).json()
    f2 = client.get("/api/friends", headers=h2).json()
    assert len(f1) == 1 and f1[0]["user"]["id"] == u2["id"]
    assert len(f2) == 1 and f2[0]["user"]["id"] == u1["id"]

    # Remove friend
    rem = client.delete(f"/api/friends/{u2['id']}", headers=h1)
    assert rem.status_code == 204
    assert client.get("/api/friends", headers=h1).json() == []
    assert client.get("/api/friends", headers=h2).json() == []


def test_real_analytics_calculated_from_database(client):
    _, h = register_and_get_headers(
        client, full_name="Priya Rao", username="priya", email="priya@tf.dev"
    )

    # Fresh user has strictly zero metrics
    empty = client.get("/api/analytics/me?range=weekly", headers=h).json()
    assert empty["total_teams_joined"] == 0
    assert empty["total_submissions"] == 0
    assert empty["completion_rate"] == 0.0
    assert len(empty["activity_series"]) == 7

    # Create team, submit 2 works (1 completed, 1 pending), send 1 message
    team = client.post(
        "/api/teams",
        json={"name": "Analytics Squad", "description": "Metrics"},
        headers=h,
    ).json()

    s1 = client.post(
        f"/api/teams/{team['id']}/submissions",
        data={"title": "Task A", "description": "Done A"},
        headers=h,
    ).json()
    client.post(
        f"/api/teams/{team['id']}/submissions",
        data={"title": "Task B", "description": "Done B"},
        headers=h,
    )
    client.patch(
        f"/api/teams/{team['id']}/submissions/{s1['id']}",
        json={"status": "completed"},
        headers=h,
    )
    client.post(
        f"/api/teams/{team['id']}/messages",
        json={"content": "Daily standup update"},
        headers=h,
    )

    weekly = client.get("/api/analytics/me?range=weekly", headers=h).json()
    assert weekly["total_teams_joined"] == 1
    assert weekly["owned_teams"] == 1
    assert weekly["total_submissions"] == 2
    assert weekly["completed_submissions"] == 1
    assert weekly["pending_submissions"] == 1
    assert weekly["completion_rate"] == 50.0
    assert weekly["total_messages_sent"] == 1
    assert weekly["activity_series"][-1]["submissions"] == 2
    assert weekly["activity_series"][-1]["messages"] == 1

    monthly = client.get("/api/analytics/me?range=monthly", headers=h).json()
    assert len(monthly["activity_series"]) == 4
    assert sum(p["submissions"] for p in monthly["activity_series"]) == 2


def test_profile_visibility_enforced_on_backend(client):
    owner, owner_h = register_and_get_headers(
        client, full_name="Sam Owner", username="samowner", email="sam@tf.dev"
    )
    friend, friend_h = register_and_get_headers(
        client, full_name="Fay Friend", username="fayfriend", email="fay@tf.dev"
    )
    teammate, team_h = register_and_get_headers(
        client, full_name="Tim Teammate", username="timteam", email="tim@tf.dev"
    )
    stranger, stranger_h = register_and_get_headers(
        client, full_name="Stu Stranger", username="stustranger", email="stu@tf.dev"
    )

    # Populate Sam's profile, team, and work submission
    client.patch(
        "/api/users/me",
        json={"bio": "Secret bio text", "job_title": "Staff Eng"},
        headers=owner_h,
    )
    team = client.post(
        "/api/teams",
        json={"name": "Shared Crew", "description": "Collab"},
        headers=owner_h,
    ).json()
    client.post("/api/teams/join", json={"invite_code": team["invite_code"]}, headers=team_h)
    client.post(
        f"/api/teams/{team['id']}/submissions",
        data={"title": "Deliverable", "description": "Done"},
        headers=owner_h,
    )

    # Make Fay an accepted friend of Sam
    req = client.post(
        "/api/friends/requests", json={"receiver_id": friend["id"]}, headers=owner_h
    ).json()
    client.post(f"/api/friends/requests/{req['id']}/accept", headers=friend_h)

    # Configure distinct visibility across all 4 modes
    vis_res = client.patch(
        "/api/users/me/visibility",
        json={
            "basic_info": "everyone",
            "bio": "friends",
            "teams_joined": "team_members",
            "total_submissions": "friends",
            "completed_work": "team_members",
            "pending_review": "only_me",
            "submission_breakdown": "only_me",
            "productivity_trends": "friends",
            "work_by_team": "team_members",
        },
        headers=owner_h,
    )
    assert vis_res.status_code == 200

    # 1. Stranger: only basic_info allowed; private fields MUST be None
    s_view = client.get(f"/api/users/{owner['id']}/profile", headers=stranger_h).json()
    assert s_view["full_name"] == "Sam Owner"
    assert s_view["bio"] is None
    assert s_view["total_teams_joined"] is None
    assert s_view["total_submissions"] is None
    assert s_view["completed_submissions"] is None
    assert s_view["pending_submissions"] is None
    assert s_view["submission_breakdown"] is None
    assert s_view["activity_series"] is None
    assert s_view["submissions_by_team"] is None
    assert s_view["relationship"] == "none"

    # 2. Friend (not in team): sees everyone + friends sections, NOT team_members or only_me
    f_view = client.get(f"/api/users/{owner['id']}/profile", headers=friend_h).json()
    assert f_view["relationship"] == "friend"
    assert f_view["bio"] == "Secret bio text"
    assert f_view["total_submissions"] == 1
    assert f_view["activity_series"] is not None
    assert f_view["total_teams_joined"] is None
    assert f_view["completed_submissions"] is None
    assert f_view["submissions_by_team"] is None
    assert f_view["pending_submissions"] is None
    assert f_view["submission_breakdown"] is None

    # 3. Teammate (not friend): sees everyone + team_members + shared_team_id, NOT friends or only_me
    t_view = client.get(f"/api/users/{owner['id']}/profile", headers=team_h).json()
    assert t_view["shares_team"] is True
    assert t_view["shared_team_id"] == team["id"]
    assert t_view["total_teams_joined"] == 1
    assert t_view["completed_submissions"] == 0
    assert len(t_view["submissions_by_team"]) == 1
    assert t_view["bio"] is None
    assert t_view["total_submissions"] is None
    assert t_view["pending_submissions"] is None

    # 4. Owner viewing self sees EVERYTHING including only_me
    o_view = client.get(f"/api/users/{owner['id']}/profile", headers=owner_h).json()
    assert o_view["relationship"] == "self"
    assert o_view["bio"] == "Secret bio text"
    assert o_view["pending_submissions"] == 1
    assert o_view["submission_breakdown"]["total"] == 1


def test_per_user_appearance_settings_isolated(client):
    _, h_a = register_and_get_headers(
        client, full_name="User A", username="theme_a", email="ta@tf.dev"
    )
    _, h_b = register_and_get_headers(
        client, full_name="User B", username="theme_b", email="tb@tf.dev"
    )

    # Both users start with the identical default appearance
    me_a = client.get("/api/auth/me", headers=h_a).json()
    me_b = client.get("/api/auth/me", headers=h_b).json()
    assert me_a["appearance_settings"]["bg_type"] == "default"
    assert me_b["appearance_settings"]["bg_type"] == "default"

    # User A sets custom background color, card opacity, and border color
    col_res = client.patch(
        "/api/users/me/appearance",
        json={
            "bg_type": "color",
            "bg_color": "#1e293b",
            "card_opacity": 0.75,
            "card_border_color": "#f97316",
        },
        headers=h_a,
    )
    assert col_res.status_code == 200
    a_app = col_res.json()["appearance_settings"]
    assert a_app["bg_type"] == "color"
    assert a_app["bg_color"] == "#1e293b"
    assert a_app["card_opacity"] == 0.75
    assert a_app["card_border_color"] == "#f97316"

    # User A uploads a custom background image
    img_res = client.post(
        "/api/users/me/appearance/background",
        files={"file": ("bg.png", b"\x89PNG\r\n\x1a\nfakebg", "image/png")},
        headers=h_a,
    )
    assert img_res.status_code == 200
    assert img_res.json()["appearance_settings"]["bg_type"] == "image"
    assert img_res.json()["appearance_settings"]["bg_image_url"].startswith(
        "/uploads/backgrounds/"
    )

    # User B's background and card settings remain completely untouched
    me_b_after = client.get("/api/auth/me", headers=h_b).json()
    b_app = me_b_after["appearance_settings"]
    assert b_app["bg_type"] == "default"
    assert b_app["bg_image_url"] is None
    assert b_app["card_opacity"] == 1.0
    assert b_app["card_border_color"] == ""


