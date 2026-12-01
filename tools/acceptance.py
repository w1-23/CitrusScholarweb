#!/usr/bin/env python3
"""End-to-end acceptance for the running web product.

Usage:  .venv/bin/python tools/acceptance.py [base_url]

It logs in as the administrator, issues a one-slot invitation, registers a
throw-away account with it, proves the invitation cannot be reused beyond its
limit, asks one real question and verifies citations, quota, persistence and
deletion. The administrator password is read from .runtime/api.env.
"""

from __future__ import annotations

import json
import secrets
import sys
import time
from pathlib import Path

import httpx

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8100"
QUESTION = "柑橘黄褐斑病（alternaria brown spot）的病原与防治要点是什么？"
INTERNAL_FORBIDDEN = ("cite_", "doc_", "chk_", "source_id", "chunk_id")
ROOT = Path(__file__).resolve().parents[1]

results: list[tuple[bool, str]] = []


def check(ok: bool, label: str, detail: str = "") -> None:
    results.append((ok, label))
    print(f"{'PASS' if ok else 'FAIL'}  {label}{('  —  ' + detail) if detail and not ok else ''}")


def env_values() -> dict[str, str]:
    path = ROOT / ".runtime" / "api.env"
    values: dict[str, str] = {}
    if path.is_file():
        for raw in path.read_text(encoding="utf-8").splitlines():
            line = raw.strip()
            if line and not line.startswith("#") and "=" in line:
                key, _, value = line.partition("=")
                values[key.strip()] = value.strip()
    return values


def main() -> int:
    env = env_values()
    admin_user = env.get("CITRUSWEB_BOOTSTRAP_ADMIN", "admin")
    admin_password = env.get("CITRUSWEB_BOOTSTRAP_ADMIN_PASSWORD", "")

    with httpx.Client(timeout=30.0) as client:
        health = client.get(f"{BASE}/health")
        check(health.status_code == 200, "健康检查 200")
        payload = health.json()
        check(payload.get("knowledge", {}).get("status") == "ok", "知识库连通")
        check(payload.get("runtime", {}).get("status") == "ok", "问答内核连通")
        check(payload.get("retention_days") == 7, "7 天保留策略生效")
        check(payload.get("registration_mode") == "invite", "邀请制生效")

        admin = client.post(f"{BASE}/api/auth/login", json={"identifier": admin_user, "password": admin_password})
        check(admin.status_code == 200, "管理员登录", admin.text[:120])
        if admin.status_code != 200:
            return report()
        admin_headers = {"Authorization": f"Bearer {admin.json()['token']}"}
        check(admin.json()["user"]["role"] == "admin", "管理员角色正确")

        created = client.post(
            f"{BASE}/api/admin/invites", headers=admin_headers, json={"note": "acceptance", "max_uses": 1}
        )
        check(created.status_code == 200, "管理员生成邀请码")
        if created.status_code != 200:
            return report()
        code = created.json()["invite"]["code"]
        check(created.json()["invite"]["max_uses"] == 1, "邀请码名额可配置")

        email = f"accept-{secrets.token_hex(4)}@example.com"
        password = "{{SECRET_qv3n7f2a}}"
        registered = client.post(
            f"{BASE}/api/auth/register", json={"email": email, "password": password, "invite": code}
        )
        check(registered.status_code == 200, "用邀请码注册")
        if registered.status_code != 200:
            return report()
        token = registered.json()["token"]
        auth = {"Authorization": f"Bearer {token}"}
        check(registered.json()["quota"]["limit"] == 10, "每日 10 次对话额度")

        exhausted = client.post(
            f"{BASE}/api/auth/register",
            json={"email": f"accept2-{secrets.token_hex(4)}@example.com", "password": password, "invite": code},
        )
        check(exhausted.status_code == 403, "超额邀请码被拒")
        check("邀请码已失效" in exhausted.text, "超额提示为该邀请码已失效")

        bad = client.post(f"{BASE}/api/auth/login", json={"identifier": email, "password": "wrong-password"})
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
        answer = "".join(item.get("text", "") for name, item in events if name == "delta")
        citations: dict[int, dict] = {}
        for name, item in events:
            if name == "citations":
                for row in item.get("citations", []):
                    citations[row["n"]] = row
        done = [item for name, item in events if name == "done"]
        errors = [item for name, item in events if name == "error"]

        check(bool(answer.strip()), "收到流式回答", f"{len(answer)} 字符")
        check(bool(done), "结束事件正常")
        check(not errors, "无错误事件", json.dumps(errors, ensure_ascii=False)[:200])
        check(elapsed < 120, "整体时延可接受", f"{elapsed:.1f}s")
        check(len(citations) >= 1, "至少 1 条引用证据")
        check("[1]" in answer or "[2]" in answer, "回答包含 [n] 引用")
        leaked = [word for word in INTERNAL_FORBIDDEN if word in answer]
        check(not leaked, "回答未泄露内部 ID", str(leaked))

        conversations = client.get(f"{BASE}/api/chat/conversations", headers=auth).json()["conversations"]
        check(len(conversations) == 1, "会话已落库")
        conversation_id = conversations[0]["id"] if conversations else ""
        detail = client.get(f"{BASE}/api/chat/conversations/{conversation_id}", headers=auth).json()
        check(len(detail.get("messages", [])) == 2, "问答两条消息已持久化")
        check(bool(detail["messages"][-1].get("citations")), "引用元数据已持久化")

        me = client.get(f"{BASE}/api/auth/me", headers=auth).json()
        check(me["quota"]["remaining"] == 9, "额度按次数扣减", str(me["quota"]))

        users = client.get(f"{BASE}/api/admin/users", headers=admin_headers, params={"q": email}).json()
        check(users.get("total", 0) == 1, "管理员能看到新账号")
        victim = users["users"][0] if users.get("users") else None
        overview = client.get(f"{BASE}/api/admin/overview", headers=admin_headers).json()
        check(overview.get("queue", {}).get("limit", 0) >= 1, "管理员能看到排队状态")

        if victim:
            kicked = client.post(
                f"{BASE}/api/admin/users/{victim['id']}/status",
                headers=admin_headers,
                json={"status": "disabled", "reason": "验收踢出"},
            )
            check(kicked.status_code == 200, "管理员可踢出账号")
            check(client.get(f"{BASE}/api/auth/me", headers=auth).status_code == 401, "被踢出后令牌立即失效")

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
