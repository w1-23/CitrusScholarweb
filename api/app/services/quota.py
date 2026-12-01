"""Daily question quota.

Every account gets the same number of questions per day (10 by default). The
count is derived from the question messages already stored for today, so a
restart, a retry or a browser refresh can never reset or double-count usage.
"""

from __future__ import annotations

import time

from ..config import Settings
from ..db import Database, now
from ..errors import ApiError
from ..services.users import User


def _day_start() -> int:
    local = time.localtime()
    start = time.mktime((local.tm_year, local.tm_mon, local.tm_mday, 0, 0, 0, 0, 0, -1))
    return int(start)


class QuotaService:
    def __init__(self, database: Database, settings: Settings):
        self.db = database
        self.settings = settings

    def used_today(self, user: User) -> int:
        row = self.db.fetch_one(
            "SELECT COUNT(*) AS total FROM messages m"
            " JOIN conversations c ON c.id = m.conversation_id"
            " WHERE c.user_id = ? AND m.role = 'user' AND m.created_at >= ?",
            (user.id, _day_start()),
        )
        return int(row["total"]) if row else 0

    def summary(self, user: User) -> dict:
        limit = self.settings.daily_question_limit
        used = self.used_today(user)
        return {
            "limit": limit,
            "used": used,
            "remaining": max(0, limit - used),
            "resets": "每日 00:00",
        }

    def ensure_capacity(self, user: User) -> None:
        limit = self.settings.daily_question_limit
        if limit <= 0:
            return
        used = self.used_today(user)
        if used >= limit:
            raise ApiError(
                "quota_exceeded",
                f"今日 {limit} 次对话已用完，请明天再试",
                429,
                {"limit": limit, "used": used, "remaining": 0},
            )

    def record_usage(self, user: User, *, tokens_in: int, tokens_out: int, model: str, conversation_id: str = "") -> None:
        """Keep token statistics for operations; the quota itself counts messages."""
        if not (tokens_in or tokens_out):
            return
        self.db.execute(
            "INSERT INTO usage_events (user_id, conversation_id, model, tokens_in, tokens_out, created_at)"
            " VALUES (?, ?, ?, ?, ?, ?)",
            (user.id, conversation_id, model, tokens_in, tokens_out, now()),
        )
