# PiScholar Web · 独立科研知识问答服务

一个**独立于 Desktop 产品**的网页问答服务：只做科研文献问答，不提供文件管理、工作区或执行环境。
账号、会话、数据库、运行进程全部独立，仅以**只读**方式共享已发布的科研知识库。

```
用户浏览器
   │ HTTPS / SSE
   ▼
api/  FastAPI :8100            账号 · 会话 · 额度 · 图片 · 7 天清理 · 唯一公网入口
   │ 内部令牌 + 回环
   ▼
qa-runtime/  Node :8200        一对话 = 一个 Pi AgentSession，工具只有两个检索工具
   ▼
RAGFlow :9380（只读）    OpenAlex / Crossref / Europe PMC / PubMed
OpenCode Go（模型，经 api 代理）
```

## 产品形态

| 路由 | 页面 |
|---|---|
| `/` | 在线问答（登录后使用；图片提问；引用可回看） |
| `/login`、`/register` | 独立 Web 账号（与 Desktop 不互通） |
| `/desktop` | Desktop 产品介绍与安装包下载 |
| `/about` | 产品、知识库、引用机制、数据边界 |
| `/privacy` | 隐私政策 |

规则：**邀请制纯问答**；一个邀请码默认允许 100 人注册；每人每天 10 次对话；图片与会话保留 7 天后自动删除；不建立任何文件库。

管理员在 `/admin` 后台：生成/撤销邀请码、搜索与停用（踢出）账号、查看实时并发与排队。问答并发默认 3、队列 20，
超出容量直接返回「系统繁忙，请稍后再试」。

## 目录

```
api/            FastAPI（routers / services / retrieval / search / runtime_client）
qa-runtime/     Node + Pi SDK 问答内核（session / tools / prompt / server）
web/            React + Vite 前端（复用 Desktop 的 theme.css、styles.css 与核心组件）
deploy/         systemd units、env 模板、nginx 反代示例
tools/          acceptance.py（端到端验收）、purge.py（手动清理）
docs/           PLAN.md、API.md
.runtime/       运行态：web.sqlite3、sessions/、uploads/、pi/（0600）
```

## 本地启动

```bash
# 1. Python 依赖
~/.local/bin/uv venv --python 3.12 .venv
~/.local/bin/uv pip install --python .venv/bin/python fastapi "uvicorn[standard]" httpx pydantic python-multipart pytest

# 2. 配置（0600）
cp deploy/env.example .runtime/api.env
cp deploy/runtime.env.example .runtime/runtime.env
#    填入模型 Key、RAGFlow 只读 Key、数据集 id、内部令牌、JWT 密钥

# 3. 前端
cd web && npm install && npm run build && cd ..

# 4. 启动
PYTHONPATH=api .venv/bin/python -m uvicorn app.main:app --host 0.0.0.0 --port 8100
cd qa-runtime && node src/server.mjs
```

## systemd（推荐）

```bash
bash deploy/install.sh          # 写入 ~/.config/systemd/user 并启动
systemctl --user status citrusweb-api citrusweb-runtime
```

- `citrusweb-api.service`：`0.0.0.0:8100`
- `citrusweb-runtime.service`：`127.0.0.1:8200`（`Requires=citrusweb-api`）
- 服务内每小时执行一次保留清理；也可手动 `python tools/purge.py`

## 环境变量（关键项）

| 变量 | 说明 |
|---|---|
| `CITRUSWEB_MODEL_BASE` / `_MODEL_KEY` / `_MODEL` | 模型通道（服务端唯一持有） |
| `CITRUSWEB_RAGFLOW_BASE` / `_KEY` / `_DATASETS` | 只读知识库；数据集白名单，逗号分隔 |
| `CITRUSWEB_INTERNAL_TOKEN` | api ↔ runtime 内部令牌（两个 env 文件必须一致） |
| `CITRUSWEB_DAILY_QUESTION_LIMIT` | 每人每天对话次数，默认 10 |
| `CITRUSWEB_INVITE_MAX_USES` | 一个邀请码可注册人数，默认 100 |
| `CITRUSWEB_CONCURRENCY` / `_QUEUE_SIZE` / `_QUEUE_TIMEOUT` | 并发、排队上限、排队超时 |
| `CITRUSWEB_BOOTSTRAP_ADMIN` / `_PASSWORD` | 首次启动创建管理员（已有管理员则跳过） |
| `CITRUSWEB_RETENTION_DAYS` | 会话保留天数，默认 7 |
| `CITRUSWEB_REGISTRATION_MODE` | `invite`（默认）/ `open` / `email`（需 SMTP） |
| `CITRUSWEB_DESKTOP_RELEASE_DIR` | Desktop 安装包清单目录（只读） |

完整列表见 `deploy/env.example`。

## 验收

```bash
.venv/bin/python tools/acceptance.py            # 打真实服务，22 项
cd api && PYTHONPATH=. ../.venv/bin/python -m pytest -q   # 13 项单元/接口测试
```

## 安全与隐私

- 密码 scrypt；JWT 带 `token_version`，改密即全端下线；登录失败 5 次锁 10 分钟。
- 内部检索/模型接口只接受本机 + 内部令牌（`X-Web-Internal-Token` 或 `Bearer`）。
- 图片：魔数校验、8MB 上限、一次性使用、回答后立即删除临时文件；随后随会话 7 天删除。
- 日志默认不记录问题与回答正文，只记录长度、引用数与耗时。
- 与 Desktop 的账号、数据库、会话、进程完全隔离；不写入 RAGFlow，不接入 SelfCorpus。

## 运维

```bash
journalctl --user -u citrusweb-api -f
journalctl --user -u citrusweb-runtime -f
python tools/purge.py --dry-run     # 查看即将删除的会话
```

回滚：`deploy/install.sh` 不覆盖已有 `.runtime`；发布前备份 `.runtime/api.env`、`runtime.env`、
`web.sqlite3` 与两个 systemd unit 即可。
