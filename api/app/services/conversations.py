"""Conversations and messages with hard 7-day retention.

"Temporary" has two meanings in this product and both are implemented here:

* the transcript lives in the database for ``retention_days`` days (7 by
  default) after the last message, then it is deleted permanently;
* the *model context* only ever contains messages from the last
  ``context_idle_minutes`` (2 hours by default), so an idle conversation
  starts a fresh context while the visible transcript stays available.
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field

from ..config import Settings
from ..db import Database, now
from ..errors import not_found
from ..security import new_id
from .users import User


@dataclass(frozen=True, slots=True)
class Conversation:
    id: str
    user_id: str
    title: str
    created_at: int
    updated_at: int
    purge_after: int
    message_count: int

    def public(self) -> dict:
        return {
            "id": self.id,
            "title": self.title,
            "created_at": self.created_at,
            "updated_at": self.updated_at,
            "purge_after": self.purge_after,
            "message_count": self.message_count,
        }


@dataclass(slots=True)
class Citation:
    n: int
    source_id: str
    chunk_id: str
    title: str
    section: str
    doi: str
    year: int | None
    score: float
    text: str

    def public(self) -> dict:
        return {
            "n": self.n,
            "source_id": self.source_id,
            "chunk_id": self.chunk_id,
            "title": self.title,
            "section": self.section,
            "doi": self.doi,
            "year": self.year,
            "score": round(self.score, 4),
            "text": self.text,
        }


@dataclass(slots=True)
class Message:
    id: str
    conversation_id: str
    role: str
    content: str
    citations: list[dict] = field(default_factory=list)
    has_image: bool = False
    created_at: int = 0
    tokens_in: int = 0
    tokens_out: int = 0

    def public(self) -> dict:
        return {
            "id": self.id,
            "role": self.role,
            "content": self.content,
            "citations": self.citations,
            "has_image": self.has_image,
            "created_at": self.created_at,
        }


class ConversationService:
    def __init__(self, database: Database, settings: Settings):
        self.db = database
        self.settings = settings

    # ------------------------------------------------------------------ read
    def get(self, user: User, conversation_id: str) -> Conversation:
        row = self.db.fetch_one(
            "SELECT * FROM conversations WHERE id = ? AND user_id = ?", (conversation_id, user.id)
        )
        if row is None:
            raise not_found("对话不存在或已过期")
        return Conversation(
            id=row["id"],
            user_id=row["user_id"],
            title=row["title"],
            created_at=row["created_at"],
            updated_at=row["updated_at"],
            purge_after=row["purge_after"],
            message_count=row["message_count"],
        )

    def list(self, user: User, limit: int = 40) -> list[Conversation]:
        rows = self.db.fetch_all(
            "SELECT * FROM conversations WHERE user_id = ? AND purge_after > ?"
            " ORDER BY updated_at DESC LIMIT ?",
            (user.id, now(), limit),
        )
        return [
            Conversation(
                id=row["id"],
                user_id=row["user_id"],
                title=row["title"],
                created_at=row["created_at"],
                updated_at=row["updated_at"],
                purge_after=row["purge_after"],
                message_count=row["message_count"],
            )
            for row in rows
        ]

    def messages(self, conversation_id: str, limit: int = 200) -> list[Message]:
        rows = self.db.fetch_all(
            "SELECT * FROM messages WHERE conversation_id = ? ORDER BY created_at ASC LIMIT ?",
            (conversation_id, limit),
        )
        return [
            Message(
                id=row["id"],
                conversation_id=row["conversation_id"],
                role=row["role"],
                content=row["content"],
                citations=json.loads(row["citations_json"] or "[]"),
                has_image=bool(row["has_image"]),
                created_at=row["created_at"],
                tokens_in=row["tokens_in"],
                tokens_out=row["tokens_out"],
            )
            for row in rows
        ]

    def context(self, conversation_id: str, limit_turns: int = 6) -> list[dict]:
        """Model context: recent turns inside the idle window only."""
        cutoff = now() - self.settings.context_idle_minutes * 60
        rows = self.db.fetch_all(
            "SELECT role, content, created_at FROM messages"
            " WHERE conversation_id = ? AND created_at >= ? AND role IN ('user','assistant')"
            " ORDER BY created_at DESC LIMIT ?",
            (conversation_id, cutoff, limit_turns * 2),
        )
        rows = list(reversed(rows))
        return [{"role": row["role"], "content": row["content"][:4000]} for row in rows]

    # ----------------------------------------------------------------- write
    def create(self, user: User, title: str = "") -> Conversation:
        stamp = now()
        conversation_id = new_id("conv_")
        self.db.execute(
            "INSERT INTO conversations (id, user_id, title, created_at, updated_at, purge_after)"
            " VALUES (?, ?, ?, ?, ?, ?)",
            (
                conversation_id,
                user.id,
                title.strip()[:60] or "新的对话",
                stamp,
                stamp,
                stamp + self.settings.conversation_retention_days * 86400,
            ),
        )
        return self.get(user, conversation_id)

    def add_message(
        self,
        conversation: Conversation,
        *,
        role: str,
        content: str,
        citations: list[dict] | None = None,
        has_image: bool = False,
        tokens_in: int = 0,
        tokens_out: int = 0,
    ) -> Message:
        stamp = now()
        message_id = new_id("msg_")
        with self.db.connect() as connection:
            connection.execute(
                "INSERT INTO messages (id, conversation_id, role, content, citations_json, has_image,"
                " tokens_in, tokens_out, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (
                    message_id,
                    conversation.id,
                    role,
                    content,
                    json.dumps(citations or [], ensure_ascii=False),
                    1 if has_image else 0,
                    tokens_in,
                    tokens_out,
                    stamp,
                ),
            )
            connection.execute(
                "UPDATE conversations SET updated_at = ?, purge_after = ?, message_count = message_count + 1"
                " WHERE id = ?",
                (
                    stamp,
                    stamp + self.settings.conversation_retention_days * 86400,
                    conversation.id,
                ),
            )
            if role == "user" and not conversation.title.strip():
                connection.execute(
                    "UPDATE conversations SET title = ? WHERE id = ?",
                    (content.strip()[:40] or "新的对话", conversation.id),
                )
        return Message(
            id=message_id,
            conversation_id=conversation.id,
            role=role,
            content=content,
            citations=citations or [],
            has_image=has_image,
            created_at=stamp,
            tokens_in=tokens_in,
            tokens_out=tokens_out,
        )

    def rename(self, user: User, conversation_id: str, title: str) -> Conversation:
        conversation = self.get(user, conversation_id)
        self.db.execute(
            "UPDATE conversations SET title = ? WHERE id = ?", (title.strip()[:60] or conversation.title, conversation.id)
        )
        return self.get(user, conversation.id)

    def delete(self, user: User, conversation_id: str) -> None:
        self.get(user, conversation_id)
        self.db.execute("DELETE FROM conversations WHERE id = ? AND user_id = ?", (conversation_id, user.id))

    def delete_all(self, user: User) -> int:
        rows = self.db.fetch_all("SELECT id FROM conversations WHERE user_id = ?", (user.id,))
        self.db.execute("DELETE FROM conversations WHERE user_id = ?", (user.id,))
        return len(rows)


__all__ = ["Citation", "Conversation", "ConversationService", "Message"]
