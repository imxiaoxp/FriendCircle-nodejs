#!/bin/sh
# 可选凭据放在同目录 .env.local（已被 .gitignore 忽略）
[ -f "$(dirname "$0")/.env.local" ] && . "$(dirname "$0")/.env.local"

# ADMIN_PASSWORD 仅作显式覆盖；不设置时安装页必须手动填写管理密码
if [ -n "$ADMIN_PASSWORD" ]; then export ADMIN_PASSWORD; fi

exec node server.js
