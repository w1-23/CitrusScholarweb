"""Application state container built once per process."""

from __future__ import annotations

from dataclasses import dataclass

from .config import Settings
from .db import Database
from .retrieval.ragflow import RagflowRetrieval
from .runtime_client import RuntimeClient
from .search.academic import AcademicSearch
from .services.audit import AuditLog
from .services.conversations import ConversationService
from .services.invites import InviteService
from .services.limiter import RateLimiter
from .services.queue import AskQueue
from .services.quota import QuotaService
from .services.uploads import UploadService
from .services.users import UserService


@dataclass(slots=True)
class AppState:
    settings: Settings
    db: Database
    users: UserService
    conversations: ConversationService
    quota: QuotaService
    uploads: UploadService
    retrieval: RagflowRetrieval
    academic: AcademicSearch
    runtime: RuntimeClient
    audit: AuditLog
    limiter: RateLimiter
    invites: InviteService
    queue: AskQueue


def build_state(settings: Settings) -> AppState:
    settings.ensure_runtime()
    database = Database(settings.db_path)
    database.init()
    return AppState(
        settings=settings,
        db=database,
        users=UserService(database, settings),
        conversations=ConversationService(database, settings),
        quota=QuotaService(database, settings),
        uploads=UploadService(database, settings),
        retrieval=RagflowRetrieval(settings),
        academic=AcademicSearch(settings),
        runtime=RuntimeClient(settings),
        audit=AuditLog(database),
        limiter=RateLimiter(settings),
        invites=InviteService(database, settings),
        queue=AskQueue(settings),
    )
