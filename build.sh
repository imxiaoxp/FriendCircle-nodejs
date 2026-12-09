#!/bin/sh
set -e
# 保留 data/（SQLite 与 storage.json），只清理构建产物，避免重新构建丢数据
if [ -d dist/data ]; then
  rm -rf dist/server.js dist/run.sh dist/package.json dist/public
else
  rm -rf dist
fi
mkdir -p dist
node tools/build.js
cp run.sh package.json dist/
cp -R public dist/public
chmod 755 dist/run.sh
