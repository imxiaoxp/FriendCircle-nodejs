# FriendCircle Node

FriendCircle 动态版的后端与后台使用原生 Node.js 实现，零前端构建，前后端同页输出动态流。源码按模块拆分，构建时打包为单个 `dist/server.js`；构建产物位于 `dist/` 目录，部署时只需上传该目录下的全部文件。

当前版本：`2.1.0`

## 功能

- 动态发布、编辑、删除，支持 Markdown、HTML 与 `[Music]`、`[Video]`、`[play]` 短代码；`[Music]` 支持音频直链与 Meting API
- 评论、回复、评论审核、点赞、访问统计
- 注册、登录、找回密码、图形验证码、邮箱验证码
- 站点设置：站名、昵称、签名、LOGO、封面、头像、暗色模式、BGM、友链等
- 邮件提醒：新评论通知作者、回复通知被回复者、SMTP 测试邮件
- RSS（`/feed.xml`）、站点 LOGO、编辑器表情与九宫格灯箱
- B 站视频解析（可选 Cookie，用于 1080P MPD 音视频）
- 内置 Meting API（网易云音乐）：分享链接转本站 API 地址 / `[Music]` 短代码，不依赖第三方节点
- 视频采集（默认关闭，后台手动开启并填写采集 API）
- 关系型分表存储：SQLite / MySQL / PostgreSQL / Supabase

## 环境要求

- Node.js 22.5 及以上（默认 SQLite 依赖内置 `node:sqlite`；`package.json` 要求 `>=22.5`）
- 若改用 MySQL / PostgreSQL / Supabase，Node.js 20 也可运行，但需自行确认环境与依赖
- MySQL 需要自行安装驱动：`npm i mysql2`
- PostgreSQL 需要自行安装驱动：`npm i pg`
- Supabase 使用 REST 接口，无需额外驱动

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
# 进入项目
cd friendcircle-node-app

# 安装依赖（零声明依赖；MySQL / PostgreSQL 驱动按需安装）
npm install
npm i mysql2      # 仅 MySQL 需要额外安装
npm i pg          # 仅 PostgreSQL 需要额外安装

# 启动
node server.js
# 或使用 run.sh（会加载同目录 .env.local）
./run.sh
```

默认监听 `8000` 端口。首次访问会进入安装页，填写站点信息、管理员账号和存储方式。

### 安装页说明

- SQLite：数据保存在 `data/data.db`，无需额外配置
- MySQL / PostgreSQL：填写主机、端口、用户名、密码、数据库名
- 勾选“启用 TLS”后连接使用加密传输
- Supabase：填写项目 URL 与 Service Role Key，并先在 Supabase SQL Editor 执行 `supabase-schema.sql`
- 安装时会检测目标存储中是否已有站点数据，避免误覆盖

## 存储配置

应用会把安装时选择的存储配置写入 `data/storage.json`，重启后自动恢复。存储选择优先级：

```text
环境变量 > data/storage.json > 本地 SQLite
```

`data/storage.json` 示例：

```json
{
  "type": "mysql",
  "host": "127.0.0.1",
  "port": 3306,
  "user": "node",
  "password": "数据库密码",
  "database": "node",
  "ssl": false
}
```

该文件包含数据库密码，请勿提交或泄露。

### 环境变量

在 `run.sh` 同目录创建 `.env.local`（已被 `.gitignore` 忽略），或使用 systemd / Docker 注入：

```sh
PORT=8000
ADMIN_PASSWORD=后台环境密码

FC_STORAGE_TYPE=mysql
MYSQL_HOST=127.0.0.1
MYSQL_PORT=3306
MYSQL_USER=node
MYSQL_PASSWORD=数据库密码
MYSQL_DATABASE=node
FC_DB_SSL=0

DOUYIN_COOKIE=
```

其他支持的变量：

- PostgreSQL：`PGHOST`、`PGPORT`、`PGUSER`、`PGPASSWORD`、`PGDATABASE`；也兼容 `POSTGRES_HOST`、`POSTGRES_PORT`、`POSTGRES_USER`、`POSTGRES_PASSWORD`、`POSTGRES_DB`
- Supabase：`SUPABASE_URL`、`SUPABASE_SERVICE_ROLE_KEY`
- 连接串：`DATABASE_URL` / `FC_DATABASE_URL`（自动识别 MySQL / PostgreSQL）
- 类型：`FC_STORAGE_TYPE=sqlite|mysql|postgres|supabase`
- 反向代理：`FC_TRUST_PROXY=127.0.0.1,10.0.0.0/8`（逗号分隔的可信代理 IP/CIDR）。默认不信任 `X-Forwarded-For`；仅在请求来自列出的代理时才用该头识别访客 IP，用于访问统计与限流去重。

注意：直接用 `node server.js` 启动不会自动读取 `.env.local`。可执行：

```sh
node --env-file=.env.local server.js
```

### 数据表

关系型分表共 8 张：

```text
fc_meta  fc_settings  fc_users  fc_posts
fc_comments  fc_pages  fc_likes  fc_visits
```

MySQL / PostgreSQL 首次连接时会自动建表；Supabase 通过 REST 接口读写，不会自动建表，必须先在 Supabase SQL Editor 执行 `supabase-schema.sql`。

## 构建与部署

```sh
./build.sh
```

产物：

```text
dist/
  server.js      打包后的单文件服务
  run.sh
  package.json
  public/
```

启动：

```sh
cd dist
./run.sh
```

注意事项：

- `build.sh` 只清理 `dist/` 下的构建产物（server.js、public 等），会保留 `dist/data/`（SQLite 与 storage.json）；其他自定义文件请勿放在 `dist/` 根目录
- `dist` 模式的数据目录是 `dist/data/`，`storage.json` 应放在 `dist/data/storage.json`
- 使用 MySQL / PostgreSQL 时，`dist` 目录同样需要能加载驱动，可在 `dist` 内执行 `npm i mysql2` 或 `npm i pg`
- `run.sh` 会读取同目录的 `.env.local`，`dist` 部署需在 `dist/.env.local` 另建

## 站点设置

后台“站点设置”分为四块，各自独立保存：

1. 站点设置：LOGO、站名、默认显示昵称、签名、封面、头像、暗色模式、评论条数、注册、BGM、登录背景、友链、访问统计
2. 视频与采集：B 站解析 Cookie、视频采集开关、采集 API、解析地址
3. 邮件提醒：SMTP 配置、提醒开关、人机验证、发送测试邮件
4. 存储信息：当前存储类型与数据表状态

个性签名为空时，前台显示“这家伙很懒，什么都没有留下。”，但数据库仍保持空值。

## 视频采集

- 默认关闭，采集 API 默认为空
- 在“站点设置 → 视频与采集”中开启并填写 API
- 编辑器出现“视频采集”面板，搜索、分页、选择平台后插入 `[play]` 短代码，并追加 `## 简介`
- 采集请求由服务器发起，服务器必须能访问所填 API
- 解析地址会原样拼接到播放地址前，不做 URL 编码

采集逻辑与 Typecho `VideoCollectorData` 插件一致，均使用苹果CMS风格的 `ac=detail&wd=&pg=` 接口。

## 音乐（Meting）

- 本项目内置 Meting API：`GET /meting/api?server=<平台>&type=<类型>&id=<ID>`，直接读取音乐平台公开接口，不依赖第三方 Meting 节点
- `server` 支持 `netease`（网易云）、`tencent`（QQ 音乐）、`kuwo`（酷我）；`type` 支持 `song`、`playlist`、`album`、`artist`、`url`、`pic`、`lrc`
- `type=url` / `type=pic` 返回 302 跳转到实际音频/封面；`type=lrc` 返回歌词文本；其余类型返回 APlayer `data-api` 可直接消费的 JSON 数组，其中 `url` / `pic` / `lrc` 均补全为带站点域名的绝对地址（已是绝对地址的封面原样保留）
- 解析页 `/tools` 用一个输入框处理：B 站视频、抖音视频分享链接（自动净化文案文字）解析，西瓜资源 / 飞凡资源 / 电影天堂资源 m3u8 去广告，网易云 / QQ 音乐 / 酷我 Meting API 解析
- 后台编辑器的“插入音乐”按钮直接插入 `[Music url="" title="" author="" pic=""]`，光标定位在 `url` 引号内；选中链接时把链接填入 `url`
- `[Music url="..."]` 会按 `url` 值自动判断：是 Meting 链接（本站 API 地址、音乐平台分享链接、`netease/song/123` 这类标识）则按 Meting 播放器渲染；是普通音频直链则按原样渲染，并保留 `title`/`author`/`pic`
- 等价短代码写法（渲染结果相同）：

```text
[Music url="/meting/api?server=netease&type=song&id=591321" title="" author="" pic=""]
[Music url="https://music.163.com/#/song?id=591321" title="" author="" pic=""]
[Music url="netease/song/591321" title="" author="" pic=""]
[Music]/meting/api?server=netease&type=song&id=591321[/Music]
[Music]https://music.163.com/#/song?id=591321[/Music]
[Music server="netease" type="song" id="591321"]
[meting server="netease" type="playlist" id="2619366284"]
```

- 普通音频直链写法：`[Music url="https://example.com/a.mp3" title="歌名" author="歌手" pic="封面地址"]`

- 歌单 `type=playlist` 在网易云、QQ 音乐、酷我可正常返回

- QQ 音乐 vkey 请求的 `songtype` 必须是数字（字符串会返回 `code 10006`），并携带匿名 `comm` 信封；会员/版权歌曲仍可能无播放地址

- 酷我歌单/专辑/歌手列表改走 `wapi.kuwo.cn`，无需 `kw_token`/`csrf`，规避 `www.kuwo.cn` 的服务器 IP 风控；按每页 100 首翻页拼接完整列表；播放地址优先走 `wapi.kuwo.cn/api/v1/www/music/playUrl`，付费/版权歌曲会明确报错，不再返回“仅在酷我音乐手机端最新版可播放”的 181KB 提示音频；百度、虾米链接可被解析页识别，但 API 暂不支持

- QQ 音乐播放直链需要上游 vkey，部分服务器 IP、版权歌曲或会员歌曲会返回 502 提示，此时可换用网易云源

- 歌曲直链带时效签名，因此由浏览器实时请求本站 API，不固化进正文；上游请求仅指向固定域名，不接受用户传入的任意 URL

## 邮件提醒

- 支持 SSL（常用 465）、STARTTLS（常用 587）、不加密（常用 25）
- 开启邮件功能后，注册与找回密码使用邮箱验证码
- 可开启图形验证码，降低 SMTP 账号风控风险
- 保存配置后可在同一页面发送测试邮件

## 前端资源

前端库通过国内 CDN 加载：

- npmmirror：APlayer、ArtPlayer、Prism、blueimp-md5、hls.js
- BootCDN：dash.js（npmmirror 对该包文件有限制）
- Prism 语言组件由 autoloader 按需加载

`public/assets/lib/` 保留了对应本地文件作为离线备份，但当前不会自动回退到本地。离线部署需要另行修改引用。

## 常见问题

### 启动提示 `node: not found`

服务器没有安装 Node 或不在 PATH 中。宝塔环境可使用其 Node 路径，或安装 Node 20：

```sh
curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
apt install -y nodejs
node -v
```

### 重启后回到安装页

通常是远程存储配置没有本地记录，或远程存储连接失败。检查运行目录下是否存在 `data/storage.json`（`dist` 模式为 `dist/data/storage.json`），或通过环境变量提供存储配置。若使用 PostgreSQL，还要确认 `pg` 驱动已随部署安装（`npm ls pg`）、没有 SSL 冲突，并查看启动日志中的 `关系型分表初始化失败` 提示。数据仍在原数据库中，不要重新安装覆盖。

### MySQL 报 `caching_sha2_password` 错误

服务器使用 MySQL 8 默认认证方式。安装时勾选“启用 TLS”，或确保连接来自可信内网；也可将用户改为 `mysql_native_password`。

### 视频采集请求超时

先在服务器上验证 API 是否可达：

```sh
curl -m 10 '采集API地址&ac=detail&wd=test&pg=1'
```

服务器无法访问该 API 时，采集不会成功，与站点是否 HTTPS 无关。可更换服务器可访问的接口，或为服务器配置出站代理。

### 重新构建后 SQLite 数据丢失

当前 `build.sh` 会保留 `dist/data/`，正常重新构建不会丢失 SQLite 数据（`data/data.db`）与存储配置（`data/storage.json`）。以下情况仍可能导致数据丢失，请注意：

- 手动删除了 `dist/` 或 `dist/data/`（例如 `rm -rf dist`）——这是最常见的原因
- 重新部署时只上传了新的构建产物，没有带上原有的 `dist/data/` 目录
- 升级前运行过旧版 `build.sh`（旧版会删除整个 `dist/`）

建议：重新构建或部署前先备份 `dist/data/`。需要迁移数据目录时，务必把 `data.db`、`data.db-wal`、`data.db-shm` 和 `storage.json` 一起复制。若使用 MySQL / PostgreSQL / Supabase，数据不在 `dist/` 内，不受构建影响。

## 安全建议

- 首次安装时设置强管理密码，不要使用简单密码
- 不要提交 `.env.local`、`data/`、`storage.json`
- 数据库、Supabase Service Role Key 仅保存在服务端
- 公网部署建议启用 HTTPS，并限制后台访问来源
- 定期备份数据库与 `data/` 目录
