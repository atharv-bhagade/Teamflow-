def test_register_login_and_me(client):
    reg = client.post(
        "/api/auth/register",
        json={
            "full_name": "Alex Morgan",
            "username": "alexmorgan",
            "email": "alex@teamflow.dev",
            "password": "Password123!",
        },
    )
    assert reg.status_code == 201
    body = reg.json()
    assert body["token_type"] == "bearer"
    assert body["user"]["username"] == "alexmorgan"
    assert body["user"]["email"] == "alex@teamflow.dev"
    assert "password_hash" not in body["user"]

    # Duplicate email fails with 409
    dup_email = client.post(
        "/api/auth/register",
        json={
            "full_name": "Alex Two",
            "username": "alextwo",
            "email": "alex@teamflow.dev",
            "password": "Password123!",
        },
    )
    assert dup_email.status_code == 409

    # Login by username works
    login_res = client.post(
        "/api/auth/login",
        json={"identifier": "alexmorgan", "password": "Password123!"},
    )
    assert login_res.status_code == 200
    token = login_res.json()["access_token"]

    # Wrong password rejected
    bad_login = client.post(
        "/api/auth/login",
        json={"identifier": "alex@teamflow.dev", "password": "wrongpassword"},
    )
    assert bad_login.status_code == 401

    # Protected /me endpoint requires valid JWT
    unauth = client.get("/api/auth/me")
    assert unauth.status_code == 401

    me_res = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me_res.status_code == 200
    assert me_res.json()["full_name"] == "Alex Morgan"
