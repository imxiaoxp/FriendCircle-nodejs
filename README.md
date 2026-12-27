# FriendCircle Node

原生 Node.js 实现的朋友圈动态站，零前端构建，打包后为单文件 `dist/server.js`。当前版本：`2.3.2`。

## 功能

- 动态发布/编辑/删除，支持 Markdown、HTML 与 `[Music]`、`[Video]`、`[play]` 短代码
- 正文链接卡片：独立成行的 Markdown 链接自动渲染为长条卡片，网页抓取标题/描述/图标，文件链接显示下载卡片
- 评论、回复、审核、点赞、访问统计、RSS（`/feed.xml`）
- 注册登录、找回密码、邮箱/图形验证码、邮件提醒
- 内置 Meting API（网易云 / QQ 音乐 / 酷我），不依赖第三方节点
- 后台站点设置、B 站视频解析、视频采集（可选）、前端库来源切换
- 存储：SQLite（默认）/ MySQL / PostgreSQL / Supabase

## 环境要求

- Node.js ≥ 22.5（SQLite 使用内置 `node:sqlite`）
- MySQL：`npm i mysql2`；PostgreSQL：`npm i pg`；Supabase：无需驱动

## 目录结构

```text
server.js                 入口：初始化存储后监听端口
src/
  config.js               路径、端口、版本等常量
  state.js                内存状态与默认站点配置
  router.js               请求分发
  auth.js  mail.js  captcha.js  emoji.js  markdown.js
  site.js  static.js  http.js  utils.js
  media.js  comments.js  stats.js  bili.js  parse.js  collect.js
  linkPreview.js          链接卡片：链接提取、og 抓取、卡片 HTML
  urlSafety.js            出站请求 SSRF 防护
  storage/                存储层
    index.js              存储选择、启动加载、防抖写入
    model.js              分表模型与差异计算
    sqlite.js  mysql.js  postgres.js  supabase.js  net.js
  views/                  页面模板
    shell.js  card.js  list.js
    admin/                shell.js  pages.js  auth.js  tools.js
  routes/
    install.js  tools.js
public/                   静态资源（样式、脚本、图片、编辑器表情）
tools/build.js            零依赖打包器
build.sh                  构建 dist/
run.sh                    读取 .env.local 后启动
supabase-schema.sql       Supabase / PostgreSQL 建表 SQL
```

## 快速开始

```sh
node server.js        # 默认 8000 端口，首次访问进入安装页
# 或 ./run.sh         # 会读取同目录 .env.local
```

安装页填写站点信息、管理员账号与存储方式。SQLite 数据保存在 `data/data.db`，无需额外配置。

## 构建与部署

```sh
./build.sh            # 产出 dist/
cd dist && ./run.sh
```

- `build.sh` 会保留 `dist/data/`；重新部署时务必带上该目录
- `dist` 模式的配置与数据位于 `dist/data/storage.json`、`dist/data/data.db`
- `dist/.env.local` 需单独创建；MySQL / PostgreSQL 驱动需在 `dist` 内另行安装

## 存储与配置

优先级：环境变量 > `data/storage.json` > 本地 SQLite。

常用环境变量（写入 `.env.local` 或由进程注入）。按用途分组，只填实际用到的那一组即可：

```sh
# ---------- 基础 ----------
PORT=8000                             # 监听端口，默认 8000
ADMIN_PASSWORD=后台环境密码            # 可选：设置后每次启动都会同步为管理员密码并注销旧会话
FC_TRUST_PROXY=127.0.0.1,10.0.0.0/8   # 可选：信任的代理网段，默认不信任 X-Forwarded-For
DOUYIN_COOKIE=                        # 可选：抖音解析 Cookie，留空使用内置默认值

# ---------- 存储类型（留空则按下方填写的数据库变量自动推断；SQLite 无需任何配置）----------
FC_STORAGE_TYPE=mysql                 # sqlite / mysql / postgres / supabase

# ---------- MySQL（FC_STORAGE_TYPE=mysql 时填写）----------
MYSQL_HOST=127.0.0.1
MYSQL_PORT=3306
MYSQL_USER=node
MYSQL_PASSWORD=数据库密码
MYSQL_DATABASE=node
FC_DB_SSL=0                           # 1 启用 TLS；MySQL 8 的 caching_sha2_password 认证建议开启

# ---------- PostgreSQL（FC_STORAGE_TYPE=postgres 时填写）----------
PGHOST=127.0.0.1
PGPORT=5432
PGUSER=node
PGPASSWORD=数据库密码
PGDATABASE=node

# ---------- Supabase（FC_STORAGE_TYPE=supabase 时填写）----------
SUPABASE_URL=
SUPABASE_SERVICE_ROLE_KEY=

# ---------- 连接串（可选，二选一即可替代上面单个字段，自动识别 MySQL / PostgreSQL）----------
DATABASE_URL=
```

- `DATABASE_URL` 形如 `mysql://user:pass@host:3306/db` 或 `postgres://user:pass@host:5432/db`，优先级高于单个字段
- PostgreSQL 也兼容 `POSTGRES_HOST/PORT/USER/PASSWORD/DB` 命名
- `node server.js` 不会自动读取 `.env.local`，如需使用请执行 `node --env-file=.env.local server.js`
- 关系型分表：`fc_meta`、`fc_settings`、`fc_users`、`fc_posts`、`fc_comments`、`fc_pages`、`fc_likes`、`fc_visits`；MySQL / PostgreSQL 自动建表，Supabase 需先执行 `supabase-schema.sql`
- 启动时若已配置远程存储但连接失败，会先自动重试（最多 10 次，间隔从 1 秒逐步放宽到 8 秒）；仍失败则暂时关闭安装流程，站点返回 503「数据库未就绪」提示，不写入空数据，避免覆盖原有内容
- 数据库恢复后刷新页面即可正常访问；确实需要重新安装时，先删除 `data/storage.json`（`dist` 模式为 `dist/data/storage.json`）并重启进程，才会重新出现安装页
- `data/storage.json` 含数据库密码，请勿提交或泄露

## 后台设置

「站点设置」分为四块，各自独立保存：站点信息、视频与采集、邮件提醒、前端库来源；另展示当前存储信息。

- 视频采集默认关闭，需在后台开启并填写采集 API（苹果 CMS 风格 `ac=detail&wd=&pg=`）
- 前端库来源：
  - `jsDelivr`（默认）或 `cdnjs`：统一 CDN 加载全部前端库
  - `本地`：读取 `public/assets/lib/`，适用于离线部署
  - `自定义 CDN`：填写一个根地址并选择路径格式（jsDelivr / cdnjs），根地址不含末尾 `/`，留空使用默认值
- 切换前端库来源后立即生效，无需重新构建

## 短代码与音乐

- 音频直链：`[Music url="https://example.com/a.mp3" title="歌名" author="歌手" pic="封面"]`
- Meting：`[Music url="/meting/api?server=netease&type=song&id=591321"]`（`url` 也支持第三方 Meting API 地址），也支持 `[Music]音乐平台分享链接[/Music]`
- 内置 API：`/meting/api?server=netease&type=song&id=<ID>`；`server` 可选 netease / tencent / kuwo，`type` 可选 song / playlist / album / artist / url / pic / lrc
- 视频：`[Video ...]`；采集结果插入 `[play]播放地址[/play]`

## 链接卡片

正文中**独占一行**的 Markdown 链接会自动渲染为长条卡片：

```markdown
[Typecho 官网](https://typecho.org)
[安装包下载](https://example.com/files/build.zip)
```

- 仅在整行只有一个 `[文字](https://...)` 时生成卡片；行内夹带其它文字的链接保持普通超链接，裸 URL、图片 `![alt](url)` 与 `[play]`、`[Video]`、`[Music]` 短代码里的地址都不生成卡片，重复链接自动去重
- 网页卡片：服务端抓取 `og:title` / `og:description` / 站点图标（图标转 data URI 内联显示，规避跨域与防盗链），标题缺失时回退为链接文字或域名
- 文件卡片：链接以压缩包、安装包、文档、音视频等扩展名结尾，或响应头为附件下载时，直接显示「文件下载」卡片，无需等待抓取
- 列表页卡片统一追加在正文下方，并移除正文中对应链接的文字以免重复；详情页卡片出现在原文对应位置
- 抓取接口 `GET /tools/link-preview?url=<地址>`：按 IP 限流 40 次/分钟，抓取结果在内存缓存 6 小时（失败仅 30 秒），响应头允许浏览器缓存 1 小时；出站请求走 SSRF 防护，内网与保留地址会被拒绝

## 常见问题

- **打开站点显示「数据库未就绪」（503）**：远程数据库在启动阶段不可用，程序已自动重试仍未连上，因此暂停安装流程、不写入空数据。先恢复数据库连通（检查地址、账号、驱动与网络），再刷新页面；确认不再需要原有数据后，删除 `data/storage.json` 并重启进程才会重新进入安装页。
- **重启后回到安装页**：检查 `data/storage.json` 或环境变量、数据库连通性与驱动。数据仍在原库中，不要重新安装覆盖。
- **MySQL `caching_sha2_password` 错误**：安装时启用 TLS，或将用户改为 `mysql_native_password`。
- **视频采集超时**：在服务器上用 `curl` 验证采集 API 是否可达；服务器无法访问时，与站点是否 HTTPS 无关。
- **链接卡片显示「预览加载失败」**：卡片仍可点击，描述处给出失败原因，多为抓取超时、证书异常、域名解析失败或被 SSRF 防护拦截（内网、回环地址）。可先在服务器上用 `curl` 确认该地址可达。
- **重新构建后数据丢失**：`build.sh` 保留 `dist/data/`，但手动删除 `dist/data/` 或部署时漏传该目录会导致丢失。迁移时请一并复制 `data.db`、`data.db-wal`、`data.db-shm` 和 `storage.json`。

## 安全

使用强管理员密码；不要提交 `.env.local`、`data/`、`storage.json`；数据库与 Service Role Key 仅保存在服务端；公网部署启用 HTTPS 并限制后台访问来源；定期备份数据库与 `data/`。
