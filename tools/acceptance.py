#!/usr/bin/env python3
"""End-to-end acceptance for the running web product.

Usage:  .venv/bin/python tools/acceptance.py [base_url]
It registers a throw-away account, asks one real question, verifies citations,
checks ownership/quota guards and cleans up after itself.
"""

from __future__ import annotations

import json
import secrets
import sys
import time

import httpx

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8100"
QUESTION = "柑橘黄褐斑病（alternaria brown spot）的病原与防治要点是什么？"
INTERNAL_FORBIDDEN = ("cite_", "doc_", "chk_", "source_id", "chunk_id")

results: list[tuple[bool, str]] = []


def check(ok: bool, label: str, detail: str = "") -> None:
    results.append((ok, label))
    print(f"{'PASS' if ok else 'FAIL'}  {label}{('  —  ' + detail) if detail and not ok else ''}")


def main() -> int:
    with httpx.Client(timeout=30.0) as client:
        health = client.get(f"{BASE}/health")
        check(health.status_code == 200, "健康检查 200")
        payload = health.json()
        check(payload.get("knowledge", {}).get("status") == "ok", "知识库连通", str(payload.get("knowledge")))
        check(payload.get("runtime", {}).get("status") == "ok", "问答内核连通", str(payload.get("runtime")))
        check(payload.get("retention_days") == 7, "7 天保留策略生效")

        email = f"accept-{secrets.token_hex(4)}@example.com"
        password = "Acceptance2026"
        registered = client.post(f"{BASE}/api/auth/register", json={"email": email, "password": password})
        check(registered.status_code == 200, "注册独立 Web 账号")
        if registered.status_code != 200:
            return report()
        token = registered.json()["token"]
        auth = {"Authorization": f"Bearer {token}"}
        check(registered.json()["quota"]["limit"] == 10, "每日 10 次对话额度")

        bad = client.post(f"{BASE}/api/auth/login", json={"email": email, "password": "wrong-password"})
        check(bad.status_code == 401, "错误密码被拒绝")

        internal = client.post(f"{BASE}/internal/knowledge/search", json={"query": "x"})
        check(internal.status_code == 401, "内部接口拒绝外部调用")

        started = time.time()
        events: list[tuple[str, dict]] = []
        with client.stream(
            "POST",
            f"{BASE}/api/chat/ask",
            headers={**auth, "Content-Type": "application/json"},
            json={"text": QUESTION},
            timeout=180.0,
        ) as response:
            check(response.status_code == 200, "问答接口 200")
            event = "message"
            data: list[str] = []
            for raw in response.iter_lines():
                line = raw.rstrip("\r")
                if not line:
                    if data:
                        try:
                            events.append((event, json.loads("\n".join(data))))
                        except ValueError:
                            pass
                    event, data = "message", []
                    continue
                if line.startswith("event:"):
                    event = line[6:].strip()
                elif line.startswith("data:"):
                    data.append(line[5:].lstrip())

        elapsed = time.time() - started
        answer = "".join(payload.get("text", "") for name, payload in events if name == "delta")
        citations: dict[int, dict] = {}
        for name, payload in events:
            if name == "citations":
                for row in payload.get("citations", []):
                    citations[row["n"]] = row
        done = [payload for name, payload in events if name == "done"]
        errors = [payload for name, payload in events if name == "error"]

        check(bool(answer.strip()), "收到流式回答", f"{len(answer)} 字符")
        check(bool(done), "结束事件正常")
        check(not errors, "无错误事件", json.dumps(errors, ensure_ascii=False)[:200])
        check(elapsed < 120, "整体时延可接受", f"{elapsed:.1f}s")
        check(len(citations) >= 1, "至少 1 条引用证据")
        check("[1]" in answer or "[2]" in answer, "回答包含 [n] 引用")
        leaked = [token for token in INTERNAL_FORBIDDEN if token in answer]
        check(not leaked, "回答未泄露内部 ID", str(leaked))

        conversations = client.get(f"{BASE}/api/chat/conversations", headers=auth).json()["conversations"]
        check(len(conversations) == 1, "会话已落库")
        conversation_id = conversations[0]["id"] if conversations else ""
        detail = client.get(f"{BASE}/api/chat/conversations/{conversation_id}", headers=auth).json()
        check(len(detail.get("messages", [])) == 2, "问答两条消息已持久化")
        check(bool(detail["messages"][-1].get("citations")), "引用元数据已持久化")

        me = client.get(f"{BASE}/api/auth/me", headers=auth).json()
        check(me["quota"]["remaining"] == 9, "额度按次数扣减", str(me["quota"]))

        deleted = client.delete(f"{BASE}/api/chat/conversations/{conversation_id}", headers=auth)
        check(deleted.status_code == 200, "可立即删除自己的对话")
        after = client.get(f"{BASE}/api/chat/conversations", headers=auth).json()["conversations"]
        check(after == [], "删除后列表为空")

    return report()


def report() -> int:
    failed = [label for ok, label in results if not ok]
    print(f"\n{len(results) - len(failed)}/{len(results)} 项通过")
    if failed:
        print("未通过：" + "；".join(failed))
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
