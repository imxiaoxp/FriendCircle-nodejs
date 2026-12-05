# EdgeOne 部署说明（分支 `edgeone-wo`）

这条分支是**可直接被 EdgeOne Makers 部署的产物分支**，对应站点 `wo.edgeone.dev`。
`main` 保持上游源码不动；本分支在上游 `cba4afd` 基础上加入 EdgeOne 运行所需的包装层。

## 目录

| 路径 | 作用 |
| --- | --- |
| `server.js` | 上游应用本体（与 `main` 同版本） |
| `public/` | 上游前端静态资源 |
| `dist/` | `public/` 的副本，即 EdgeOne 的 `outputDirectory`（构建命令为 `true`，不再二次构建） |
| `edge-entry.mjs` | Edge Functions 入口：把请求交给打包后的 `server.js`，并**保留原始 Host**（否则 RSS `/feed.xml` 里会写出内网 `127.0.0.1:8123`） |
| `owo-embed.mjs` | 表情面板内嵌资源，供 `edge-entry.mjs` 打包引用 |
| `cloud-functions/[[default]].js`、`cloud-functions/index.js` | `edge-entry.mjs` 的 esbuild 产物（catch-all 云函数），服务器端实际执行的代码 |
| `edgeone.json` | `outputDirectory: dist`、`buildCommand/installCommand: true`、`nodeVersion: 20`、`maxDuration: 30` |

## 必须配置的项目环境变量

没有这三个变量，冷启动会读不到持久化配置、退回 sqlite，从而反复跳回安装向导：

| 变量 | 说明 |
| --- | --- |
| `FC_STORAGE_TYPE` | 固定填 `upstash`，强制使用远端存储 |
| `UPSTASH_REDIS_REST_URL` | Upstash REST 地址 |
| `UPSTASH_REDIS_REST_TOKEN` | Upstash REST 令牌 |

数据键为 `friendcircle:data`。若与旧站 `friendcircle.edgeone.dev` 使用同一个 Upstash 库，两个站点看到的是**同一份数据**（迁移期这是想要的效果）。

## 重新生成云端函数（改了 `server.js` / `edge-entry.mjs` 才需要）

```bash
rm -rf dist && mkdir dist && cp public/* dist/
npx --yes esbuild@0.25.0 edge-entry.mjs --bundle --platform=node --format=esm --target=node14 \
  --outfile=/tmp/fc-bundle.mjs \
  --banner:js='import{createRequire as __ocr}from"node:module";globalThis.require=__ocr(import.meta.url);' \
  --define:__dirname='"/tmp/fc-app"' --external:pg --external:mysql2/promise --log-level=error
cp /tmp/fc-bundle.mjs "cloud-functions/[[default]].js"
cp /tmp/fc-bundle.mjs cloud-functions/index.js
```

`.env` 与 `.edgeone/` 已在 `.gitignore` 中，不会进仓库。
