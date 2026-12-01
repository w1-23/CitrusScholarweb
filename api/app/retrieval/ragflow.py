"""Read-only RAGFlow adapter.

The web product is allowed exactly one operation on the shared knowledge base:
``POST /api/v1/retrieval`` against an allowlisted dataset set. There is no
upload, parse, delete or dataset-management call anywhere in this module, and
the dataset ids come from configuration, never from a request.
"""

from __future__ import annotations

import re
import time
from dataclasses import dataclass

import httpx

from ..config import Settings
from ..errors import unavailable

_DOI = re.compile(r"\b(10\.\d{4,9}/[-._;()/:A-Za-z0-9]+)", re.IGNORECASE)


@dataclass(frozen=True, slots=True)
class Chunk:
    id: str
    content: str
    document_id: str
    document_name: str
    similarity: float
    dataset_id: str

    @property
    def doi(self) -> str:
        match = _DOI.search(self.content)
        return match.group(1).rstrip(".,;)") if match else ""

    @property
    def year(self) -> int | None:
        years = re.findall(r"\b(19[5-9]\d|20[0-4]\d)\b", self.content[:600])
        return max(int(value) for value in years) if years else None


class RagflowRetrieval:
    def __init__(self, settings: Settings):
        self.settings = settings
        self.base = settings.ragflow_base.rstrip("/")
        self.key = settings.ragflow_key
        self.datasets = tuple(settings.ragflow_datasets)

    @property
    def configured(self) -> bool:
        return bool(self.base and self.key and self.datasets)

    def health(self) -> dict:
        if not self.configured:
            return {"status": "unconfigured", "reason": "missing RAGFlow key or datasets"}
        started = time.time()
        try:
            response = httpx.get(
                f"{self.base}/api/v1/datasets",
                params={"page": 1, "page_size": 1},
                headers=self._headers(),
                timeout=5.0,
            )
            response.raise_for_status()
            return {"status": "ok", "latency_ms": int((time.time() - started) * 1000), "datasets": len(self.datasets)}
        except Exception as exc:  # noqa: BLE001 - health must never raise
            return {"status": "error", "reason": str(exc)[:160]}

    def _headers(self) -> dict:
        return {
            "Authorization": f"Bearer {self.key}",
            "User-Agent": "PiScholar-Web/1.0",
            "Content-Type": "application/json",
        }

    def search(self, question: str, *, limit: int | None = None) -> list[Chunk]:
        if not self.configured:
            raise unavailable("知识库尚未配置", "knowledge_unconfigured")
        page_size = max(1, min(limit or self.settings.ragflow_top_k, 8))
        body = {
            "question": question[:1000],
            "dataset_ids": list(self.datasets),
            "page": 1,
            "page_size": page_size,
            "similarity_threshold": self.settings.ragflow_similarity,
            "vector_similarity_weight": self.settings.ragflow_vector_weight,
            "top_k": 1024,
            "keyword": False,
        }
        try:
            with httpx.Client(timeout=self.settings.ragflow_timeout) as client:
                response = client.post(f"{self.base}/api/v1/retrieval", json=body, headers=self._headers())
        except httpx.HTTPError as exc:
            raise unavailable("知识库暂时不可用", "knowledge_unreachable", {"reason": str(exc)[:160]})
        if response.status_code >= 500:
            raise unavailable("知识库暂时不可用", "knowledge_error", {"status": response.status_code})
        try:
            payload = response.json()
        except ValueError:
            raise unavailable("知识库返回异常", "knowledge_error")
        if response.status_code >= 400 or payload.get("code") not in (0, None):
            raise unavailable("知识库检索失败", "knowledge_error", {"status": response.status_code})
        rows = ((payload.get("data") or {}).get("chunks")) or []
        chunks: list[Chunk] = []
        for row in rows[:page_size]:
            dataset_id = str(row.get("dataset_id", ""))
            if dataset_id and dataset_id not in self.datasets:
                # Defence in depth: never surface a chunk outside the allowlist.
                continue
            content = str(row.get("content") or row.get("content_with_weight") or "")
            if not content.strip():
                continue
            chunks.append(
                Chunk(
                    id=str(row.get("id", "")),
                    content=content,
                    document_id=str(row.get("document_id", "")),
                    document_name=str(row.get("document_name") or row.get("document_keyword") or ""),
                    similarity=float(row.get("similarity") or 0.0),
                    dataset_id=dataset_id,
                )
            )
        return chunks


__all__ = ["Chunk", "RagflowRetrieval"]
