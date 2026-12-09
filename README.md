# FriendCircle · 超级精简版

零依赖的单文件 Node.js 博客（朋友圈式信息流），支持九宫格图片、点赞/评论、搜索、归档、RSS、访问统计、视频采集与密码保护后台；正文插入的 B 站视频支持分集与 1080P DASH 直连播放。

本目录是「超级精简版」：服务端只有 `server.js` 单文件，第三方静态库走国内 CDN，附带本地图片与备用静态库；提供最小化 `package.json`，支持 `node server.js` 或 `npm start` 启动。

## 功能特性

### 内容与展示

- 朋友圈式时间线：卡片流展示动态，支持九宫格图片、单图、视频与自定义封面
- 动态详情页 `/post/:cid/`，支持独立链接分享
- 正文支持 Markdown、HTML 与短代码
- 代码块高亮（Prism）：行号、一键复制
- 表情面板（OwO），文章与评论均可使用
- 媒体短代码：`[Music]`（APlayer 音乐）、`[Video]`（视频）、`[play]`（播放器）
- B 站视频支持 `?p=N` 分集，`[Video]` 与 `[play]` 均可保留分集参数
- 全站搜索、按年月归档、作者归档、分页浏览
- RSS 订阅 `/feed.xml`
- 深色 / 浅色主题切换，记住访客选择
- 图片灯箱查看、封面渐变回退
- 站点个性化：标题、昵称、签名、头像、LOGO、封面、背景音乐、登录背景、友链

### 互动与账号

- 点赞、内联评论、评论回复（AJAX 提交，无需跳转）
- 多用户体系：管理员管理全部内容，普通账号只管理自己的动态
- 注册开关可配置（`/admin/register`）
- 邮件提醒（SMTP）：动态收到评论、评论被回复时邮件通知；注册与找回密码使用邮箱验证码，获取验证码可选图形验证码
- 兼容接口 `/forget.php`：一键清除浏览器记住的评论昵称、邮箱与网址（由 Node 处理，不是 PHP 文件）
- 访问统计：今日 / 昨日 / 总计，可设置显示位置与刷新间隔

### 后台管理

- 密码保护后台，安装向导 `/install` 完成初始化
- 默认进入「写动态」页面，导航顺序可直达动态列表、评论、用户、设置
- 动态管理：新增、编辑、删除
- 视频采集：可开关，配置采集 API 后按关键词搜索，选择后自动插入 `[play]` 剧集与简介
- 评论管理：审核、编辑、删除
- 用户管理：新增、修改、删除，角色区分
- 站点设置：站点信息、头像、LOGO、封面、BGM、登录背景、友链、B 站解析 Cookie、视频采集、邮件提醒、评论显示条数、注册与统计开关
- 账号资料与密码修改
- 数据存储状态展示：当前存储类型、配置来源与连接状态

### 媒体解析

- 工具页 `/tools`：B 站、抖音解析，以及西瓜、飞凡、电影天堂等资源的 m3u8 去广告功能
- 正文插入 B 站视频后自动生成 DASH 清单（1080P 画面 + 音频），优先使用免 Referer 的 `mcdn` 直连地址，媒体流量不经过服务器
- B 站短链 `/b/BV号` 直接 302 到 720P mp4，适合轻量嵌入

### 技术特点

- 零依赖、单文件服务端（`server.js`），仅需 Node.js
- 安装时可选本地 SQLite、MySQL / MariaDB、PostgreSQL 或 Supabase（关系型分表）
- 第三方库全部走国内 CDN；本地 `public/assets/lib` 仅作离线备份
- 支持 `.env.local`（通过 `run.sh` 加载）或 `data/storage.json` 持久化存储配置

## 目录结构

```
.
├─ server.js              服务端（单文件）
├─ package.json           启动声明与版本信息
├─ run.sh                 可选启动脚本，自动加载同目录 .env.local
└─ public/
   ├─ app.min.js          前端脚本
   ├─ style.min.css       前端样式
   ├─ OwO.json            表情数据
   └─ assets/
      ├─ img/             默认头像、封面、图标、登录背景
      └─ lib/             本地备用静态库（页面默认走 CDN）
```

运行时会在同级目录自动创建 `data/`，存放 SQLite 数据库和 `storage.json` 存储配置。

## 代码体积

| 文件 | 大小 |
| --- | --- |
| server.js | 349.1 KB（357,512 字节） |
| public/app.min.js | 141.5 KB（144,931 字节） |
| public/style.min.css | 40.3 KB（41,318 字节） |
| public/OwO.json | 38.1 KB（39,005 字节） |
| package.json | 0.3 KB（301 字节） |
| **合计** | **约 569.4 KB（583,067 字节）** |

不含 `public/assets/`（约 2.1 MB 图片与离线备用库）、README 与 `.gitignore`。

## 环境要求

- Node.js **22.5+**（本地 SQLite 依赖 `node:sqlite`）
- Node 20 也能启动，但本地 SQLite 会被停用，必须使用 MySQL / PostgreSQL / Supabase
- 无需 `npm install`；仅使用 MySQL / PostgreSQL 时需安装对应驱动：
  ```bash
  npm i mysql2
  npm i pg
  ```

## 快速开始

```bash
PORT=8000 node server.js
# 或
PORT=8000 npm start
# 或（自动加载 .env.local）
./run.sh
```

打开 `http://<主机>:8000/install`，填写站点名称、管理员账号和密码（必填，至少 8 位），选择存储方式并提交。安装完成后默认进入写动态页面。

## 部署

### VPS / 宝塔 / 通用主机

```bash
pm2 start server.js --name friendcircle
```

或使用 `run.sh`：

```bash
chmod 755 run.sh
./run.sh
```

Nginx 反代到 `127.0.0.1:8000` 即可，建议开启 HTTPS。若用宝塔 Node 项目，启动命令选 `node server.js`，项目端口填 `8000`，并确保运行用户对 `data/` 有写权限。

### Docker

```dockerfile
FROM node:22-alpine
WORKDIR /app
COPY . .
ENV PORT=8000
EXPOSE 8000
CMD ["node", "server.js"]
```

SQLite 模式需把 `/app/data` 挂载为持久卷：

```bash
docker run -d -p 8000:8000 -v fc-data:/app/data friendcircle
```

### 托管平台（Railway / Render / Fly / Zeabur 等）

- 启动命令：`node server.js`（或 `npm start`）
- 平台文件系统通常是临时的：要么挂载持久卷，要么配置远端存储
- 纯 Serverless 平台（Vercel 函数、Workers 等）不适合本项目

## 环境变量

| 变量 | 说明 |
| --- | --- |
| `PORT` | 监听端口，默认 `8000` |
| `ADMIN_PASSWORD` | 可选，显式覆盖管理员密码；不设置时以安装页填写为准 |
| `FC_STORAGE_TYPE` | `sqlite` / `mysql` / `postgres` / `supabase` |
| `DATABASE_URL` | MySQL 或 PostgreSQL 连接串，设置后可省略分项变量 |
| `MYSQL_HOST` / `MYSQL_PORT` / `MYSQL_DATABASE` / `MYSQL_USER` / `MYSQL_PASSWORD` | MySQL / MariaDB |
| `PGHOST` / `PGPORT` / `PGDATABASE` / `PGUSER` / `PGPASSWORD` | PostgreSQL |
| `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` | Supabase |
| `FC_DB_SSL` / `DB_SSL` | MySQL / PostgreSQL 是否启用 TLS |
| `DOUYIN_COOKIE` | 抖音解析 Cookie（可选） |

`.env.local` 只会在通过 `run.sh` 启动时加载；`npm start` / `node server.js` 不会自动读取。

## 数据存储

- 默认：本地 SQLite，数据库文件 `data/data.db`（Node 22.5+）
- 可选：MySQL / MariaDB、PostgreSQL、Supabase
- 首次连接远端存储会自动创建 `fc_*` 分表；Supabase 需先在 SQL Editor 建表，表结构与安装页提示一致
- 安装或首次从环境变量连接成功后，会在 `data/storage.json` 写入存储配置，重启时按「环境变量 → `storage.json` → SQLite」顺序恢复
- `storage.json` 含数据库密码，权限应为 `600`，不要提交到仓库或放入公开目录
- 后台「站点设置 → 数据存储」可查看当前生效的存储类型、配置来源与连接状态

## 数据库结构

当前为关系型分表结构（schema 版本 `1`，记录在 `fc_meta.schema_version`），SQLite / MySQL / PostgreSQL / Supabase 使用同一套表名与字段语义。业务实体整体以 JSON 文本存入 `data` 列，启动时读取并还原为内存数据，因此表结构稳定、字段演进不需要改表。

### 数据表

所有表统一使用 `fc_` 前缀，共 8 张：

| 表名 | 主键 | 字段 | 说明 |
| --- | --- | --- | --- |
| `fc_meta` | `k` | `k`, `v` | 键值元数据：安装状态、计数、会话、限流、存储配置等 |
| `fc_settings` | `k` | `k`, `v` | 站点设置，固定使用 `k='site'` |
| `fc_users` | `uid` | `uid`, `username`, `mail`, `data` | 用户账号，`data` 为用户 JSON |
| `fc_posts` | `cid` | `cid`, `created`, `updated`, `data` | 动态，`data` 为动态 JSON |
| `fc_comments` | `coid` | `coid`, `cid`, `created`, `data` | 评论，`cid` 关联动态，`data` 为评论 JSON |
| `fc_pages` | `slug` | `slug`, `data` | 独立页面，`data` 为页面 JSON |
| `fc_likes` | `cid` | `cid`, `n` | 动态点赞数，`cid` 关联动态 |
| `fc_visits` | `day` | `day`, `data` | 按日访问统计，`data` 为当日统计 JSON |

索引：`fc_posts_created`（`fc_posts.created`）、`fc_comments_cid`（`fc_comments.cid`）。

### `fc_meta` 键

| 键 | 内容 |
| --- | --- |
| `schema_version` | 结构版本，当前固定为 `1`；不匹配时不会加载旧数据 |
| `installed` | 是否已安装，`1` / `0` |
| `nextUid` | 下一个用户 ID |
| `counterTotal` | 总访问量 |
| `likeVoters` | 点赞记录（JSON） |
| `sessions` | 登录会话（JSON） |
| `anonymousCsrf` | 匿名访客 CSRF 令牌（JSON） |
| `rateBuckets` | 接口限流桶（JSON） |
| `secret` | 会话签名密钥 |
| `adminEnvHash` | 环境变量管理员密码的哈希 |
| `storage` | 当前存储配置（JSON） |

### 各数据库类型差异

| 数据库 | 建表方式 | 字段类型 |
| --- | --- | --- |
| SQLite | 启动时自动执行 DDL | `TEXT` / `INTEGER` |
| MySQL / MariaDB | 启动时自动执行 DDL | `VARCHAR(191)` / `LONGTEXT` / `INT` / `BIGINT`，`utf8mb4` |
| PostgreSQL | 启动时自动执行 DDL | `text` / `integer` / `bigint` |
| Supabase | 需预先在 SQL Editor 建表 | 与 PostgreSQL 一致，通过 REST 接口读写 `fc_*` 表 |

Supabase 不会自动建表，安装前需先创建上述 8 张表；其余三种存储首次连接时自动补建。升级到不兼容的新结构时，`schema_version` 会递增，旧表数据不会被自动迁移。

## 静态资源说明

- **本地图片**：`public/assets/img/` 提供默认头像、封面、favicon 与登录背景，缺失时页面有内联 SVG 或渐变回退
- **第三方库**：artplayer、aplayer、Prism、blueimp-md5、hls.js 走 `registry.npmmirror.com`；dash.js 走 `cdn.bootcdn.net`
- `public/assets/lib/` 是本地离线备份，页面默认不引用；如需完全离线，可把 CDN 地址改回 `/assets/lib/...`
- 浏览器需能访问上述 CDN；若网络受限，请改用本地备用库

## 常见问题

**安装后数据会不会丢？**
Node 22.5+ 且使用本地 SQLite 时，`data/` 目录需持久保存（容器要挂卷）。若重启后回到安装页，检查 `data/storage.json` 是否存在、权限是否可读，以及环境变量配置是否完整。

**MySQL 报 `caching_sha2_password` / RSA 公钥错误？**
MySQL 8 在非 TLS 连接下需要获取公钥。项目默认允许该行为；也可在安装页勾选「启用 TLS」，或为数据库账号改用 `mysql_native_password`。

**视频采集提示请求超时？**
先确认服务器能否直接访问采集 API：
```bash
curl -4 -m 10 '<采集API地址>&ac=detail&wd=test&pg=1'
```
服务器出站受限时，需要换一个可达的 API 或配置代理，与站点是否 HTTPS 无关。

**B 站 1080P 不生效？**
需要在后台「站点设置」填写 B 站解析 Cookie（`SESSDATA` 等）；无 Cookie 时只能拿到低清晰度。

**B 站分集怎么插入？**
使用带 `p` 参数的链接，例如 `https://www.bilibili.com/video/BV1xx411c7de?p=2`；`[Video]` 与 `[play]` 都会保留该分集。

**MySQL / PostgreSQL 报驱动缺失？**
在项目目录执行 `npm i mysql2` 或 `npm i pg`。

**后台密码忘了怎么办？**
可在启动环境中显式设置 `ADMIN_PASSWORD` 后重启，会覆盖管理员密码；也可直接修改数据库中的管理员记录。

## 安全建议

- 安装时设置强管理密码，不要使用默认或弱密码
- `data/` 目录不要暴露到 Web，建议权限 `700`，`storage.json` 权限 `600`
- 数据库账号使用最小权限，并限制为 `localhost` / `127.0.0.1`
- 生产环境建议放在 Nginx 反向代理之后并启用 HTTPS

## 版本

当前版本 `2.0.0`，与安装页、后台页脚显示的 `BUILD` 一致。
