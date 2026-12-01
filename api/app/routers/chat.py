"""Chat API: the only question-answering surface of the product.

Flow for one question: authenticate -> quota/rate check -> persist the user
message -> stream from the Pi runtime -> persist the answer + citations ->
record usage. There is no file, library or artifact endpoint here.
"""

from __future__ import annotations

import asyncio
import base64
import json
import time
from collections.abc import AsyncIterator

from fastapi import APIRouter, Depends, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from ..deps import current_user, state_of
from ..errors import ApiError
from ..services.conversations import Conversation, Message
from ..services.retention import remove_conversation_files
from ..services.users import User
from ..state import AppState

router = APIRouter(prefix="/api/chat", tags=["chat"])


class AskBody(BaseModel):
    text: str = Field(default="", max_length=4000)
    conversation_id: str = ""
    image_id: str = ""


def _sse(event: str, payload: dict) -> bytes:
    return f"event: {event}\ndata: {json.dumps(payload, ensure_ascii=False)}\n\n".encode()


@router.post("/ask")
async def ask(body: AskBody, request: Request, user: User = Depends(current_user)) -> StreamingResponse:
    state = state_of(request)
    settings = state.settings
    text = body.text.strip()
    if not text and not body.image_id:
        raise ApiError("empty_question", "请输入问题或上传图片", 400)
    if len(text) > settings.max_question_chars:
        raise ApiError("question_too_long", f"问题不能超过 {settings.max_question_chars} 字", 400)

    state.limiter.ask(user.id)
    state.quota.ensure_capacity(user)

    conversation = _conversation_for(state, user, body.conversation_id, text)
    image_bytes: bytes | None = None
    image_mime = ""
    if body.image_id:
        _guard_session_size(state, conversation.id)
        image_bytes, image_mime = state.uploads.take(user.id, body.image_id)

    state.conversations.add_message(conversation, role="user", content=text or "（图片提问）", has_image=bool(image_bytes))
    last_age = _idle_seconds(state, conversation.id)
    state.audit.record(
        "chat.ask",
        user_id=user.id,
        target=conversation.id,
        detail={"chars": len(text), "image": bool(image_bytes)},
    )

    images: list[dict] = []
    if image_bytes:
        images.append({"mime": image_mime, "data": base64.b64encode(image_bytes).decode("ascii")})

    async def stream() -> AsyncIterator[bytes]:
        yield _sse(
            "meta",
            {
                "conversation_id": conversation.id,
                "title": conversation.title,
                "model": settings.upstream_model,
                "retention_days": settings.conversation_retention_days,
            },
        )
        answer_parts: list[str] = []
        citations: dict[int, dict] = {}
        usage: dict = {}
        failed = False
        started = time.time()

        snapshot = state.queue.snapshot()
        if snapshot["active"] >= snapshot["limit"] or snapshot["waiting"] > 0:
            yield _sse(
                "queue",
                {
                    "position": state.queue.position(),
                    "limit": snapshot["limit"],
                    "capacity": snapshot["capacity"],
                },
            )
        try:
            await state.queue.acquire()
        except ApiError as exc:
            state.audit.record(
                "chat.busy", user_id=user.id, target=conversation.id, detail={"code": exc.code}
            )
            yield _sse("error", {"code": exc.code, "message": exc.message})
            yield _sse(
                "done",
                {"conversation_id": conversation.id, "failed": True, "busy": True, "quota": state.quota.summary(user)},
            )
            return
        yield _sse("queue", {"state": "running"})

        try:
            try:
                async for event, payload in state.runtime.ask(
                    conversation.id,
                    user_id=user.id,
                    text=text or "请看这张图片，并在知识库中检索相关信息。",
                    images=images,
                    context_idle=last_age > settings.context_idle_minutes * 60,
                ):
                    if event == "citations":
                        for item in payload.get("citations") or []:
                            number = item.get("n")
                            if isinstance(number, int) and number > 0:
                                citations[number] = item
                        yield _sse("citations", {"citations": list(citations.values())})
                    elif event == "delta":
                        chunk = str(payload.get("text") or "")
                        if chunk:
                            answer_parts.append(chunk)
                            yield _sse("delta", {"text": chunk})
                    elif event == "reset":
                        answer_parts.clear()
                        yield _sse("reset", payload)
                    elif event in {"thinking", "tool", "usage", "done", "error", "meta"}:
                        if event == "usage":
                            usage = payload
                        if event == "error":
                            failed = True
                        yield _sse(event, payload)
                    else:
                        continue
            except ApiError as exc:
                failed = True
                yield _sse("error", {"code": exc.code, "message": exc.message})
            except Exception:  # noqa: BLE001 - never leak internals to the browser
                failed = True
                yield _sse("error", {"code": "internal_error", "message": "回答中断，请重试"})

            answer = "".join(answer_parts).strip()
            tokens_in = int(usage.get("input") or 0)
            tokens_out = int(usage.get("output") or 0)
            if answer:
                await asyncio.to_thread(
                    state.conversations.add_message,
                    conversation,
                    role="assistant",
                    content=answer,
                    citations=list(citations.values()),
                    tokens_in=tokens_in,
                    tokens_out=tokens_out,
                )
            if tokens_in or tokens_out:
                await asyncio.to_thread(
                    state.quota.record_usage,
                    user,
                    tokens_in=tokens_in,
                    tokens_out=tokens_out,
                    model=settings.upstream_model,
                    conversation_id=conversation.id,
                )
            await asyncio.to_thread(
                state.audit.record,
                "chat.answer",
                user_id=user.id,
                target=conversation.id,
                detail={
                    "failed": failed,
                    "citations": len(citations),
                    "chars": len(answer),
                    "elapsed_ms": int((time.time() - started) * 1000),
                },
            )
            if failed and not answer:
                yield _sse("done", {"conversation_id": conversation.id, "failed": True})
                return
            yield _sse(
                "done",
                {
                    "conversation_id": conversation.id,
                    "failed": failed,
                    "elapsed_ms": int((time.time() - started) * 1000),
                    "quota": state.quota.summary(user),
                },
            )
        finally:
            state.queue.release()

    return StreamingResponse(
        stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache, no-transform",
            "X-Accel-Buffering": "no",
            "Connection": "keep-alive",
        },
    )


@router.post("/stop")
async def stop(request: Request, user: User = Depends(current_user)) -> dict:
    body = await request.json()
    conversation_id = str((body or {}).get("conversation_id") or "")
    if not conversation_id:
        raise ApiError("missing_conversation", "缺少会话 id", 400)
    state = state_of(request)
    state.conversations.get(user, conversation_id)
    await state.runtime.abort(conversation_id)
    return {"ok": True}


@router.get("/conversations")
def list_conversations(request: Request, user: User = Depends(current_user)) -> dict:
    state = state_of(request)
    rows = state.conversations.list(user)
    return {"conversations": [row.public() for row in rows], "retention_days": state.settings.conversation_retention_days}


@router.get("/conversations/{conversation_id}")
def conversation_detail(conversation_id: str, request: Request, user: User = Depends(current_user)) -> dict:
    state = state_of(request)
    conversation = state.conversations.get(user, conversation_id)
    messages = state.conversations.messages(conversation.id)
    return {
        "conversation": conversation.public(),
        "messages": [_message_public(message) for message in messages],
    }


@router.delete("/conversations/{conversation_id}")
async def delete_conversation(conversation_id: str, request: Request, user: User = Depends(current_user)) -> dict:
    state = state_of(request)
    state.conversations.get(user, conversation_id)
    state.conversations.delete(user, conversation_id)
    await state.runtime.delete(conversation_id)
    remove_conversation_files(state.settings, conversation_id)
    state.audit.record("chat.delete", user_id=user.id, target=conversation_id)
    return {"ok": True}


@router.delete("/conversations")
async def delete_all_conversations(request: Request, user: User = Depends(current_user)) -> dict:
    state = state_of(request)
    rows = state.conversations.list(user, limit=500)
    count = state.conversations.delete_all(user)
    for row in rows:
        await state.runtime.delete(row.id)
        remove_conversation_files(state.settings, row.id)
    state.audit.record("chat.delete_all", user_id=user.id, detail={"count": count})
    return {"ok": True, "deleted": count}


def _message_public(message: Message) -> dict:
    return message.public()


def _conversation_for(state: AppState, user: User, conversation_id: str, text: str) -> Conversation:
    if conversation_id:
        return state.conversations.get(user, conversation_id)
    title = text.strip()[:40] or "图片提问"
    return state.conversations.create(user, title=title)


def _idle_seconds(state: AppState, conversation_id: str) -> int:
    row = state.db.fetch_one(
        "SELECT created_at FROM messages WHERE conversation_id = ? ORDER BY created_at DESC LIMIT 1",
        (conversation_id,),
    )
    return int(time.time()) - int(row["created_at"]) if row else 0


def _guard_session_size(state: AppState, conversation_id: str) -> None:
    root = state.settings.runtime_dir / "sessions" / conversation_id
    if not root.exists():
        return
    total = 0
    for path in root.rglob("*"):
        if path.is_file():
            try:
                total += path.stat().st_size
            except OSError:
                continue
    if total > state.settings.session_max_mb * 1024 * 1024:
        raise ApiError(
            "session_full",
            "本对话包含的图片较多，请新建对话后继续提问",
            413,
            {"limit_mb": state.settings.session_max_mb},
        )
