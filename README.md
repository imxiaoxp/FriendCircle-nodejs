# FriendCircle · 超级精简版

零依赖的单文件 Node.js 博客（朋友圈式信息流），支持九宫格图片、点赞/评论、搜索、归档、RSS、访问统计与密码保护后台；博客正文插入的 B 站视频可走 1080P DASH 直连播放。

本目录是「超级精简版」：不打包图片资源、静态库全部走国内 CDN、源码已压缩；附带最小化 `package.json`，部分要求项目清单的托管平台可直接用 `npm start` 启动。

## 功能特性

### 内容与展示

- 朋友圈式时间线：卡片流展示动态，支持九宫格图片、单图、视频与自定义封面
- 动态详情页 `/post/:cid/`，支持独立链接分享
- 正文支持 Markdown、HTML 与短代码
- 代码块高亮（Prism）：行号、一键复制
- 表情面板（OwO），文章与评论均可使用
- 媒体短代码：`[Music]`（APlayer 音乐）、`[Video]`（视频）、`[play]`（播放器）
- 全站搜索、归档页、分页浏览
- RSS 订阅 `/feed.xml`
- 深色 / 浅色主题切换，记住访客选择
- 图片灯箱查看、封面渐变回退
- 站点个性化：标题、昵称、签名、头像、LOGO、封面、背景音乐、友链

### 互动与账号

- 点赞、内联评论、评论回复（AJAX 提交，无需跳转）
- 多用户体系：管理员管理全部内容，普通账号只管理自己的动态
- 注册开关可配置（`/admin/register`）
- 邮件提醒（SMTP）：动态收到评论、评论被回复时邮件通知；注册与找回密码使用邮箱验证码，获取验证码可选图形人机验证
- 兼容接口 `/forget.php`：一键清除浏览器记住的评论昵称、邮箱与网址（沿用 Typecho 的 Cookie 命名，由 Node 处理，非 PHP 文件）
- 访问统计：今日 / 昨日 / 总计，可设置显示位置与刷新间隔

### 后台管理

- 密码保护后台，安装向导 `/install` 完成初始化
- 动态管理：新增、编辑、删除
- 评论管理：审核、编辑、删除
- 用户管理：新增、修改、删除，角色区分
- 站点设置：站点信息、头像、LOGO、封面、BGM、友链、B 站解析 Cookie、评论显示条数、注册与统计开关
- 账号资料与密码修改
- 数据存储状态展示：当前存储类型、配置来源与连接状态

### 媒体解析

- 工具页 `/tools`：B 站、抖音解析，以及西瓜、飞凡、电影天堂等资源的 m3u8 去广告功能
- 博客正文插入 B 站视频后自动生成 DASH 清单（1080P 画面 + 音频），优先使用免 Referer 的 `mcdn` 直连地址，媒体流量不经过服务器
- B 站短链 `/b/BV号` 直接 302 到 720P mp4，适合轻量嵌入

### 技术特点

- 零依赖、单文件服务端（`server.js`），仅需 Node.js
- 安装时可选本地 SQLite 或 Upstash / Redis / MySQL / PostgreSQL / Supabase
- 前端无本地图片依赖，第三方库全部走国内 CDN
- 源码经压缩，服务端、前端、数据与配置文件合计约 298.7 KB

## 目录结构

```
.
├─ server.js              服务端（已压缩）
├─ package.json           零依赖启动声明（engines >=20）
└─ public/
   ├─ app.min.js          前端脚本（已压缩）
   ├─ style.min.css       前端样式（已压缩）
   └─ OwO.json            表情数据（已压缩）
```

运行时会在同级目录自动创建 `data/` 存放 SQLite 数据库（Node 22.5+）。

## 代码体积

| 文件 | 大小 |
| --- | --- |
| server.js | 181.5 KB（185,876 字节） |
| public/app.min.js | 49.6 KB（50,819 字节） |
| public/style.min.css | 38.7 KB（39,596 字节） |
| public/OwO.json | 28.6 KB（29,317 字节） |
| package.json | 0.3 KB（269 字节） |
| **合计** | **298.7 KB（305,877 字节）** |

不含 README、.gitignore；全部为项目运行所需的源码、数据与配置文件。


## 环境要求

- Node.js **22.5+**（本地 SQLite 依赖 `node:sqlite`）
- Node 20 也能运行，但本地持久化会被停用，必须使用远端存储
- 自带 `package.json`（`engines.node >= 20`，`npm start` 即 `node server.js`）；无需 `npm install`，仅在使用 MySQL / PostgreSQL 时需安装对应驱动

## 快速开始

```bash
PORT=8000 node server.js
# 或
PORT=8000 npm start
```

打开 `http://<主机>:8000/install`，填写站点名称、管理员账号/密码，选择存储方式并提交即可。

## 部署

### VPS / 宝塔 / 通用主机

```bash
# 建议用 pm2 或 systemd 守护
pm2 start server.js --name friendcircle
```

Nginx 反代到 `127.0.0.1:8000` 即可，注意开启 HTTPS。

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
- 平台文件系统通常是临时的：要么挂载持久卷，要么在安装页/环境变量里配置远端存储
- 纯 Serverless 平台（Vercel 函数、Workers 等）不适合本项目

## 环境变量

| 变量 | 说明 |
| --- | --- |
| `PORT` | 监听端口，默认 `8000` |
| `ADMIN_PASSWORD` | 初始管理员密码（也可在安装页设置） |
| `FC_STORAGE_TYPE` | `sqlite` / `upstash` / `redis` / `mysql` / `postgres` / `supabase` |
| `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` | Upstash REST |
| `REDIS_URL`、`REDIS_HOST` | Redis |
| `DATABASE_URL` 或 `PGHOST` / `PGDATABASE` / `PGUSER` / `PGPASSWORD` | PostgreSQL |
| `MYSQL_HOST` / `MYSQL_DATABASE` / `MYSQL_USER` / `MYSQL_PASSWORD` | MySQL / MariaDB |
| `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` | Supabase |
| `FC_KV_TABLE` / `FC_DB_SSL` | 数据表名 / 是否启用 SSL |
| `DOUYIN_COOKIE` | 抖音解析 Cookie（可选） |

## 数据存储

- 默认：本地 SQLite，`data/data.db`
- 可选：Upstash、Redis、MySQL、PostgreSQL、Supabase（安装页或环境变量配置）
- 后台「站点设置 → 数据存储」可查看当前生效的存储类型、配置来源与连接状态

## 静态资源说明

- **图片**：默认不引用任何本地图片，LOGO/头像/图标为内联 SVG，封面使用 CSS 渐变，无额外图片请求；可在后台「站点设置 → 站点 LOGO 地址」填写自定义 LOGO（同时用于页面图标、登录页与后台顶栏），留空则使用默认内联 SVG
- **第三方库**：artplayer、aplayer、Prism、blueimp-md5、hls.js 走 `registry.npmmirror.com`；dash.js 走 `cdn.bootcdn.net`
- 浏览器需能访问上述 CDN；若网络受限，可自行下载库文件并改回本地路径

## 常见问题

**安装后数据会不会丢？**
Node 22.5+ 且使用本地 SQLite 时，`data/` 目录需持久保存（容器要挂卷）；Node 20 或临时文件系统请改用远端存储。

**`/assets/img/favicon.png` 返回 404？**
精简版已删除该目录且页面不再引用，404 属正常现象，无影响。

**B 站 1080P 不生效？**
需要在后台「站点设置」填写 B 站解析 Cookie（`SESSDATA` 等）；无 Cookie 时只能拿到低清晰度。

**MySQL / PostgreSQL 报驱动缺失？**
在项目目录执行 `npm i mysql2` 或 `npm i pg`。

## 版本

构建版本见安装页 / 后台页脚（`server.js` 中的 `BUILD`）。
