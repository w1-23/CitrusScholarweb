"""Internal endpoints used only by the Pi runtime (loopback + internal token).

* ``/internal/knowledge/search`` — read-only RAGFlow retrieval
* ``/internal/academic/search`` — public scholarly databases
* ``/internal/model/v1/chat/completions`` — OpenAI-compatible proxy to the
  model provider, so the real provider key never leaves this process
"""

from __future__ import annotations

import json
import re
import secrets
from collections.abc import AsyncIterator

import httpx
from fastapi import APIRouter, Body, Depends, Request
from fastapi.responses import JSONResponse, StreamingResponse

from ..deps import internal_guard, state_of
from ..errors import ApiError, unavailable

router = APIRouter(prefix="/internal", tags=["internal"])

_DEFAULT_SESSION = "citrusweb-" + secrets.token_hex(8)


_META_LINE = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*:\s*\S")
_HEADING = re.compile(r"^#{1,3}\s+([^\n#]{3,160})", re.MULTILINE)


def clean_chunk(text: str) -> str:
    """Strip ingestion metadata that must never reach the model or the reader."""
    value = (text or "").replace("\r\n", "\n").strip()
    if value.startswith("---"):
        end = value.find("\n---", 3)
        if end != -1:
            value = value[end + 4 :]
    lines = value.split("\n")
    while lines and (not lines[0].strip() or lines[0].strip() == "---" or _META_LINE.match(lines[0].strip())):
        lines.pop(0)
    value = "\n".join(lines)
    value = re.sub(r"\n{3,}", "\n\n", value)
    return value.strip()


def chunk_title(document_name: str, cleaned_text: str) -> str:
    """Prefer a real heading from the passage when the document name is a file name."""
    name = (document_name or "").strip().rsplit("/", 1)[-1]
    looks_like_file = bool(re.search(r"_paper_|^\d+_|\.md$|^cleaned_", name))
    if looks_like_file:
        match = _HEADING.search(cleaned_text[:600])
        if match and len(match.group(1).split()) >= 3:
            return match.group(1).strip()
    return name.rstrip(".") or "知识库文献"


_DOI = re.compile(r"\b(10\.\d{4,9}/[-._;()/:A-Za-z0-9]+)", re.IGNORECASE)
_YEAR = re.compile(r"\b(19[6-9]\d|20[0-2]\d)\b")


def extract_doi(text: str) -> str:
    match = _DOI.search(text)
    return match.group(1).rstrip(".,;)") if match else ""


def extract_year(text: str) -> int | None:
    years = [int(value) for value in _YEAR.findall(text[:500])]
    return max(years) if years else None


@router.post("/knowledge/search", dependencies=[Depends(internal_guard)])
def knowledge_search(request: Request, body: dict = Body(...)) -> dict:
    state = state_of(request)
    query = str(body.get("query") or "").strip()
    if not query:
        raise ApiError("empty_query", "检索词为空", 400)
    limit = int(body.get("limit") or state.settings.ragflow_top_k)
    chunks = state.retrieval.search(query, limit=limit)
    results = []
    for chunk in chunks:
        text = clean_chunk(chunk.content)
        doi = chunk.doi or extract_doi(text)
        results.append(
            {
                "kind": "library",
                "source_id": f"doc_{chunk.document_id}" if chunk.document_id else "",
                "chunk_id": chunk.id,
                "title": chunk_title(chunk.document_name, text),
                "section": "",
                "doi": doi,
                "year": extract_year(text),
                "score": round(chunk.similarity, 4),
                "text": text[:1200],
                "url": f"https://doi.org/{doi}" if doi else "",
            }
        )
    state.audit.record(
        "internal.knowledge", target=query[:100], detail={"hits": len(results), "limit": limit}
    )
    return {"query": query, "corpus": "ragflow", "results": results}


@router.post("/academic/search", dependencies=[Depends(internal_guard)])
async def academic_search(request: Request, body: dict = Body(...)) -> dict:
    state = state_of(request)
    if not state.settings.academic_enabled:
        raise unavailable("外部学术库未启用", "academic_disabled")
    query = str(body.get("query") or "").strip()
    if not query:
        raise ApiError("empty_query", "检索词为空", 400)
    limit = max(1, min(int(body.get("limit") or 6), 8))
    papers = await state.academic.search(query, limit=limit)
    state.audit.record("internal.academic", target=query[:100], detail={"hits": len(papers)})
    return {"query": query, "results": [paper.public() for paper in papers]}


@router.post("/model/v1/chat/completions", response_model=None, dependencies=[Depends(internal_guard)])
async def chat_completions(request: Request, body: dict = Body(...)) -> JSONResponse | StreamingResponse:
    state = state_of(request)
    settings = state.settings
    if not settings.model_configured:
        raise unavailable("模型服务未配置", "model_unconfigured")

    payload = dict(body)
    requested = str(payload.get("model") or "")
    if requested in {"", settings.model_tier, "citrusweb", "default"}:
        payload["model"] = settings.upstream_model
    payload.pop("stream_options", None)

    session = request.headers.get("x-opencode-session") or _DEFAULT_SESSION
    headers = {
        "Authorization": f"Bearer {settings.upstream_key}",
        "Content-Type": "application/json",
        "User-Agent": settings.user_agent,
        "x-opencode-session": session[:120],
        "Accept": "text/event-stream" if payload.get("stream") else "application/json",
    }
    url = f"{settings.upstream_base}/chat/completions"
    timeout = httpx.Timeout(settings.upstream_timeout, connect=20.0)

    if payload.get("stream"):
        async def relay() -> AsyncIterator[bytes]:
            try:
                async with httpx.AsyncClient(timeout=timeout) as client:
                    async with client.stream("POST", url, json=payload, headers=headers) as response:
                        if response.status_code >= 400:
                            detail = (await response.aread()).decode("utf-8", "replace")[:300]
                            frame = json.dumps(
                                {"error": {"code": "upstream_error", "message": "模型通道错误", "detail": detail}},
                                ensure_ascii=False,
                            )
                            yield f"data: {frame}\n\n".encode()
                            return
                        async for chunk in response.aiter_raw():
                            yield chunk
            except httpx.HTTPError:
                frame = json.dumps({"error": {"code": "upstream_unreachable", "message": "模型通道中断"}})
                yield f"data: {frame}\n\n".encode()

        return StreamingResponse(relay(), media_type="text/event-stream", headers={"Cache-Control": "no-cache"})

    try:
        async with httpx.AsyncClient(timeout=timeout) as client:
            response = await client.post(url, json=payload, headers=headers)
    except httpx.HTTPError as exc:
        raise unavailable("模型通道不可达", "upstream_unreachable", {"reason": str(exc)[:160]})
    if response.status_code >= 400:
        raise ApiError("upstream_error", "模型通道错误", 502, {"status": response.status_code, "body": response.text[:300]})
    return JSONResponse(response.json())


@router.get("/health", dependencies=[Depends(internal_guard)])
def internal_health(request: Request) -> dict:
    state = state_of(request)
    return {
        "status": "ok",
        "model_configured": state.settings.model_configured,
        "knowledge_configured": state.retrieval.configured,
        "academic_enabled": state.settings.academic_enabled,
    }
