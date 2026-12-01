"""Accounts: registration, login, profile and password changes.

A web account is completely independent from the Desktop account table; the
only shared thing between the two products is the read-only knowledge index.
"""

from __future__ import annotations

import re
import sqlite3
import time
from dataclasses import dataclass

from ..config import Settings
from ..db import Database, now
from ..errors import ApiError, forbidden, unauthorized
from ..security import hash_password, new_id, verify_password

_EMAIL = re.compile(r"^[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}$")
_DAILY_RESET = 24 * 3600


@dataclass(frozen=True, slots=True)
class User:
    id: str
    email: str
    display_name: str
    role: str
    status: str
    token_version: int
    created_at: int
    quota_date: str
    quota_tokens: int

    def public(self) -> dict:
        return {
            "id": self.id,
            "email": self.email,
            "display_name": self.display_name,
            "role": self.role,
            "created_at": self.created_at,
        }

    @property
    def is_admin(self) -> bool:
        return self.role == "admin"


class UserService:
    def __init__(self, database: Database, settings: Settings):
        self.db = database
        self.settings = settings

    # ------------------------------------------------------------- helpers
    @staticmethod
    def normalize_email(email: str) -> str:
        value = (email or "").strip().lower()
        if not _EMAIL.match(value) or len(value) > 190:
            raise ApiError("invalid_email", "请输入有效的邮箱地址", 400)
        return value

    def _row_to_user(self, row: sqlite3.Row | None) -> User | None:
        if row is None:
            return None
        return User(
            id=row["id"],
            email=row["email"],
            display_name=row["display_name"],
            role=row["role"],
            status=row["status"],
            token_version=row["token_version"],
            created_at=row["created_at"],
            quota_date=row["quota_date"],
            quota_tokens=row["quota_tokens"],
        )

    def by_id(self, user_id: str) -> User | None:
        return self._row_to_user(self.db.fetch_one("SELECT * FROM users WHERE id = ?", (user_id,)))

    def by_email(self, email: str) -> User | None:
        return self._row_to_user(self.db.fetch_one("SELECT * FROM users WHERE email = ?", (email,)))

    # ---------------------------------------------------------- registration
    def register(self, email: str, password: str, *, invite: str = "", code: str = "",
                 display_name: str = "") -> User:
        address = self.normalize_email(email)
        mode = self.settings.registration_mode
        if mode == "invite":
            if not self.settings.invite_code or invite.strip() != self.settings.invite_code:
                raise ApiError("invalid_invite", "邀请码无效", 403)
        elif mode == "email":
            self._check_code(address, code, purpose="register")
        if self.by_email(address) is not None:
            raise ApiError("email_taken", "该邮箱已注册，请直接登录", 409)

        password_hash = hash_password(password, min_length=self.settings.password_min_length)
        user_id = new_id("usr_")
        try:
            self.db.execute(
                "INSERT INTO users (id, email, password_hash, display_name, role, status, token_version, created_at)"
                " VALUES (?, ?, ?, ?, 'user', 'active', 1, ?)",
                (user_id, address, password_hash, display_name.strip()[:40] or address.split("@")[0][:40], now()),
            )
        except sqlite3.IntegrityError:
            raise ApiError("email_taken", "该邮箱已注册，请直接登录", 409)
        user = self.by_id(user_id)
        assert user is not None
        return user

    # --------------------------------------------------------------- sign in
    def authenticate(self, email: str, password: str) -> User:
        address = (email or "").strip().lower()
        user = self.by_email(address)
        if user is None or not verify_password(password, self._hash_of(user.id)):
            raise ApiError("bad_credentials", "邮箱或密码不正确", 401)
        if user.status != "active":
            raise forbidden("账号已被停用，请联系管理员")
        self.db.execute("UPDATE users SET last_login_at = ? WHERE id = ?", (now(), user.id))
        return user

    def _hash_of(self, user_id: str) -> str:
        row = self.db.fetch_one("SELECT password_hash FROM users WHERE id = ?", (user_id,))
        return row["password_hash"] if row else ""

    def change_password(self, user: User, current: str, new: str) -> None:
        if not verify_password(current, self._hash_of(user.id)):
            raise ApiError("bad_credentials", "当前密码不正确", 400)
        password_hash = hash_password(new, min_length=self.settings.password_min_length)
        self.db.execute(
            "UPDATE users SET password_hash = ?, token_version = token_version + 1 WHERE id = ?",
            (password_hash, user.id),
        )

    # ------------------------------------------------------------ email codes
    def request_code(self, email: str, purpose: str = "register") -> str:
        address = self.normalize_email(email)
        if purpose == "register" and self.by_email(address) is not None:
            raise ApiError("email_taken", "该邮箱已注册，请直接登录", 409)
        code = self._issue_code(address, purpose)
        return code

    def _issue_code(self, email: str, purpose: str) -> str:
        from ..security import hash_code, new_code

        recent = self.db.fetch_one(
            "SELECT created_at FROM email_codes WHERE email = ? AND purpose = ? ORDER BY created_at DESC LIMIT 1",
            (email, purpose),
        )
        if recent and now() - recent["created_at"] < 60:
            raise ApiError("too_many_codes", "验证码发送过于频繁，请稍后再试", 429)
        code = new_code()
        self.db.execute(
            "INSERT INTO email_codes (id, email, purpose, code_hash, expires_at, created_at)"
            " VALUES (?, ?, ?, ?, ?, ?)",
            (new_id("code_"), email, purpose, hash_code(code), now() + 600, now()),
        )
        return code

    def _check_code(self, email: str, code: str, *, purpose: str) -> None:
        from ..security import verify_code

        row = self.db.fetch_one(
            "SELECT * FROM email_codes WHERE email = ? AND purpose = ? AND used_at IS NULL"
            " ORDER BY created_at DESC LIMIT 1",
            (email, purpose),
        )
        if row is None or row["expires_at"] < now():
            raise ApiError("code_expired", "验证码已过期，请重新获取", 400)
        if row["attempts"] >= 5:
            raise ApiError("code_locked", "验证码错误次数过多，请重新获取", 429)
        if not verify_code(code, row["code_hash"]):
            self.db.execute("UPDATE email_codes SET attempts = attempts + 1 WHERE id = ?", (row["id"],))
            raise ApiError("bad_code", "验证码不正确", 400)
        self.db.execute("UPDATE email_codes SET used_at = ? WHERE id = ?", (now(), row["id"]))

    # --------------------------------------------------------------- admin
    def set_status(self, user_id: str, status: str) -> None:
        if status not in {"active", "disabled"}:
            raise ApiError("bad_status", "状态不合法", 400)
        self.db.execute(
            "UPDATE users SET status = ?, token_version = token_version + 1 WHERE id = ?", (status, user_id)
        )


def user_from_token(database: Database, settings: Settings, token: str) -> User:
    from ..security import verify_token

    claims = verify_token(settings.jwt_secret, token)
    row = database.fetch_one("SELECT * FROM users WHERE id = ?", (str(claims.get("sub", "")),))
    if row is None:
        raise unauthorized()
    if row["status"] != "active":
        raise unauthorized("账号不可用")
    if int(claims.get("ver", 0)) != int(row["token_version"]):
        raise unauthorized("登录状态已失效，请重新登录")
    return User(
        id=row["id"],
        email=row["email"],
        display_name=row["display_name"],
        role=row["role"],
        status=row["status"],
        token_version=row["token_version"],
        created_at=row["created_at"],
        quota_date=row["quota_date"],
        quota_tokens=row["quota_tokens"],
    )
