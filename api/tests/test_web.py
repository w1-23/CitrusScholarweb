"""Unit and API tests for the web product.

Run with: cd api && PYTHONPATH=. ../.venv/bin/python -m pytest -q
"""

from __future__ import annotations

import base64
import time
from dataclasses import replace
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.db import Database, now
from app.main import create_app
from app.routers.internal import chunk_title, clean_chunk
from app.services.retention import purge_expired


@pytest.fixture()
def settings(tmp_path: Path) -> Settings:
    base = Settings.load()
    return replace(
        base,
        runtime_dir=tmp_path,
        db_path=tmp_path / "web.sqlite3",
        frontend_dir=tmp_path / "dist",
        jwt_secret="test-secret",
        internal_token="test-internal-token",
        registration_mode="open",
        invite_code="",
        daily_question_limit=10,
        academic_enabled=False,
        upstream_key="",
        ragflow_key="",
        ragflow_datasets=(),
    )


@pytest.fixture()
def client(settings: Settings) -> TestClient:
    app = create_app(settings)
    with TestClient(app) as test_client:
        yield test_client


def make_invite(client: TestClient, *, max_uses: int = 100, note: str = "test") -> str:
    state = client.app.state.services
    return state.invites.create("test", note=note, max_uses=max_uses).code


def register(client: TestClient, email: str, password: str = "Passw0rd!test", *, max_uses: int = 100) -> dict:
    code = make_invite(client, max_uses=max_uses)
    response = client.post(
        "/api/auth/register", json={"email": email, "password": password, "invite": code}
    )
    assert response.status_code == 200, response.text
    return response.json()


def auth(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


# --------------------------------------------------------------------- auth
def test_register_login_and_profile(client: TestClient) -> None:
    out = register(client, "a@example.com")
    assert out["user"]["email"] == "a@example.com"
    assert out["quota"]["limit"] == 10
    assert out["quota"]["remaining"] == 10

    me = client.get("/api/auth/me", headers=auth(out["token"]))
    assert me.status_code == 200
    assert me.json()["user"]["email"] == "a@example.com"

    login = client.post("/api/auth/login", json={"email": "a@example.com", "password": "Passw0rd!test"})
    assert login.status_code == 200

    bad = client.post("/api/auth/login", json={"email": "a@example.com", "password": "wrong-password"})
    assert bad.status_code == 401


def test_duplicate_email_rejected(client: TestClient) -> None:
    register(client, "dup@example.com")
    second = client.post(
        "/api/auth/register",
        json={"email": "dup@example.com", "password": "Passw0rd!test", "invite": make_invite(client)},
    )
    assert second.status_code == 409


def test_password_change_revokes_old_token(client: TestClient) -> None:
    out = register(client, "revoke@example.com")
    changed = client.post(
        "/api/auth/password",
        headers=auth(out["token"]),
        json={"current": "Passw0rd!test", "new": "NewPassw0rd!"},
    )
    assert changed.status_code == 200
    old = client.get("/api/auth/me", headers=auth(out["token"]))
    assert old.status_code == 401
    fresh = changed.json()["token"]
    assert client.get("/api/auth/me", headers=auth(fresh)).status_code == 200


# -------------------------------------------------------------------- quota
def test_daily_quota_counts_questions(client: TestClient, settings: Settings) -> None:
    out = register(client, "quota@example.com")
    app = client.app
    state = app.state.services
    user = state.users.by_email("quota@example.com")
    assert user is not None
    conv = state.conversations.create(user, title="t")
    for index in range(10):
        state.conversations.add_message(conv, role="user", content=f"q{index}")

    summary = state.quota.summary(user)
    assert summary == {"limit": 10, "used": 10, "remaining": 0, "resets": "每日 00:00"}

    blocked = client.post("/api/chat/ask", headers=auth(out["token"]), json={"text": "还能问吗"})
    assert blocked.status_code == 429
    assert blocked.json()["error"]["code"] == "quota_exceeded"


def test_quota_resets_next_day(client: TestClient) -> None:
    out = register(client, "reset@example.com")
    state = client.app.state.services
    user = state.users.by_email("reset@example.com")
    assert user is not None
    conversation = state.conversations.create(user, title="old")
    message = state.conversations.add_message(conversation, role="user", content="yesterday")
    with state.db.connect() as connection:
        connection.execute(
            "UPDATE messages SET created_at = ? WHERE id = ?", (int(time.time()) - 40 * 3600, message.id)
        )
    assert state.quota.summary(user)["used"] == 0
    me = client.get("/api/auth/me", headers=auth(out["token"]))
    assert me.json()["quota"]["remaining"] == 10


# --------------------------------------------------------------- ownership
def test_conversations_are_per_user(client: TestClient) -> None:
    alice = register(client, "alice@example.com")
    bob = register(client, "bob@example.com")
    state = client.app.state.services
    user = state.users.by_email("alice@example.com")
    assert user is not None
    conversation = state.conversations.create(user, title="alice only")

    denied = client.get(f"/api/chat/conversations/{conversation.id}", headers=auth(bob["token"]))
    assert denied.status_code == 404

    allowed = client.get(f"/api/chat/conversations/{conversation.id}", headers=auth(alice["token"]))
    assert allowed.status_code == 200

    listed = client.get("/api/chat/conversations", headers=auth(bob["token"]))
    assert listed.json()["conversations"] == []


# ---------------------------------------------------------------- internal
def test_internal_endpoints_require_token(client: TestClient) -> None:
    anonymous = client.post("/internal/knowledge/search", json={"query": "x"})
    assert anonymous.status_code == 401
    wrong = client.post(
        "/internal/knowledge/search", json={"query": "x"}, headers={"X-Web-Internal-Token": "nope"}
    )
    assert wrong.status_code == 401


def test_model_proxy_accepts_bearer_internal_token(client: TestClient) -> None:
    # Without a configured provider the proxy must answer 503, never call out.
    response = client.post(
        "/internal/model/v1/chat/completions",
        json={"model": "fast", "messages": [{"role": "user", "content": "hi"}]},
        headers={"Authorization": "Bearer test-internal-token"},
    )
    assert response.status_code == 503
    assert response.json()["error"]["code"] == "model_unconfigured"


# ------------------------------------------------------------------ upload
PNG = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
)


def test_image_validation_and_one_shot_use(client: TestClient) -> None:
    out = register(client, "image@example.com")
    good = client.post("/api/media", headers=auth(out["token"]), files={"file": ("a.png", PNG, "image/png")})
    assert good.status_code == 200
    image_id = good.json()["image_id"]

    # Restricted to the owner.
    other = register(client, "other@example.com")
    state = client.app.state.services
    user = state.users.by_email("other@example.com")
    assert user is not None
    with pytest.raises(Exception):
        state.uploads.take(user.id, image_id)

    bad = client.post(
        "/api/media", headers=auth(out["token"]), files={"file": ("a.txt", b"hello", "text/plain")}
    )
    assert bad.status_code == 415

    owner = state.users.by_email("image@example.com")
    assert owner is not None
    data, mime = state.uploads.take(owner.id, image_id)
    assert data == PNG and mime == "image/png"
    with pytest.raises(Exception):
        state.uploads.take(owner.id, image_id)


# --------------------------------------------------------------- retention
def test_retention_purges_rows_files_and_pi_sessions(client: TestClient, settings: Settings) -> None:
    out = register(client, "retain@example.com")
    state = client.app.state.services
    user = state.users.by_email("retain@example.com")
    assert user is not None
    conversation = state.conversations.create(user, title="old")
    state.conversations.add_message(conversation, role="user", content="hi")

    session_dir = settings.runtime_dir / "sessions" / conversation.id
    session_dir.mkdir(parents=True, exist_ok=True)
    (session_dir / "session.jsonl").write_text("{}", encoding="utf-8")

    with state.db.connect() as connection:
        connection.execute("UPDATE conversations SET purge_after = ? WHERE id = ?", (now() - 10, conversation.id))

    result = purge_expired(state.db, settings, state.uploads)
    assert result["conversations"] == 1
    assert not session_dir.exists()
    assert state.db.fetch_one("SELECT 1 FROM conversations WHERE id = ?", (conversation.id,)) is None
    assert state.db.fetch_one("SELECT 1 FROM messages WHERE conversation_id = ?", (conversation.id,)) is None
    assert client.get("/api/chat/conversations", headers=auth(out["token"])).json()["conversations"] == []


def test_text_cleaning_and_titles() -> None:
    raw = "---\npaper_id: paper_1\ndoi: 10.1/x\n---# A Real Title\nBody"
    assert clean_chunk(raw) == "# A Real Title\nBody"
    assert chunk_title("2020_PLoS_Pathogens_T.md", "### The immunity of Meiwa kumquat against Xcc") == (
        "The immunity of Meiwa kumquat against Xcc"
    )
    assert chunk_title("Real Paper Title", "### heading") == "Real Paper Title"


def test_delete_conversation_removes_files(client: TestClient, settings: Settings) -> None:
    out = register(client, "delete@example.com")
    state = client.app.state.services
    user = state.users.by_email("delete@example.com")
    assert user is not None
    conversation = state.conversations.create(user, title="bye")
    session_dir = settings.runtime_dir / "sessions" / conversation.id
    session_dir.mkdir(parents=True)
    response = client.delete(f"/api/chat/conversations/{conversation.id}", headers=auth(out["token"]))
    assert response.status_code == 200
    assert not session_dir.exists()


def test_public_config_hides_provider_details(client: TestClient) -> None:
    config = client.get("/api/site/config").json()
    assert "model" not in config
    assert config["daily_question_limit"] == 10
    assert config["retention_days"] == 7
