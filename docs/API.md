# API

基础地址：`http://127.0.0.1:8100`（公网由反代转发）。除 `/health`、`/api/auth/*`、`/api/site/*` 外均需
`Authorization: Bearer <JWT>`。

## 账号

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/api/auth/register` | `{email, password, code?, invite?, display_name?}` → `{token, user, quota}` |
| POST | `/api/auth/login` | `{email, password}` → `{token, user, quota}` |
| POST | `/api/auth/verification/send` | `{email}`，仅 `registration_mode=email` 时可用 |
| GET | `/api/auth/me` | `{user, quota}` |
| POST | `/api/auth/password` | `{current, new}` → 新 `token`（旧令牌立即失效） |

`quota = {limit, used, remaining, resets}`；限额按当天“用户消息数”计算。

## 问答（SSE）

`POST /api/chat/ask`

```json
{"text": "问题", "conversation_id": "可省略", "image_id": "可省略"}
```

响应 `text/event-stream`：

```
event: meta       data: {"conversation_id","title","model","retention_days"}
event: delta      data: {"text":"..."}
event: thinking   data: {"text":"..."}
event: tool       data: {"phase":"start|end","name":"knowledge_search","ok":true,"count":2}
event: citations  data: {"citations":[{n,kind,title,section,doi,url,year,score,text}]}
event: usage      data: {"input","output","cacheRead","cacheWrite","total"}
event: done       data: {"conversation_id","failed":false,"elapsed_ms","quota"}
event: error      data: {"code","message"}
```

`kind=library` 表示知识库证据，`kind=paper` 表示外部学术库。

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/api/chat/stop` | `{conversation_id}` 中止当前回答 |
| GET | `/api/chat/conversations` | 最近会话（7 天内） |
| GET | `/api/chat/conversations/{id}` | 会话与消息（含 citations） |
| DELETE | `/api/chat/conversations/{id}` | 立即永久删除 |
| DELETE | `/api/chat/conversations` | 删除全部 |
| POST | `/api/media` | multipart `file`，返回 `{image_id, mime, size, expires_at}` |

## 站点

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/site/config` | 注册方式、保留天数、限额、建议问题、产品名（不含模型信息） |
| GET | `/api/site/downloads` | Desktop 安装包清单 |
| GET | `/api/downloads/{platform}/{file}` | 安装包下载（支持 Range） |
| GET | `/health` | 自身、知识库、内核状态 |

## 内部（仅回环 + 内部令牌）

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/internal/knowledge/search` | `{query, limit}` → 清洗后的证据片段 |
| POST | `/internal/academic/search` | `{query, limit}` → 外部文献 |
| POST | `/internal/model/v1/chat/completions` | OpenAI 兼容代理（流式） |

令牌可放在 `X-Web-Internal-Token` 或 `Authorization: Bearer`（Pi 的 provider 用后者）。
