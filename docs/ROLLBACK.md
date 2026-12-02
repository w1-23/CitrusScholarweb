# 回滚点 · 2026-12-02

本项目的第一个可回滚版本。代码、运行态与 systemd 单元各自独立封存，校验值在
`/home/WZQ/backups/citrusweb-20261202/MANIFEST.sha256`。

## 封存内容

| 文件 | 内容 |
|---|---|
| `CitrusScholarweb-src-20261202.tar.gz` | 源码（不含 node_modules / .venv / dist / .runtime） |
| `CitrusScholarweb-runtime-20261202.tar.gz` | `.runtime/api.env`、`.runtime/runtime.env`、`.runtime/web.sqlite3`（0600） |
| `citrusweb-api.service`、`citrusweb-runtime.service` | 当前 systemd 用户单元 |

## 版本

- Web 应用：1.0.0
- git tag：`rollback-20261202`
- 依赖：`api/requirements.txt`（Python 3.12）、`web/package-lock.json`、`qa-runtime/package-lock.json`
- Node v22.20.0（`/home/WZQ/piScholar/.toolchain/node/bin`）

## 恢复步骤

```bash
# 1. 停服务
systemctl --user stop citrusweb-runtime citrusweb-api

# 2. 解压源码
cd /home/WZQ
tar xzf /home/WZQ/backups/citrusweb-20261202/CitrusScholarweb-src-20261202.tar.gz

# 3. 依赖
cd /home/WZQ/CitrusScholarweb
~/.local/bin/uv venv --python 3.12 .venv
~/.local/bin/uv pip install --python .venv/bin/python -r api/requirements.txt
cd web && npm ci && npm run build && cd ..
cd qa-runtime && npm ci && cd ..

# 4. 运行态（含密钥与数据库）
tar xzf /home/WZQ/backups/citrusweb-20261202/CitrusScholarweb-runtime-20261202.tar.gz -C /home/WZQ/CitrusScholarweb
chmod 600 .runtime/api.env .runtime/runtime.env

# 5. systemd
cp /home/WZQ/backups/citrusweb-20261202/citrusweb-*.service ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable --now citrusweb-api citrusweb-runtime

# 6. 验证
curl -s http://127.0.0.1:8100/health
```

## 验证基线

- `/health`：`status=ok`，`knowledge.status=ok`，`runtime.status=ok`，`retention_days=7`
- `tools/acceptance.py`：31/31
- `api` 单测：20/20
- 线上入口：http://211.69.141.120:8100/
