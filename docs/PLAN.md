# 实施计划 · CitrusScholar Web（独立科研知识问答产品）

状态：**已交付并上线**（2026-12-01，入口 http://211.69.141.120:8100/）。本文件是唯一权威计划，后续修改在本文件上增量修订。

## 0. 已确认的产品规则

| 项 | 规则 |
|---|---|
| 产品定位 | 独立 Web 产品，纯问答；不是 Desktop 的网页入口 |
| 账号 | 独立账号库、独立 JWT，与 Desktop 不互通；**邀请制**，一码 100 人 |
| 管理 | 管理员后台：生成/撤销邀请码、停用（踢出）账号、监控并发与排队 |
| 会话 | 7 天保留，到期自动永久删除；模型上下文 2 小时空闲重置 |
| 图片 | 允许提问；随会话保留 7 天；临时文件用后即删 |
| 额度 | 每人每天 10 次对话（全员一致）；并发 3、队列 20，超限提示“系统繁忙” |
| 检索 | 只读共享 RAGFlow（数据集白名单）+ 外部学术库（OpenAlex / Crossref / Europe PMC / PubMed） |
| 不提供 | Shell、文件读写、Skill、Workspace、文件库、DeepSeek 联网搜索、SelfCorpus 写入 |
| 品牌 | 与 Desktop 同名（CitrusScholar），Web 以 “Web · 科研知识问答” 区分；界面不出现模型/内核供应商信息 |

## 1. 架构

```
浏览器 ──HTTPS/SSE──> api/ FastAPI :8100 ──内部令牌──> qa-runtime/ Node :8200
                                                        ├─ Pi AgentSession（工具仅 2 个）
                                                        ├─ knowledge_search → api → RAGFlow（只读）
                                                        └─ academic_search  → 开放学术库
api 还负责：账号 / JWT / 会话 / 额度 / 图片 / 审计 / 7 天清理 / 模型代理（Key 只在这里）
```

## 2. 交付物

| 模块 | 文件 |
|---|---|
| 配置与存储 | `api/app/config.py`、`db.py`、`security.py`、`state.py`、`deps.py` |
| 账号 | `routers/auth.py`、`services/users.py`、`services/limiter.py`、`services/mailer.py` |
| 问答 | `routers/chat.py`、`services/conversations.py`、`runtime_client.py` |
| 检索 | `retrieval/ragflow.py`（只读）、`routers/internal.py` |
| 外部学术库 | `search/academic.py` |
| 图片 | `routers/media.py`、`services/uploads.py` |
| 保留策略 | `services/retention.py`、`tools/purge.py` |
| Pi 内核 | `qa-runtime/src/{config,pi,prompt,tools,session,server}.mjs` |
| 前端 | `web/src`（复用 Desktop 的 theme.css / styles.css 与组件结构） |
| 部署 | `deploy/{env.example,install.sh,nginx.conf.example,*.service}` |

## 3. 关键设计决定

1. **Pi 只在 runtime 中运行**：一对话一 `AgentSession`、一空目录；`tools` 白名单仅 `knowledge_search`、`academic_search`；`noExtensions/noSkills/noContextFiles`，无 Shell。
2. **模型 Key 只在 api**：Pi 的 `models.json` 指向 `api/internal/model/v1`，用内部令牌鉴权。
3. **引用编号**：每轮一个注册表，两个工具共用，`[n]` 不冲突；`details.citations` 回传，正文永不出现内部 ID。
4. **图片**：api 校验后随请求传给 Pi 的 `prompt(images)`；Pi 落盘到会话 JSONL（已确认允许），随会话 7 天删除；临时文件随即删除。
5. **7 天清理**：`conversations.purge_after` + 每小时任务；删除 DB 行、`sessions/<id>` 目录、临时上传。
6. **额度**：按当天 user 消息计数，重启/刷新不重置。

## 4. 验收结果

- `tools/acceptance.py`：22/22 通过（注册、额度、检索、流式、引用、持久化、删除、内部接口鉴权）。
- `pytest`：13/13 通过（账号、额度、越权、上传、清理、文本清洗、公开配置不泄露模型）。
- 真实问答：首字约 2–4s，引用可回看，外部文献标注“外部学术库”。
- 多轮追问、图片提问、安装包下载均实测通过；回答不再出现检索过程旁白与模型/内核品牌信息。
- 桌面产品 8083/8093 未改动。

## 5. 后续可选

- 邮箱验证码注册（需 SMTP 配置）。
- TLS / 学校反代（`deploy/nginx.conf.example`）。
- 自进化库接入（当前白名单只有主库）。
- 管理后台（当前只有 `tools/` 脚本与审计表）。
