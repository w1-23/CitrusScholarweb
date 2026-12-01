#!/bin/bash
# 安装/更新 CitrusScholar Web 的两个 systemd user 服务（幂等）
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
mkdir -p "$HOME/.config/systemd/user"

if [ ! -f "$ROOT/.runtime/api.env" ]; then
  cp "$ROOT/deploy/env.example" "$ROOT/.runtime/api.env"
  chmod 600 "$ROOT/.runtime/api.env"
  echo "已生成 .runtime/api.env，请填入模型 Key、RAGFlow Key、内部令牌后重跑"
  exit 1
fi
if [ ! -f "$ROOT/.runtime/runtime.env" ]; then
  cp "$ROOT/deploy/runtime.env.example" "$ROOT/.runtime/runtime.env"
  chmod 600 "$ROOT/.runtime/runtime.env"
  echo "已生成 .runtime/runtime.env，请填入内部令牌后重跑"
  exit 1
fi

cp "$ROOT/deploy/citrusweb-api.service" "$HOME/.config/systemd/user/"
cp "$ROOT/deploy/citrusweb-runtime.service" "$HOME/.config/systemd/user/"
systemctl --user daemon-reload
systemctl --user enable citrusweb-api.service citrusweb-runtime.service
systemctl --user restart citrusweb-runtime.service citrusweb-api.service
sleep 2
systemctl --user --no-pager status citrusweb-api.service | head -4
curl -s --max-time 5 http://127.0.0.1:8100/health | head -c 400; echo
