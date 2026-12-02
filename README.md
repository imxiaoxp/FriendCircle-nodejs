# FriendCircle · 超级精简版

零依赖的单文件 Node.js 博客（朋友圈式信息流），支持九宫格图片、点赞/评论、搜索、归档、RSS、访问统计与密码保护后台；博客正文插入的 B 站视频可走 1080P DASH 直连播放。

本目录是「超级精简版」：不打包图片资源、静态库全部走国内 CDN、源码已压缩（代码体积合计：271.8 KB，278,348 字节）。

## 目录结构

```
.
├─ server.js              服务端（已压缩）
└─ public/
   ├─ app.min.js          前端脚本（已压缩）
   ├─ style.min.css       前端样式（已压缩）
   └─ OwO.json            表情数据（已压缩）
```

运行时会在同级目录自动创建 `data/` 存放 SQLite 数据库（Node 22.5+）。

## 代码体积

| 文件 | 大小 |
| --- | --- |
| server.js | 155.2 KB（158,917 字节） |
| public/app.min.js | 49.3 KB（50,518 字节） |
| public/style.min.css | 38.7 KB（39,596 字节） |
| public/OwO.json | 28.6 KB（29,317 字节） |
| **合计** | **271.8 KB（278,348 字节）** |

不含 README、.gitignore；全部为已压缩的源码与数据文件。


## 环境要求

- Node.js **22.5+**（本地 SQLite 依赖 `node:sqlite`）
- Node 20 也能运行，但本地持久化会被停用，必须使用远端存储
- 无需 `npm install`；仅在使用 MySQL / PostgreSQL 时需安装对应驱动

## 快速开始

```bash
PORT=8000 node server.js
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

- 启动命令：`node server.js`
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

- **图片**：默认不引用任何本地图片，LOGO/头像/图标为内联 SVG，封面使用 CSS 渐变，无额外图片请求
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
