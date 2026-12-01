"""Public site endpoints: configuration, Desktop installer manifests, health."""

from __future__ import annotations

import json
from pathlib import Path

from fastapi import APIRouter, Request
from fastapi.responses import FileResponse

from ..deps import state_of
from ..errors import not_found

router = APIRouter(tags=["site"])

_PLATFORMS = ("windows", "macos", "linux")


@router.get("/api/site/config")
def site_config(request: Request) -> dict:
    state = state_of(request)
    config = state.settings.public_site_config()
    config["suggestions"] = [
        "柑橘黄龙病有哪些检测方法？各方法的灵敏度如何？",
        "CRISPR/Cas9 在柑橘抗病育种中的最新进展",
        "柑橘溃疡病抗性机制的关键证据有哪些？",
        "请总结柑橘砧木抗旱性的研究现状",
    ]
    config["knowledge_ready"] = state.retrieval.configured
    manifest = _manifest(state.settings.desktop_release_dir, "windows") or _manifest(state.settings.desktop_release_dir, "linux")
    config["desktop_name"] = _desktop_name(manifest) if manifest else "Desktop"
    config["product_name"] = config["desktop_name"]
    config["product"] = f"{config['desktop_name']} Web"
    return config


def _desktop_name(manifest: dict) -> str:
    """Derive the Desktop product name from the published installer file name."""
    import re

    match = re.match(r"^(.*?)-\d+\.\d+\.\d+", str(manifest.get("file") or ""))
    return match.group(1) if match else "Desktop"


@router.get("/api/site/downloads")
def downloads(request: Request) -> dict:
    state = state_of(request)
    root = state.settings.desktop_release_dir
    rows: list[dict] = []
    for platform in _PLATFORMS:
        manifest = _manifest(root, platform)
        if manifest:
            rows.append(
                {
                    "platform": platform,
                    "version": manifest.get("version", ""),
                    "file": manifest.get("file", ""),
                    "bytes": manifest.get("bytes", 0),
                    "sha256": manifest.get("sha256", ""),
                    "published_at": manifest.get("published_at", 0),
                    "notes": manifest.get("notes", ""),
                    "url": f"/api/downloads/{platform}/{manifest.get('file', '')}",
                }
            )
    return {"downloads": rows, "desktop_version": state.settings.desktop_version}


@router.get("/api/downloads/{platform}/{filename}")
def download(platform: str, filename: str, request: Request) -> FileResponse:
    state = state_of(request)
    if platform not in _PLATFORMS:
        raise not_found("未知平台")
    manifest = _manifest(state.settings.desktop_release_dir, platform)
    if not manifest or manifest.get("file") != filename:
        raise not_found("安装包不存在")
    path = Path(state.settings.desktop_release_dir) / "stable" / platform / filename
    if not path.is_file():
        raise not_found("安装包尚未发布")
    return FileResponse(
        path,
        media_type="application/octet-stream",
        filename=filename,
        headers={"X-Checksum-SHA256": str(manifest.get("sha256", ""))},
    )


def _manifest(root: Path, platform: str) -> dict | None:
    if not root:
        return None
    path = root / f"{platform}-stable.json"
    if not path.is_file():
        return None
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    if not isinstance(data, dict) or not data.get("file"):
        return None
    return data
