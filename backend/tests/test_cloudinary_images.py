from unittest.mock import patch

from app.models import Team, User, WorkSubmission, get_settings
from tests.conftest import register_and_get_headers

FAKE_PNG = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDRfakeimagebytes"


def _mock_cloudinary_settings():
    return get_settings().model_copy(
        update={
            "cloudinary_cloud_name": "demo_cloud",
            "cloudinary_api_key": "demo_key",
            "cloudinary_api_secret": "demo_secret",
        }
    )


def test_cloudinary_avatar_background_team_and_submission_upload_replace_delete(client, db_session):
    owner, owner_h = register_and_get_headers(
        client, full_name="Cloud Owner", username="cloudowner", email="cloudowner@tf.dev"
    )
    member, member_h = register_and_get_headers(
        client, full_name="Cloud Member", username="cloudmem", email="cloudmem@tf.dev"
    )
    team = client.post(
        "/api/teams",
        json={"name": "Cloud Team", "description": "Testing Cloudinary images"},
        headers=owner_h,
    ).json()
    tid = team["id"]
    client.post("/api/teams/join", json={"invite_code": team["invite_code"]}, headers=member_h)

    counter = {"n": 0}
    destroyed_ids: list[str] = []
    uploaded_folders: list[str] = []

    def fake_upload(_stream, *, folder, resource_type, **_kwargs):
        assert resource_type == "image"
        counter["n"] += 1
        pid = f"{folder}/asset_{counter['n']}"
        uploaded_folders.append(folder)
        return {
            "secure_url": f"https://res.cloudinary.com/demo_cloud/image/upload/v1/{pid}.png",
            "public_id": pid,
        }

    def fake_destroy(public_id, *, resource_type, **_kwargs):
        assert resource_type == "image"
        destroyed_ids.append(public_id)
        return {"result": "ok"}

    with (
        patch("app.repo.auth_repo.get_settings", side_effect=_mock_cloudinary_settings),
        patch("app.repo.auth_repo.cloudinary.config"),
        patch("app.repo.auth_repo.cloudinary.uploader.upload", side_effect=fake_upload),
        patch("app.repo.auth_repo.cloudinary.uploader.destroy", side_effect=fake_destroy),
    ):
        # 1. Upload Avatar -> saves Cloudinary URL + public_id in DB
        av1 = client.post(
            "/api/users/me/avatar",
            files={"file": ("av1.png", FAKE_PNG, "image/png")},
            headers=owner_h,
        )
        assert av1.status_code == 200
        assert av1.json()["avatar_url"].startswith("https://res.cloudinary.com/demo_cloud/")
        u_row = db_session.get(User, owner["id"])
        db_session.refresh(u_row)
        first_av_pid = u_row.avatar_public_id
        assert first_av_pid == "teamflow/avatars/asset_1"
        assert destroyed_ids == []

        # 2. Replace Avatar -> uploads new, updates DB, deletes old Cloudinary asset
        av2 = client.post(
            "/api/users/me/avatar",
            files={"file": ("av2.png", FAKE_PNG, "image/png")},
            headers=owner_h,
        )
        assert av2.status_code == 200
        db_session.refresh(u_row)
        second_av_pid = u_row.avatar_public_id
        assert second_av_pid == "teamflow/avatars/asset_2"
        assert destroyed_ids == [first_av_pid]

        # 3. Delete Avatar -> removes Cloudinary asset & clears DB columns
        av_del = client.delete("/api/users/me/avatar", headers=owner_h)
        assert av_del.status_code == 200
        assert av_del.json()["avatar_url"] is None
        db_session.refresh(u_row)
        assert u_row.avatar_url is None and u_row.avatar_public_id is None
        assert destroyed_ids[-1] == second_av_pid

        # 4. Upload, Replace & Delete Background Image (public_id stored in appearance_settings JSON)
        bg1 = client.post(
            "/api/users/me/appearance/background",
            files={"file": ("bg1.webp", FAKE_PNG, "image/webp")},
            headers=owner_h,
        )
        assert bg1.status_code == 200
        assert bg1.json()["appearance_settings"]["bg_image_url"].startswith(
            "https://res.cloudinary.com/demo_cloud/"
        )
        db_session.refresh(u_row)
        bg1_pid = u_row.appearance_settings["bg_image_public_id"]
        assert bg1_pid == "teamflow/backgrounds/asset_3"

        bg2 = client.post(
            "/api/users/me/appearance/background",
            files={"file": ("bg2.png", FAKE_PNG, "image/png")},
            headers=owner_h,
        )
        assert bg2.status_code == 200
        assert bg1_pid in destroyed_ids
        db_session.refresh(u_row)
        bg2_pid = u_row.appearance_settings["bg_image_public_id"]

        bg_del = client.delete("/api/users/me/appearance/background", headers=owner_h)
        assert bg_del.status_code == 200
        assert bg_del.json()["appearance_settings"]["bg_type"] == "default"
        assert bg_del.json()["appearance_settings"]["bg_image_url"] is None
        assert bg2_pid in destroyed_ids

        # 5. Team Image Upload, Role Enforcement, Replacement & Deletion
        assert (
            client.post(
                f"/api/teams/{tid}/image",
                files={"file": ("logo.png", FAKE_PNG, "image/png")},
                headers=member_h,
            ).status_code
            == 403
        )
        t_img1 = client.post(
            f"/api/teams/{tid}/image",
            files={"file": ("logo1.png", FAKE_PNG, "image/png")},
            headers=owner_h,
        )
        assert t_img1.status_code == 200
        assert t_img1.json()["image_url"].startswith("https://res.cloudinary.com/demo_cloud/")
        t_row = db_session.get(Team, tid)
        db_session.refresh(t_row)
        t_pid1 = t_row.image_public_id
        assert t_pid1 == "teamflow/teams/asset_5"

        t_img2 = client.post(
            f"/api/teams/{tid}/image",
            files={"file": ("logo2.png", FAKE_PNG, "image/png")},
            headers=owner_h,
        )
        assert t_img2.status_code == 200
        assert t_pid1 in destroyed_ids
        db_session.refresh(t_row)
        t_pid2 = t_row.image_public_id

        # 6. Work Submission Image Attachment -> Cloudinary; Non-image (.txt) -> Local Storage
        img_sub = client.post(
            f"/api/teams/{tid}/submissions",
            data={"title": "UI Mockup", "description": "Screenshot attached"},
            files={"attachment": ("mockup.png", FAKE_PNG, "image/png")},
            headers=member_h,
        )
        assert img_sub.status_code == 201
        assert img_sub.json()["attachment_url"].startswith("https://res.cloudinary.com/demo_cloud/")
        sub_row = db_session.get(WorkSubmission, img_sub.json()["id"])
        sub_pid = sub_row.attachment_public_id
        assert sub_pid == "teamflow/attachments/asset_7"

        txt_sub = client.post(
            f"/api/teams/{tid}/submissions",
            data={"title": "Spec Notes", "description": "Plain text"},
            files={"attachment": ("notes.txt", b"hello notes", "text/plain")},
            headers=member_h,
        )
        assert txt_sub.status_code == 201
        assert txt_sub.json()["attachment_url"].startswith("/uploads/attachments/")
        assert db_session.get(WorkSubmission, txt_sub.json()["id"]).attachment_public_id is None

        # 7. Deleting Team cleans up team image & submission image assets on Cloudinary
        assert client.delete(f"/api/teams/{tid}", headers=owner_h).status_code == 204
        assert t_pid2 in destroyed_ids
        assert sub_pid in destroyed_ids


def test_cloudinary_validation_and_graceful_failure(client, db_session):
    user, headers = register_and_get_headers(
        client, full_name="Val User", username="valuser", email="valuser@tf.dev"
    )

    with (
        patch("app.repo.auth_repo.get_settings", side_effect=_mock_cloudinary_settings),
        patch("app.repo.auth_repo.cloudinary.config"),
    ):
        # Unsupported file extension rejected (400)
        assert (
            client.post(
                "/api/users/me/avatar",
                files={"file": ("doc.pdf", b"%PDF-1.4", "application/pdf")},
                headers=headers,
            ).status_code
            == 400
        )

        # Disguised non-image MIME type rejected (400)
        assert (
            client.post(
                "/api/users/me/avatar",
                files={"file": ("fake.png", b"not an image", "text/plain")},
                headers=headers,
            ).status_code
            == 400
        )

        # Empty file rejected (400)
        assert (
            client.post(
                "/api/users/me/avatar",
                files={"file": ("empty.png", b"", "image/png")},
                headers=headers,
            ).status_code
            == 400
        )

        # Oversized avatar (> 5 MB) rejected (413)
        assert (
            client.post(
                "/api/users/me/avatar",
                files={"file": ("huge.png", b"\x89PNG" + b"0" * (5 * 1024 * 1024 + 10), "image/png")},
                headers=headers,
            ).status_code
            == 413
        )

        # Graceful 502 handling when Cloudinary raises an error (DB remains untouched)
        with patch(
            "app.repo.auth_repo.cloudinary.uploader.upload",
            side_effect=RuntimeError("Network timeout"),
        ):
            fail_res = client.post(
                "/api/users/me/avatar",
                files={"file": ("ok.png", FAKE_PNG, "image/png")},
                headers=headers,
            )
            assert fail_res.status_code == 502
            assert "Cloudinary" in fail_res.json()["detail"]
            u_row = db_session.get(User, user["id"])
            assert u_row.avatar_url is None and u_row.avatar_public_id is None


def test_work_submission_multiple_attachments_never_auto_replace(client, db_session):
    from sqlalchemy import select
    from app.models import WorkSubmissionAttachment

    owner, owner_h = register_and_get_headers(
        client, full_name="Multi Owner", username="multiowner", email="multiowner@tf.dev"
    )
    mem1, mem1_h = register_and_get_headers(
        client, full_name="Multi Mem1", username="multimem1", email="multimem1@tf.dev"
    )
    mem2, mem2_h = register_and_get_headers(
        client, full_name="Multi Mem2", username="multimem2", email="multimem2@tf.dev"
    )
    team = client.post(
        "/api/teams",
        json={"name": "Attachments Team", "description": "Multi attachments"},
        headers=owner_h,
    ).json()
    tid = team["id"]
    client.post("/api/teams/join", json={"invite_code": team["invite_code"]}, headers=mem1_h)
    client.post("/api/teams/join", json={"invite_code": team["invite_code"]}, headers=mem2_h)

    counter = {"n": 0}
    destroyed_ids: list[str] = []

    def fake_upload(_stream, *, folder, **_kwargs):
        counter["n"] += 1
        pid = f"{folder}/multi_{counter['n']}"
        return {
            "secure_url": f"https://res.cloudinary.com/demo_cloud/image/upload/v1/{pid}.png",
            "public_id": pid,
        }

    def fake_destroy(public_id, **_kwargs):
        destroyed_ids.append(public_id)
        return {"result": "ok"}

    with (
        patch("app.repo.auth_repo.get_settings", side_effect=_mock_cloudinary_settings),
        patch("app.repo.auth_repo.cloudinary.config"),
        patch("app.repo.auth_repo.cloudinary.uploader.upload", side_effect=fake_upload),
        patch("app.repo.auth_repo.cloudinary.uploader.destroy", side_effect=fake_destroy),
    ):
        # 1. Create submission with TWO independent image attachments -> zero deletions
        sub1 = client.post(
            f"/api/teams/{tid}/submissions",
            data={"title": "Design Pack", "description": "Two screens"},
            files=[
                ("attachments", ("screen1.png", FAKE_PNG, "image/png")),
                ("attachments", ("screen2.png", FAKE_PNG, "image/png")),
            ],
            headers=mem1_h,
        )
        assert sub1.status_code == 201, sub1.text
        sid1 = sub1.json()["id"]
        assert len(sub1.json()["attachments"]) == 2
        assert destroyed_ids == []

        # 2. Append a THIRD image attachment -> all 3 preserved, NEVER replaces/deletes older ones
        add_res = client.post(
            f"/api/teams/{tid}/submissions/{sid1}/attachments",
            files=[("attachments", ("screen3.png", FAKE_PNG, "image/png"))],
            headers=mem1_h,
        )
        assert add_res.status_code == 201, add_res.text
        assert len(add_res.json()["attachments"]) == 3
        assert destroyed_ids == []

        # 3. Create a SECOND submission -> never deletes anything from submission 1
        sub2 = client.post(
            f"/api/teams/{tid}/submissions",
            data={"title": "Follow-up Pack", "description": "Another screen"},
            files=[("attachments", ("screen4.png", FAKE_PNG, "image/png"))],
            headers=mem1_h,
        )
        assert sub2.status_code == 201
        assert destroyed_ids == []

        rows = db_session.scalars(
            select(WorkSubmissionAttachment)
            .where(WorkSubmissionAttachment.submission_id == sid1)
            .order_by(WorkSubmissionAttachment.id.asc())
        ).all()
        assert len(rows) == 3
        pids = [r.public_id for r in rows]
        assert len(set(pids)) == 3

        # 4. Another regular member (mem2) CANNOT append or delete mem1's attachments (403)
        assert (
            client.post(
                f"/api/teams/{tid}/submissions/{sid1}/attachments",
                files=[("attachments", ("hijack.png", FAKE_PNG, "image/png"))],
                headers=mem2_h,
            ).status_code
            == 403
        )
        assert (
            client.delete(
                f"/api/teams/{tid}/submissions/{sid1}/attachments/{rows[0].id}",
                headers=mem2_h,
            ).status_code
            == 403
        )
        assert destroyed_ids == []

        # 5. Author explicitly deletes 1 attachment -> ONLY that 1 Cloudinary asset is destroyed
        del_att = client.delete(
            f"/api/teams/{tid}/submissions/{sid1}/attachments/{rows[0].id}",
            headers=mem1_h,
        )
        assert del_att.status_code == 200
        assert len(del_att.json()["attachments"]) == 2
        assert destroyed_ids == [pids[0]]

        # 6. Permanent submission deletion destroys ONLY the remaining 2 attachments of sub1
        assert client.delete(f"/api/teams/{tid}/submissions/{sid1}", headers=mem1_h).status_code == 204
        assert set(destroyed_ids) == set(pids)
        # Submission 2's attachment remains untouched!
        sub2_rows = db_session.scalars(
            select(WorkSubmissionAttachment).where(
                WorkSubmissionAttachment.submission_id == sub2.json()["id"]
            )
        ).all()
        assert len(sub2_rows) == 1
        assert sub2_rows[0].public_id not in destroyed_ids

