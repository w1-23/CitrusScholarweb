"""Uploads: one-shot temporary images, never a library.

An image is accepted, validated, used exactly once by the QA runtime and then
removed. No permanent URL, no row that survives the request, no thumbnail.
"""

from __future__ import annotations

import os
import re
from dataclasses import dataclass
from pathlib import Path

from ..config import Settings
from ..db import Database, now
from ..errors import ApiError
from ..security import new_id

_ALLOWED = {
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
    "image/gif": ".gif",
}
_SAFE_NAME = re.compile(r"[^A-Za-z0-9._-]+")


@dataclass(frozen=True, slots=True)
class Upload:
    id: str
    user_id: str
    path: Path
    mime: str
    size: int
    expires_at: int


def detect_mime(data: bytes) -> str | None:
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if data[:6] in (b"GIF87a", b"GIF89a"):
        return "image/gif"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    return None


def image_size(data: bytes) -> tuple[int, int] | None:
    """Read width/height without an imaging dependency."""
    try:
        if data.startswith(b"\x89PNG\r\n\x1a\n"):
            return int.from_bytes(data[16:20], "big"), int.from_bytes(data[20:24], "big")
        if data[:6] in (b"GIF87a", b"GIF89a"):
            return int.from_bytes(data[6:8], "little"), int.from_bytes(data[8:10], "little")
        if data.startswith(b"\xff\xd8"):
            index = 2
            while index < len(data) - 9:
                if data[index] != 0xFF:
                    index += 1
                    continue
                marker = data[index + 1]
                length = int.from_bytes(data[index + 2:index + 4], "big")
                if marker in (0xC0, 0xC1, 0xC2):
                    height = int.from_bytes(data[index + 5:index + 7], "big")
                    width = int.from_bytes(data[index + 7:index + 9], "big")
                    return width, height
                index += 2 + length
    except (IndexError, ValueError):
        return None
    return None


class UploadService:
    def __init__(self, database: Database, settings: Settings):
        self.db = database
        self.settings = settings
        self.root = settings.runtime_dir / "uploads"

    def save(self, user_id: str, filename: str, data: bytes) -> Upload:
        limit = self.settings.max_image_mb * 1024 * 1024
        if not data:
            raise ApiError("empty_file", "图片为空", 400)
        if len(data) > limit:
            raise ApiError("file_too_large", f"图片不能超过 {self.settings.max_image_mb} MB", 413)
        mime = detect_mime(data)
        if mime is None:
            raise ApiError("unsupported_type", "仅支持 JPG / PNG / WebP / GIF 图片", 415)
        dimensions = image_size(data)
        if dimensions and (dimensions[0] > 12000 or dimensions[1] > 12000):
            raise ApiError("image_too_large", "图片分辨率过大", 413)
        upload_id = new_id("img_")
        self.root.mkdir(parents=True, exist_ok=True)
        path = self.root / f"{upload_id}{_ALLOWED[mime]}"
        with open(path, "wb") as handle:
            handle.write(data)
        try:
            os.chmod(path, 0o600)
        except OSError:
            pass
        expires_at = now() + self.settings.upload_ttl_minutes * 60
        self.db.execute(
            "INSERT INTO uploads (id, user_id, path, mime, size, created_at, expires_at)"
            " VALUES (?, ?, ?, ?, ?, ?, ?)",
            (upload_id, user_id, str(path), mime, len(data), now(), expires_at),
        )
        return Upload(id=upload_id, user_id=user_id, path=path, mime=mime, size=len(data), expires_at=expires_at)

    def take(self, user_id: str, upload_id: str) -> tuple[bytes, str]:
        """Consume an upload exactly once: read bytes, delete file and row."""
        row = self.db.fetch_one(
            "SELECT * FROM uploads WHERE id = ? AND user_id = ? AND consumed_at IS NULL", (upload_id, user_id)
        )
        if row is None:
            raise ApiError("image_expired", "图片已过期，请重新上传", 410)
        if row["expires_at"] <= now():
            self._remove(row["path"], row["id"])
            raise ApiError("image_expired", "图片已过期，请重新上传", 410)
        path = Path(row["path"])
        try:
            data = path.read_bytes()
        except OSError:
            self._remove(str(path), row["id"])
            raise ApiError("image_missing", "图片已失效，请重新上传", 410)
        self._remove(str(path), row["id"])
        return data, row["mime"]

    def _remove(self, path: str, upload_id: str) -> None:
        try:
            Path(path).unlink(missing_ok=True)
        except OSError:
            pass
        self.db.execute("DELETE FROM uploads WHERE id = ?", (upload_id,))

    def drop(self, user_id: str, upload_id: str) -> None:
        row = self.db.fetch_one("SELECT path FROM uploads WHERE id = ? AND user_id = ?", (upload_id, user_id))
        if row:
            self._remove(row["path"], upload_id)

    def purge_expired(self) -> int:
        rows = self.db.fetch_all(
            "SELECT id, path FROM uploads WHERE expires_at <= ? OR consumed_at IS NOT NULL", (now(),)
        )
        for row in rows:
            self._remove(row["path"], row["id"])
        return len(rows)
