#!/usr/bin/env python3
"""Manual retention purge (the API also runs this every hour in-process).

    python tools/purge.py --dry-run
    python tools/purge.py
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "api"))

from app.config import load_settings  # noqa: E402
from app.db import Database, now  # noqa: E402
from app.services.retention import purge_expired  # noqa: E402
from app.services.uploads import UploadService  # noqa: E402


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    settings = load_settings()
    database = Database(settings.db_path)
    rows = database.fetch_all(
        "SELECT id, title, purge_after FROM conversations WHERE purge_after <= ? ORDER BY purge_after", (now(),)
    )
    print(f"retention = {settings.conversation_retention_days} 天，到期会话 {len(rows)} 个")
    for row in rows:
        print(f"  {row['id']}  {row['title'][:40]}")
    if args.dry_run:
        return 0
    result = purge_expired(database, settings, UploadService(database, settings))
    print("已清理：", result)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
