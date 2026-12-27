'use strict';
/* 由 tools/build.js 打包生成，请勿直接修改 */
(function () {
const __modules = {
"server.js": function (module, exports, require) {
'use strict';

/**
 * FriendCircle 动态版 —— 零依赖 Node.js 服务入口
 * 业务模块位于 src/，构建时由 tools/build.js 打包为单文件 dist/server.js。
 */

const http = require('node:http');
const { PORT, DATA_DB } = require('./src/config');
const { bootStorage, getStorage, getStorageNote } = require('./src/storage');
const { syncEnvPassword } = require('./src/state');
const { handleRequest } = require('./src/router');

const server = http.createServer(handleRequest);

bootStorage()
  .then(function () {
    syncEnvPassword();
  })
  .catch(function (e) {
    console.error('持久化初始化失败:', e && e.message ? e.message : e);
  })
  .then(function () {
    server.listen(PORT, '0.0.0.0', function () {
      console.log('FriendCircle node app listening on ' + PORT);
      const st = getStorage() || { type: 'sqlite' };
      if (st.type === 'sqlite') {
        console.log('storage: 本地 SQLite (' + DATA_DB + ')');
      } else {
        const target = [st.host || st.url || '', st.port ? ':' + st.port : '', st.database ? '/' + st.database : ''].join('');
        console.log('storage: ' + st.type + (target ? ' (' + target + ')' : ''));
      }
      const note = getStorageNote();
      if (note) console.log('storage status: ' + note);
    });
  });

},
"src/config.js": function (module, exports, require) {
'use strict';

const fs = require('node:fs');
const path = require('node:path');

/* 源码模式（src/config.js）取项目根目录；打包后（dist/server.js）取产物目录 */
const ROOT = path.basename(__dirname) === 'src' ? path.join(__dirname, '..') : __dirname;
const PUBLIC = path.join(ROOT, 'public');
const DATA_DIR = path.join(ROOT, 'data');
const DATA_DB = path.join(DATA_DIR, 'data.db');
const PORT = Number(process.env.PORT || 8000);
const PAGE_SIZE = 4;
const ENV_PASSWORD = process.env.ADMIN_PASSWORD || '';
const BUILD = '2.3.2';
const APP_VER = (() => {
  try { return String(Math.floor(fs.statSync(path.join(PUBLIC, 'app.js')).mtimeMs)); } catch (e) { return '1'; }
})();
const STYLE_VER = (() => {
  try { return String(Math.floor(fs.statSync(path.join(PUBLIC, 'style.css')).mtimeMs)); } catch (e) { return '1'; }
})();

module.exports = {
  ROOT,
  PUBLIC,
  DATA_DIR,
  DATA_DB,
  PORT,
  PAGE_SIZE,
  ENV_PASSWORD,
  BUILD,
  APP_VER,
  STYLE_VER
};

},
"src/storage/index.js": function (module, exports, require) {
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { DATA_DIR } = require('../config');
const { state, replaceState, setPersister } = require('../state');
const { relSnap, relBuildMaps, relApplySnap } = require('./model');
const { openDb, relDdl, relLoad, relWrite, isDbUnavailable } = require('./sqlite');
const mysql = require('./mysql');
const postgres = require('./postgres');
const supabase = require('./supabase');
const { supabaseError, supabaseRequest } = require('./net');

const STORAGE_TYPES = ['sqlite', 'mysql', 'postgres', 'supabase'];

let storageCfg = { type: 'sqlite' };
let storageNote = '';
let storageReady = false;
let booted = false;
let remoteBootFailed = false;
let timer = null;
let pushing = false;
/* 版本号：pending 记录最新待写状态，flushed 记录最后一次成功写入的版本。
   写入期间产生的新版本不会被误清，失败后按退避重试。 */
let pending = 0;
let flushed = 0;
let retryTimer = null;
let retryDelay = 0;

function getStorage() {
  return storageCfg;
}

function getStorageNote() {
  return storageNote;
}

function getStorageReady() {
  return storageReady;
}

/* 远程存储暂时不可用时为 true：此时禁止展示安装页或写入空状态 */
function isRemoteBootFailed() {
  return remoteBootFailed;
}

/* 归一化存储配置；缺少必要字段返回 null */
function cleanStorage(raw) {
  const st = raw || {};
  const type = String(st.type || '').toLowerCase();
  if (STORAGE_TYPES.indexOf(type) === -1) return { type: 'sqlite' };
  if (type === 'sqlite') return { type: 'sqlite' };
  if (type === 'mysql' || type === 'postgres') {
    const host = String(st.host || '').trim();
    const database = String(st.database || '').trim();
    if (!host || !database) return null;
    return {
      type: type,
      host: host,
      port: Number(st.port) || (type === 'mysql' ? 3306 : 5432),
      user: String(st.user || st.username || '').trim(),
      password: String(st.password || ''),
      database: database,
      ssl: !!st.ssl
    };
  }
  const url = String(st.url || '').trim().replace(/\/+$/, '');
  const token = String(st.token || '').trim();
  if (!url || !token) return null;
  return { type: 'supabase', url: url, token: token };
}

function envStr(name) {
  const v = process.env[name];
  return v == null ? '' : String(v).trim();
}

function envFlag(name) {
  const v = envStr(name).toLowerCase();
  return v === '1' || v === 'true' || v === 'yes' || v === 'on';
}

function pickEnv(names) {
  for (let i = 0; i < names.length; i += 1) {
    const v = envStr(names[i]);
    if (v) return v;
  }
  return '';
}

/* 解析 postgres:// / mysql:// 连接串为存储字段 */
function dbUrlRaw(raw) {
  let u;
  try { u = new URL(raw); } catch (e) { return null; }
  const scheme = u.protocol.replace(':', '').toLowerCase();
  let type = '';
  if (scheme === 'postgres' || scheme === 'postgresql') type = 'postgres';
  else if (scheme === 'mysql' || scheme === 'mariadb') type = 'mysql';
  if (!type) return null;
  const ssl = /require|verify/i.test(String(u.searchParams.get('sslmode') || ''))
    || /^(1|true|yes)$/i.test(String(u.searchParams.get('ssl') || ''));
  return {
    type: type,
    host: u.hostname,
    port: u.port || (type === 'mysql' ? 3306 : 5432),
    user: decodeURIComponent(u.username || ''),
    password: decodeURIComponent(u.password || ''),
    database: decodeURIComponent((u.pathname || '').replace(/^\/+/, '')),
    ssl: ssl
  };
}

/* 从环境变量构建存储配置；没有可用配置时返回 null */
function storageFromEnv() {
  const sslFlag = envFlag('FC_DB_SSL') || envFlag('DB_SSL');
  const supaUrl = pickEnv(['SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_URL', 'FC_SUPABASE_URL']);
  const supaKey = pickEnv(['SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SERVICE_KEY', 'SUPABASE_SECRET_KEY', 'SUPABASE_KEY', 'SUPABASE_ANON_KEY', 'FC_SUPABASE_KEY']);
  const dbUrl = pickEnv(['DATABASE_URL', 'FC_DATABASE_URL']);

  let type = envStr('FC_STORAGE_TYPE').toLowerCase();
  if (!type) {
    if (supaUrl && supaKey) type = 'supabase';
    else if (/^postgres(ql)?:\/\//i.test(dbUrl)) type = 'postgres';
    else if (/^(mysql|mariadb):\/\//i.test(dbUrl)) type = 'mysql';
    else if ((envStr('PGHOST') || envStr('POSTGRES_HOST')) && (envStr('PGDATABASE') || envStr('POSTGRES_DB'))) type = 'postgres';
    else if (envStr('MYSQL_HOST') && envStr('MYSQL_DATABASE')) type = 'mysql';
  }
  if (!type || type === 'sqlite') return null;

  let raw = null;
  if (type === 'mysql' || type === 'postgres') {
    const isMy = type === 'mysql';
    const parsed = dbUrl ? dbUrlRaw(dbUrl) : null;
    if (parsed && parsed.type === type) raw = parsed;
    if (!raw) {
      const host = pickEnv(isMy ? ['MYSQL_HOST', 'FC_MYSQL_HOST'] : ['PGHOST', 'POSTGRES_HOST', 'FC_PG_HOST']);
      const database = pickEnv(isMy ? ['MYSQL_DATABASE', 'FC_MYSQL_DATABASE'] : ['PGDATABASE', 'POSTGRES_DB', 'FC_PG_DATABASE']);
      if (host && database) {
        raw = {
          type: type,
          host: host,
          port: pickEnv(isMy ? ['MYSQL_PORT', 'FC_MYSQL_PORT'] : ['PGPORT', 'POSTGRES_PORT', 'FC_PG_PORT']) || (isMy ? 3306 : 5432),
          user: pickEnv(isMy ? ['MYSQL_USER', 'FC_MYSQL_USER'] : ['PGUSER', 'POSTGRES_USER', 'FC_PG_USER']),
          password: pickEnv(isMy ? ['MYSQL_PASSWORD', 'FC_MYSQL_PASSWORD'] : ['PGPASSWORD', 'POSTGRES_PASSWORD', 'FC_PG_PASSWORD']),
          database: database,
          ssl: sslFlag
        };
      }
    }
  } else if (type === 'supabase' && supaUrl && supaKey) {
    raw = { type: 'supabase', url: supaUrl, token: supaKey };
  }
  if (!raw) return null;
  if (sslFlag && (raw.type === 'mysql' || raw.type === 'postgres')) raw.ssl = true;
  return cleanStorage(raw);
}

/* 安装配置落盘：重启后据此恢复远程存储连接（data/ 已被 .gitignore 忽略） */
const STORAGE_FILE = path.join(DATA_DIR, 'storage.json');

function saveStorageFile(cfg) {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(STORAGE_FILE, JSON.stringify(cfg, null, 2), { mode: 0o600 });
  } catch (e) {
    console.error('保存存储配置失败:', e.message);
  }
}

function loadStorageFile() {
  try {
    return cleanStorage(JSON.parse(fs.readFileSync(STORAGE_FILE, 'utf8')));
  } catch (e) {
    return null;
  }
}

/* 优先级：环境变量 > 安装时落盘的配置 > 本地 SQLite */
function applyStorageConfig() {
  let cfg = storageFromEnv();
  if (cfg) console.log('存储配置: 已从环境变量读取（' + cfg.type + '）');
  if (!cfg) cfg = loadStorageFile();
  if (!cfg && state.storage) cfg = cleanStorage(state.storage);
  storageCfg = cfg || { type: 'sqlite' };
  return storageCfg;
}

async function storageTest(cfg) {
  try {
    if (!cfg) return { ok: false, message: '存储配置不完整' };
    if (cfg.type === 'sqlite') return { ok: true, message: '本地 SQLite 数据库可用' };
    if (cfg.type === 'mysql') {
      const conn = await mysql.mysqlRelOpen(cfg);
      try { await conn.end(); } catch (e) { /* ignore */ }
      return { ok: true, message: 'MySQL 连接正常' };
    }
    if (cfg.type === 'postgres') {
      const client = await postgres.pgRelOpen(cfg);
      try { await client.end(); } catch (e) { /* ignore */ }
      return { ok: true, message: 'PostgreSQL 连接正常' };
    }
    if (cfg.type === 'supabase') {
      const r = await supabaseRequest(cfg, 'GET', '/fc_meta?select=k&limit=1');
      if (r.status >= 300) return { ok: false, message: supabaseError(r) };
      return { ok: true, message: 'Supabase 连接正常' };
    }
    return { ok: false, message: '未知存储类型' };
  } catch (e) {
    return { ok: false, message: e.message || String(e) };
  }
}

async function relRemoteLoad(cfg) {
  if (cfg.type === 'mysql') return mysql.mysqlRelLoad(cfg);
  if (cfg.type === 'postgres') return postgres.pgRelLoad(cfg);
  if (cfg.type === 'supabase') return supabase.supabaseRelLoad(cfg);
  return null;
}

async function relRemoteWrite(cfg, data) {
  if (cfg.type === 'mysql') return mysql.mysqlRelWrite(cfg, data);
  if (cfg.type === 'postgres') return postgres.pgRelWrite(cfg, data);
  if (cfg.type === 'supabase') return supabase.supabaseRelWrite(cfg, data);
  throw new Error('不支持的关系型存储类型: ' + cfg.type);
}

/* 远端写入防抖：每次变更递增版本，合并为一次差异同步。
   即使正在推送或等待重试，也只记录版本，由本轮结束后补刷。 */
function relQueue() {
  if (!booted) return;
  pending += 1;
  if (storageCfg.type === 'sqlite' || timer || pushing || retryTimer) return;
  timer = setTimeout(function () {
    timer = null;
    relFlush();
  }, 400);
}

async function relFlush() {
  if (!booted || pushing || storageCfg.type === 'sqlite') return;
  if (flushed >= pending) return;
  const target = pending;
  pushing = true;
  try {
    await relRemoteWrite(storageCfg, state);
    flushed = target;
    retryDelay = 0;
    storageNote = '';
  } catch (e) {
    storageNote = '关系型存储写入失败，正在重试：' + (e && e.message ? e.message : e);
    console.error('关系型存储写入失败:', e && e.message ? e.message : e);
    retryDelay = retryDelay ? Math.min(retryDelay * 2, 30000) : 1000;
    if (!retryTimer) {
      retryTimer = setTimeout(function () {
        retryTimer = null;
        relFlush();
      }, retryDelay);
    }
  } finally {
    pushing = false;
  }
  /* 写入期间又产生新版本：本轮完成后立即补刷，避免静默丢失 */
  if (flushed < pending && !timer && !retryTimer) {
    timer = setTimeout(function () {
      timer = null;
      relFlush();
    }, 400);
  }
}

function markSnap() {
  relApplySnap(relBuildMaps(state));
}

function usePersister() {
  setPersister(function (data) {
    if (storageCfg.type === 'sqlite') relWrite(data);
    else relQueue();
  });
}

async function bootStorage() {
  applyStorageConfig();
  if (storageCfg.type === 'sqlite') {
    const conn = openDb();
    if (conn) {
      relDdl(conn);
      const loaded = relLoad();
      if (loaded) {
        replaceState(loaded);
        markSnap();
        console.log('持久化: 本地 SQLite');
      } else {
        console.log('持久化: 本地 SQLite（空白站点，等待安装）');
      }
    } else {
      storageNote = isDbUnavailable() ? '本地 SQLite 不可用（Node 版本过低），仅内存缓存' : '';
    }
    storageReady = true;
    booted = true;
    usePersister();
    return;
  }

  remoteBootFailed = false;
  try {
    /* 开机时数据库可能还没就绪：先重试等待，避免误判为空站点 */
    let loaded = null;
    let lastError = null;
    const maxAttempts = 10;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        loaded = await relRemoteLoad(storageCfg);
        lastError = null;
        break;
      } catch (e) {
        lastError = e;
        console.error('关系型存储连接失败（第 ' + attempt + ' 次）: ' + (e && e.message ? e.message : e));
        if (attempt < maxAttempts) {
          const delay = Math.min(1000 * Math.pow(1.5, attempt - 1), 8000);
          await new Promise(function (resolve) { setTimeout(resolve, delay); });
        }
      }
    }
    if (lastError) throw lastError;
    if (loaded) {
      replaceState(loaded);
      markSnap();
      console.log('持久化: 关系型分表（' + storageCfg.type + '），已从分表恢复');
    } else {
      await relRemoteWrite(storageCfg, state);
      markSnap();
      console.log('持久化: 关系型分表（' + storageCfg.type + '），已初始化');
    }
    saveStorageFile(storageCfg);
    storageReady = true;
    booted = true;
    usePersister();
    return;
  } catch (e) {
    /* 数据库暂时不可用时不进入安装流程，也不启用写入，防止空状态覆盖已有数据 */
    remoteBootFailed = true;
    storageReady = true;
    storageNote = storageCfg.type + ' 初始化失败，等待数据库恢复：' + (e && e.message ? e.message : e);
    console.error('关系型分表初始化失败:', e && e.message ? e.message : e);
  }
}


/* 安装完成后切换到目标存储并整份写入 */
async function installStorage(cfg, data) {
  storageCfg = cfg;
  storageNote = '';
  remoteBootFailed = false;
  Object.keys(relSnap).forEach(function (k) { relSnap[k] = new Map(); });
  if (cfg.type === 'sqlite') {
    const conn = openDb();
    if (conn) relDdl(conn);
    relWrite(data || state);
  } else {
    await relRemoteWrite(cfg, data || state);
    relApplySnap(relBuildMaps(data || state));
  }
  saveStorageFile(cfg);
  /* 安装时已整份写入，清掉待刷标记与残留定时器 */
  if (timer) { clearTimeout(timer); timer = null; }
  if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
  retryDelay = 0;
  flushed = pending;
  storageReady = true;
  booted = true;
  usePersister();
}

module.exports = {
  STORAGE_TYPES,
  cleanStorage,
  storageFromEnv,
  storageTest,
  getStorage,
  getStorageNote,
  getStorageReady,
  isRemoteBootFailed,
  relRemoteLoad,
  relRemoteWrite,
  bootStorage,
  installStorage
};

},
"src/state.js": function (module, exports, require) {
'use strict';

const crypto = require('node:crypto');
const { ENV_PASSWORD } = require('./config');
const session = require('./session');
const { safeEqual } = require('./utils');

function makeAdmin(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  return { salt: salt, hash: crypto.scryptSync(password, salt, 64).toString('hex') };
}

function verifyAdmin(password, admin) {
  if (!admin || !admin.salt || !admin.hash) return false;
  const hash = crypto.scryptSync(String(password), admin.salt, 64).toString('hex');
  return safeEqual(hash, admin.hash);
}

function hmac(msg) {
  return crypto.createHmac('sha256', state.secret).update(String(msg)).digest('hex');
}

/* 空站点：全新安装的初始状态，由 /install 完成初始化 */
function emptyState() {
  return {
    installed: false,
    site: {
      title: 'FriendCircle',
      description: '',
      signature: '',
      cover: '/assets/img/cover.jpg',
      coverType: 'auto',
      profileMode: 'admin',
      avatarSource: 'gravatar',
      logo: '',
      mail: '',
      darkMode: 'auto',
      inlineComments: 5,
      bgm: '',
      loginBg: '',
      friends: '',
      biliCookie: '',
      collectEnabled: '0',
      collectApi: '',
      collectParse: '',
      counterEnabled: '0',
      rssEnabled: '0',
      registerEnabled: '0',
      counterPosition: 'bottom-right',
      counterRefresh: 0,
      libSource: 'jsdelivr',
      libCdnBase: '',
      libCdnFlavor: 'jsdelivr',
      mailEnabled: '0',
      captchaEnabled: '0',
      notifyComment: '1',
      notifyReply: '1',
      commentReview: '1',
      smtpHost: '',
      smtpPort: 465,
      smtpSecure: 'ssl',
      smtpUser: '',
      smtpPass: '',
      smtpFrom: '',
      smtpFromName: ''
    },
    posts: [],
    comments: [],
    likes: {},
    likeVoters: {},
    pages: [],
    visits: {},
    /* 服务端会话与限流计数：纳入 state 以复用四种存储的持久化，重启后免登录、计数不清零 */
    sessions: {},
    anonymousCsrf: {},
    rateBuckets: {},
    counterTotal: 0,
    secret: crypto.randomBytes(32).toString('hex'),
    users: [],
    nextUid: 1,
    adminEnvHash: ENV_PASSWORD ? crypto.createHash('sha256').update(ENV_PASSWORD).digest('hex') : ''
  };
}

/* 全局状态对象：引用始终不变，加载数据时整体替换属性 */
const state = emptyState();

function replaceState(next) {
  Object.keys(state).forEach(function (k) { delete state[k]; });
  Object.assign(state, next);
}

let persister = null;

function setPersister(fn) {
  persister = fn;
}

function saveState(target) {
  if (!persister) return;
  persister(target || state);
}

/* ADMIN_PASSWORD 变化时重置管理员密码；未设置环境变量时不干预 */
function syncEnvPassword() {
  if (!ENV_PASSWORD) return;
  const hash = crypto.createHash('sha256').update(ENV_PASSWORD).digest('hex');
  if (state.adminEnvHash === hash) return;
  const adm = state.users.find(function (u) { return u.role === 'admin'; });
  if (adm) {
    const p = makeAdmin(ENV_PASSWORD);
    adm.salt = p.salt;
    adm.hash = p.hash;
  }
  state.adminEnvHash = hash;
  saveState();
  if (adm) session.deleteUserSessions(adm.uid);
}

module.exports = {
  state,
  makeAdmin,
  verifyAdmin,
  hmac,
  emptyState,
  replaceState,
  setPersister,
  saveState,
  syncEnvPassword
};

},
"src/session.js": function (module, exports, require) {
'use strict';

/* 服务端会话：随机 token、可撤销、有过期时间。
   数据随 state 一起持久化（四种存储后端均可），重启后免登录；
   改密/登出会撤销对应会话。 */

const crypto = require('node:crypto');
const { parseCookies } = require('./http');

const COOKIE = 'fc_admin';
const CSRF_COOKIE = 'fc_csrf';
const MAX_AGE = 7 * 24 * 3600;          // 7 天
const CSRF_MAX_AGE = 30 * 60;           // 匿名页面 CSRF 30 分钟

/* state.js 顶层 require 了本模块，这里延迟 require 避免循环依赖拿到半成品导出 */
function db() {
  const s = require('./state');
  if (!s.state.sessions) s.state.sessions = {};
  if (!s.state.anonymousCsrf) s.state.anonymousCsrf = {};
  return s;
}

function randomToken() {
  return crypto.randomBytes(24).toString('hex');
}

function appendCookie(res, value) {
  if (!res || res.headersSent || typeof res.setHeader !== 'function') return;
  const prev = typeof res.getHeader === 'function' ? res.getHeader('Set-Cookie') : null;
  if (!prev) { res.setHeader('Set-Cookie', value); return; }
  const list = Array.isArray(prev) ? prev.slice() : [String(prev)];
  list.push(value);
  res.setHeader('Set-Cookie', list);
}

function cleanup() {
  const { state, saveState } = db();
  const now = Date.now();
  let changed = false;
  Object.keys(state.sessions).forEach(function (k) {
    if (now > state.sessions[k].expires) { delete state.sessions[k]; changed = true; }
  });
  Object.keys(state.anonymousCsrf).forEach(function (k) {
    if (now > state.anonymousCsrf[k]) { delete state.anonymousCsrf[k]; changed = true; }
  });
  if (changed) saveState();
}

function createSession(uid) {
  const { state, saveState } = db();
  cleanup();
  const token = randomToken();
  const csrf = randomToken();
  state.sessions[token] = { uid: Number(uid), expires: Date.now() + MAX_AGE * 1000, csrf: csrf };
  saveState();
  return { token: token, csrf: csrf };
}

function getSession(req) {
  if (!req) return null;
  const { state, saveState } = db();
  const token = parseCookies(req)[COOKIE] || '';
  if (!token) return null;
  const rec = state.sessions[token];
  if (!rec) return null;
  if (Date.now() > rec.expires) { delete state.sessions[token]; saveState(); return null; }
  return { token: token, uid: rec.uid, csrf: rec.csrf };
}

function currentToken(req) {
  const s = getSession(req);
  return s ? s.token : '';
}

function deleteToken(token) {
  if (!token) return;
  const { state, saveState } = db();
  if (state.sessions[token]) { delete state.sessions[token]; saveState(); }
}

function deleteSession(req) {
  deleteToken(currentToken(req));
}

/* 撤销某用户的会话；exceptToken 用于「改密码后保留当前设备」 */
function deleteUserSessions(uid, exceptToken) {
  const { state, saveState } = db();
  const target = Number(uid);
  let changed = false;
  Object.keys(state.sessions).forEach(function (k) {
    if (Number(state.sessions[k].uid) === target && k !== exceptToken) {
      delete state.sessions[k];
      changed = true;
    }
  });
  if (changed) saveState();
}

function sessionCookie(token, maxAge) {
  return COOKIE + '=' + token + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' + (maxAge == null ? MAX_AGE : maxAge);
}

function clearSessionCookie() {
  return COOKIE + '=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0';
}

/* 匿名访客的 CSRF：服务端登记 + cookie 绑定，避免全站共用一个固定值。
   同一请求内多次渲染表单只生成一次，否则页面里各表单 token 不一致，
   浏览器仅保留最后一个 cookie，首次访问时部分表单会校验失败。 */
function issueAnonymousCsrf(req, res) {
  if (req && req.__fcCsrf) return req.__fcCsrf;
  const { state, saveState } = db();
  const token = parseCookies(req)[CSRF_COOKIE] || '';
  if (token && state.anonymousCsrf[token] && state.anonymousCsrf[token] > Date.now()) {
    if (req) req.__fcCsrf = token;
    return token;
  }
  const next = randomToken();
  state.anonymousCsrf[next] = Date.now() + CSRF_MAX_AGE * 1000;
  appendCookie(res, CSRF_COOKIE + '=' + next + '; Path=/; SameSite=Lax; Max-Age=' + CSRF_MAX_AGE);
  saveState();
  cleanup();
  if (req) req.__fcCsrf = next;
  return next;
}

function csrfFor(req, res) {
  const sess = getSession(req);
  if (sess) return sess.csrf;
  return issueAnonymousCsrf(req, res);
}

/* 启动时若凭据已变，可主动清空全部会话 */
function clearAll() {
  const { state, saveState } = db();
  state.sessions = {};
  state.anonymousCsrf = {};
  saveState();
}

module.exports = {
  createSession,
  getSession,
  currentToken,
  deleteSession,
  deleteToken,
  deleteUserSessions,
  sessionCookie,
  clearSessionCookie,
  csrfFor,
  clearAll,
  MAX_AGE
};

},
"src/http.js": function (module, exports, require) {
'use strict';

function send(res, status, body, headers) {
  /* 客户端已断开或响应已结束时直接放弃，避免向已销毁的 socket 写入 */
  if (!res || res.destroyed || res.writableEnded) return;
  const h = Object.assign({ 'Content-Type': 'text/plain; charset=utf-8' }, headers || {});
  /* 渲染表单时 csrf() 可能已通过 setHeader 写入 cookie，这里合并后再输出 */
  if (res && !res.headersSent && typeof res.getHeaders === 'function') {
    const pre = res.getHeaders()['set-cookie'];
    if (pre) {
      const own = h['Set-Cookie'] ? (Array.isArray(h['Set-Cookie']) ? h['Set-Cookie'] : [h['Set-Cookie']]) : [];
      h['Set-Cookie'] = [].concat(pre).concat(own).filter(Boolean);
    }
  }
  res.writeHead(status, h);
  res.end(body);
}

function htmlSend(res, body, status) {
  send(res, status || 200, body, { 'Content-Type': 'text/html; charset=utf-8' });
}

function jsonSend(res, obj, extra, moreHeaders) {
  let code = 200;
  let data = obj;
  let headers = extra;
  /* 兼容两种调用：jsonSend(res, obj[, headers]) 与 jsonSend(res, status, obj[, headers]) */
  if (typeof obj === 'number') { code = obj; data = extra; headers = moreHeaders; }
  send(res, code, JSON.stringify(data), Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, headers || {}));
}

function redirect(res, location, cookies) {
  const h = { Location: location };
  if (cookies) h['Set-Cookie'] = cookies;
  send(res, 303, '', h);
}

function parseCookies(req) {
  const out = {};
  const raw = req.headers.cookie || '';
  raw.split(';').forEach(function (part) {
    const i = part.indexOf('=');
    if (i < 0) return;
    const k = part.slice(0, i).trim();
    let v = part.slice(i + 1).trim();
    try { v = decodeURIComponent(v); } catch (e) {}
    out[k] = v;
  });
  return out;
}

function readBody(req) {
  return new Promise(function (resolve) {
    let raw = '';
    let done = false;
    function finish() {
      if (done) return;
      done = true;
      resolve(new URLSearchParams(raw));
    }
    req.on('data', function (chunk) {
      if (done) return;
      raw += chunk;
      if (raw.length > 1e6) raw = raw.slice(0, 1e6);
    });
    req.on('end', finish);
    /* 客户端中断时也要结束 Promise，避免请求对象被长期挂起 */
    req.on('aborted', finish);
    req.on('close', finish);
    req.on('error', finish);
  });
}

module.exports = {
  send,
  htmlSend,
  jsonSend,
  redirect,
  parseCookies,
  readBody
};

},
"src/utils.js": function (module, exports, require) {
'use strict';

const crypto = require('node:crypto');

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function md5(s) {
  return crypto.createHash('md5').update(String(s)).digest('hex');
}


function safeEqual(a, b) {
  const ba = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

function bjDateKey(offsetDays) {
  const t = Date.now() + 8 * 3600 * 1000 - (offsetDays || 0) * 86400000;
  return new Date(t).toISOString().slice(0, 10);
}

function fmtDate(ts) {
  return new Date((Number(ts) + 8 * 3600) * 1000).toISOString().slice(0, 10);
}

module.exports = {
  esc,
  md5,
  safeEqual,
  bjDateKey,
  fmtDate
};

},
"src/storage/model.js": function (module, exports, require) {
'use strict';

const REL_SCHEMA = 1;
const REL_ENTITY_TABLES = ['users', 'posts', 'comments', 'pages', 'likes', 'visits'];
const relSnap = { users: new Map(), posts: new Map(), comments: new Map(), pages: new Map(), likes: new Map(), visits: new Map() };

const { emptyState } = require('../state');

function relBuildMaps(data) {
  const maps = { users: new Map(), posts: new Map(), comments: new Map(), pages: new Map(), likes: new Map(), visits: new Map() };
  (data.users || []).forEach(function (u) { maps.users.set(Number(u.uid), JSON.stringify(u)); });
  (data.posts || []).forEach(function (p) { maps.posts.set(Number(p.cid), JSON.stringify(p)); });
  (data.comments || []).forEach(function (c) { maps.comments.set(Number(c.coid), JSON.stringify(c)); });
  (data.pages || []).forEach(function (p) { maps.pages.set(String(p.slug || ''), JSON.stringify(p)); });
  Object.keys(data.likes || {}).forEach(function (k) { maps.likes.set(Number(k), String(Number(data.likes[k]) || 0)); });
  Object.keys(data.visits || {}).forEach(function (d) { maps.visits.set(String(d), JSON.stringify(data.visits[d])); });
  return maps;
}

function relSync(nextMap, prevMap, upsert, remove) {
  nextMap.forEach(function (val, key) {
    if (prevMap.get(key) !== val) upsert(key, val);
  });
  prevMap.forEach(function (val, key) {
    if (!nextMap.has(key)) remove(key);
  });
}

function relBuildState(parts) {
  const out = emptyState();
  if (parts.site) out.site = Object.assign(out.site, parts.site);
  ['users', 'posts', 'comments', 'pages'].forEach(function (n) { out[n] = parts[n] || []; });
  out.likes = parts.likes || {};
  out.visits = parts.visits || {};
  const meta = parts.meta || {};
  if (meta.installed) out.installed = String(meta.installed) === '1';
  if (meta.nextUid) out.nextUid = Number(meta.nextUid);
  if (meta.counterTotal !== undefined && meta.counterTotal !== '') out.counterTotal = Number(meta.counterTotal) || 0;
  if (meta.likeVoters) { try { out.likeVoters = JSON.parse(String(meta.likeVoters)); } catch (e) { /* ignore */ } }
  if (meta.sessions) { try { out.sessions = JSON.parse(String(meta.sessions)); } catch (e) { /* ignore */ } }
  if (meta.anonymousCsrf) { try { out.anonymousCsrf = JSON.parse(String(meta.anonymousCsrf)); } catch (e) { /* ignore */ } }
  if (meta.rateBuckets) { try { out.rateBuckets = JSON.parse(String(meta.rateBuckets)); } catch (e) { /* ignore */ } }
  if (meta.secret) out.secret = String(meta.secret);
  if (meta.adminEnvHash) out.adminEnvHash = String(meta.adminEnvHash);
  if (meta.storage) { try { out.storage = JSON.parse(String(meta.storage)); } catch (e) { /* ignore */ } }
  return out;
}

function relMetaPairs(data) {
  return [
    ['schema_version', String(REL_SCHEMA)],
    ['installed', data.installed ? '1' : '0'],
    ['nextUid', String(Number(data.nextUid) || 1)],
    ['counterTotal', String(Number(data.counterTotal) || 0)],
    ['likeVoters', JSON.stringify(data.likeVoters || {})],
    ['sessions', JSON.stringify(data.sessions || {})],
    ['anonymousCsrf', JSON.stringify(data.anonymousCsrf || {})],
    ['rateBuckets', JSON.stringify(data.rateBuckets || {})],
    ['secret', String(data.secret || '')],
    ['adminEnvHash', String(data.adminEnvHash || '')],
    ['storage', JSON.stringify(data.storage || {})]
  ];
}

function relDiff(next) {
  const diff = {};
  REL_ENTITY_TABLES.forEach(function (name) {
    const upserts = [];
    const deletes = [];
    next[name].forEach(function (v, k) {
      if (relSnap[name].get(k) !== v) upserts.push([k, v]);
    });
    relSnap[name].forEach(function (v, k) {
      if (!next[name].has(k)) deletes.push(k);
    });
    diff[name] = { upserts: upserts, deletes: deletes };
  });
  return diff;
}

function relApplySnap(next) {
  REL_ENTITY_TABLES.forEach(function (name) { relSnap[name] = next[name]; });
}

module.exports = {
  REL_SCHEMA,
  REL_ENTITY_TABLES,
  relSnap,
  relBuildMaps,
  relSync,
  relBuildState,
  relMetaPairs,
  relDiff,
  relApplySnap
};

},
"src/storage/sqlite.js": function (module, exports, require) {
'use strict';

const fs = require('node:fs');
const { DATA_DIR, DATA_DB } = require('../config');
const { emptyState } = require('../state');
const { relSnap, relBuildMaps, relSync } = require('./model');

let db = null;
let dbUnavailable = false;

function openDb() {
  if (db) return db;
  if (dbUnavailable) return null;
  let DatabaseSync;
  try {
    DatabaseSync = require('node:sqlite').DatabaseSync;
  } catch (e) {
    dbUnavailable = true;
    console.warn('当前 Node.js 不支持 node:sqlite（需要 22.5+），本地持久化已停用');
    return null;
  }
  fs.mkdirSync(DATA_DIR, { recursive: true });
  db = new DatabaseSync(DATA_DB);
  db.exec('PRAGMA journal_mode = WAL');
  return db;
}

function isDbUnavailable() {
  return dbUnavailable;
}

function relMetaGet(conn, k) {
  try {
    const row = conn.prepare('SELECT v FROM fc_meta WHERE k = ?').get(k);
    return row ? String(row.v) : '';
  } catch (e) { return ''; }
}

function relMetaSet(conn, k, v) {
  conn.prepare('INSERT INTO fc_meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v')
    .run(k, String(v));
}

function relDdl(conn) {
  conn.exec([
    'CREATE TABLE IF NOT EXISTS fc_meta (k TEXT PRIMARY KEY, v TEXT NOT NULL)',
    'CREATE TABLE IF NOT EXISTS fc_settings (k TEXT PRIMARY KEY, v TEXT NOT NULL)',
    'CREATE TABLE IF NOT EXISTS fc_users (uid INTEGER PRIMARY KEY, username TEXT, mail TEXT, data TEXT NOT NULL)',
    'CREATE TABLE IF NOT EXISTS fc_posts (cid INTEGER PRIMARY KEY, created INTEGER, updated INTEGER, data TEXT NOT NULL)',
    'CREATE TABLE IF NOT EXISTS fc_comments (coid INTEGER PRIMARY KEY, cid INTEGER, created INTEGER, data TEXT NOT NULL)',
    'CREATE TABLE IF NOT EXISTS fc_pages (slug TEXT PRIMARY KEY, data TEXT NOT NULL)',
    'CREATE TABLE IF NOT EXISTS fc_likes (cid INTEGER PRIMARY KEY, n INTEGER NOT NULL)',
    'CREATE TABLE IF NOT EXISTS fc_visits (day TEXT PRIMARY KEY, data TEXT NOT NULL)',
    'CREATE INDEX IF NOT EXISTS fc_posts_created ON fc_posts (created)',
    'CREATE INDEX IF NOT EXISTS fc_comments_cid ON fc_comments (cid)'
  ].join(';\n'));
}

function relLoad() {
  const conn = openDb();
  if (!conn) return null;
  if (relMetaGet(conn, 'schema_version') !== '1') return null;
  const out = emptyState();
  try {
    const siteRow = conn.prepare('SELECT v FROM fc_settings WHERE k = ?').get('site');
    if (siteRow && siteRow.v) out.site = Object.assign(out.site, JSON.parse(String(siteRow.v)));
    out.users = conn.prepare('SELECT data FROM fc_users ORDER BY uid').all().map(function (r) { return JSON.parse(String(r.data)); });
    out.posts = conn.prepare('SELECT data FROM fc_posts ORDER BY cid').all().map(function (r) { return JSON.parse(String(r.data)); });
    out.comments = conn.prepare('SELECT data FROM fc_comments ORDER BY coid').all().map(function (r) { return JSON.parse(String(r.data)); });
    out.pages = conn.prepare('SELECT data FROM fc_pages ORDER BY slug').all().map(function (r) { return JSON.parse(String(r.data)); });
    out.likes = {};
    conn.prepare('SELECT cid, n FROM fc_likes').all().forEach(function (r) { out.likes[String(r.cid)] = Number(r.n) || 0; });
    out.visits = {};
    conn.prepare('SELECT day, data FROM fc_visits').all().forEach(function (r) { out.visits[String(r.day)] = JSON.parse(String(r.data)); });
    const installed = relMetaGet(conn, 'installed');
    if (installed) out.installed = installed === '1';
    const nextUid = Number(relMetaGet(conn, 'nextUid'));
    if (nextUid) out.nextUid = nextUid;
    const counterTotal = Number(relMetaGet(conn, 'counterTotal'));
    if (!isNaN(counterTotal)) out.counterTotal = counterTotal;
    const likeVoters = relMetaGet(conn, 'likeVoters');
    if (likeVoters) { try { out.likeVoters = JSON.parse(likeVoters); } catch (e) { /* ignore */ } }
    const sessions = relMetaGet(conn, 'sessions');
    if (sessions) { try { out.sessions = JSON.parse(sessions); } catch (e) { /* ignore */ } }
    const anonymousCsrf = relMetaGet(conn, 'anonymousCsrf');
    if (anonymousCsrf) { try { out.anonymousCsrf = JSON.parse(anonymousCsrf); } catch (e) { /* ignore */ } }
    const rateBuckets = relMetaGet(conn, 'rateBuckets');
    if (rateBuckets) { try { out.rateBuckets = JSON.parse(rateBuckets); } catch (e) { /* ignore */ } }
    const secret = relMetaGet(conn, 'secret');
    if (secret) out.secret = secret;
    const envHash = relMetaGet(conn, 'adminEnvHash');
    if (envHash) out.adminEnvHash = envHash;
    const storage = relMetaGet(conn, 'storage');
    if (storage) {
      try { out.storage = JSON.parse(storage); } catch (e) { /* ignore */ }
    }
  } catch (e) {
    console.error('关系型存储读取失败:', e.message);
    return null;
  }
  return out;
}

function relWrite(data) {
  const conn = openDb();
  if (!conn) return false;
  const maps = relBuildMaps(data);
  try {
    conn.exec('BEGIN');
    conn.prepare('INSERT INTO fc_settings (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v')
      .run('site', JSON.stringify(data.site || {}));
    relMetaSet(conn, 'schema_version', '1');
    relMetaSet(conn, 'installed', data.installed ? '1' : '0');
    relMetaSet(conn, 'nextUid', Number(data.nextUid) || 1);
    relMetaSet(conn, 'counterTotal', Number(data.counterTotal) || 0);
    relMetaSet(conn, 'likeVoters', JSON.stringify(data.likeVoters || {}));
    relMetaSet(conn, 'sessions', JSON.stringify(data.sessions || {}));
    relMetaSet(conn, 'anonymousCsrf', JSON.stringify(data.anonymousCsrf || {}));
    relMetaSet(conn, 'rateBuckets', JSON.stringify(data.rateBuckets || {}));
    relMetaSet(conn, 'secret', data.secret || '');
    relMetaSet(conn, 'adminEnvHash', data.adminEnvHash || '');
    relMetaSet(conn, 'storage', JSON.stringify(data.storage || {}));

    const upUser = conn.prepare('INSERT INTO fc_users (uid, username, mail, data) VALUES (?, ?, ?, ?) ON CONFLICT(uid) DO UPDATE SET username = excluded.username, mail = excluded.mail, data = excluded.data');
    const delUser = conn.prepare('DELETE FROM fc_users WHERE uid = ?');
    const upPost = conn.prepare('INSERT INTO fc_posts (cid, created, updated, data) VALUES (?, ?, ?, ?) ON CONFLICT(cid) DO UPDATE SET created = excluded.created, updated = excluded.updated, data = excluded.data');
    const delPost = conn.prepare('DELETE FROM fc_posts WHERE cid = ?');
    const upComment = conn.prepare('INSERT INTO fc_comments (coid, cid, created, data) VALUES (?, ?, ?, ?) ON CONFLICT(coid) DO UPDATE SET cid = excluded.cid, created = excluded.created, data = excluded.data');
    const delComment = conn.prepare('DELETE FROM fc_comments WHERE coid = ?');
    const upPage = conn.prepare('INSERT INTO fc_pages (slug, data) VALUES (?, ?) ON CONFLICT(slug) DO UPDATE SET data = excluded.data');
    const delPage = conn.prepare('DELETE FROM fc_pages WHERE slug = ?');
    const upLike = conn.prepare('INSERT INTO fc_likes (cid, n) VALUES (?, ?) ON CONFLICT(cid) DO UPDATE SET n = excluded.n');
    const delLike = conn.prepare('DELETE FROM fc_likes WHERE cid = ?');
    const upVisit = conn.prepare('INSERT INTO fc_visits (day, data) VALUES (?, ?) ON CONFLICT(day) DO UPDATE SET data = excluded.data');
    const delVisit = conn.prepare('DELETE FROM fc_visits WHERE day = ?');

    relSync(maps.users, relSnap.users, function (key, json) {
      const u = JSON.parse(json);
      upUser.run(key, u.username || '', u.mail || '', json);
    }, function (key) { delUser.run(key); });
    relSync(maps.posts, relSnap.posts, function (key, json) {
      const p = JSON.parse(json);
      upPost.run(key, Number(p.created) || 0, Number(p.updated || p.created) || 0, json);
    }, function (key) { delPost.run(key); });
    relSync(maps.comments, relSnap.comments, function (key, json) {
      const c = JSON.parse(json);
      upComment.run(key, Number(c.cid) || 0, Number(c.created) || 0, json);
    }, function (key) { delComment.run(key); });
    relSync(maps.pages, relSnap.pages, function (key, json) {
      upPage.run(key, json);
    }, function (key) { delPage.run(key); });
    relSync(maps.likes, relSnap.likes, function (key, n) {
      upLike.run(key, Number(n) || 0);
    }, function (key) { delLike.run(key); });
    relSync(maps.visits, relSnap.visits, function (key, json) {
      upVisit.run(key, json);
    }, function (key) { delVisit.run(key); });

    conn.exec('COMMIT');
    relSnap.users = maps.users;
    relSnap.posts = maps.posts;
    relSnap.comments = maps.comments;
    relSnap.pages = maps.pages;
    relSnap.likes = maps.likes;
    relSnap.visits = maps.visits;
    return true;
  } catch (e) {
    try { conn.exec('ROLLBACK'); } catch (e2) { /* ignore */ }
    console.error('关系型存储写入失败:', e.message);
    return false;
  }
}

module.exports = {
  openDb,
  relDdl,
  relLoad,
  relWrite,
  relMetaGet,
  relMetaSet,
  isDbUnavailable
};

},
"src/storage/mysql.js": function (module, exports, require) {
'use strict';

const { REL_SCHEMA, relApplySnap, relBuildMaps, relBuildState, relDiff, relMetaPairs } = require('./model');

async function mysqlRelOpen(cfg) {
  let mysql;
  try { mysql = require('mysql2/promise'); } catch (e) { throw new Error('未安装 mysql2 驱动，请执行 npm i mysql2'); }
  const conn = await mysql.createConnection({
    host: cfg.host,
    port: cfg.port,
    user: cfg.user,
    password: cfg.password,
    database: cfg.database,
    charset: 'utf8mb4',
    ssl: cfg.ssl ? { rejectUnauthorized: false } : undefined,
    /* MySQL 8 caching_sha2_password 在非 TLS 连接下需获取 RSA 公钥；
       本机/可信内网可开启，公网数据库请改用 TLS 或 mysql_native_password */
    allowPublicKeyRetrieval: !cfg.ssl,
    connectTimeout: 8000
  });
  const ddl = [
    'CREATE TABLE IF NOT EXISTS fc_meta (k VARCHAR(191) PRIMARY KEY, v LONGTEXT) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4',
    'CREATE TABLE IF NOT EXISTS fc_settings (k VARCHAR(191) PRIMARY KEY, v LONGTEXT) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4',
    'CREATE TABLE IF NOT EXISTS fc_users (uid INT PRIMARY KEY, username VARCHAR(191), mail VARCHAR(191), data LONGTEXT) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4',
    'CREATE TABLE IF NOT EXISTS fc_posts (cid INT PRIMARY KEY, created BIGINT, updated BIGINT, data LONGTEXT, KEY fc_posts_created (created)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4',
    'CREATE TABLE IF NOT EXISTS fc_comments (coid INT PRIMARY KEY, cid INT, created BIGINT, data LONGTEXT, KEY fc_comments_cid (cid)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4',
    'CREATE TABLE IF NOT EXISTS fc_pages (slug VARCHAR(191) PRIMARY KEY, data LONGTEXT) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4',
    'CREATE TABLE IF NOT EXISTS fc_likes (cid INT PRIMARY KEY, n INT NOT NULL DEFAULT 0) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4',
    'CREATE TABLE IF NOT EXISTS fc_visits (day VARCHAR(32) PRIMARY KEY, data LONGTEXT) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4'
  ];
  for (let i = 0; i < ddl.length; i += 1) await conn.query(ddl[i]);
  return conn;
}

async function mysqlRelLoad(cfg) {
  const conn = await mysqlRelOpen(cfg);
  try {
    const metaRows = (await conn.query('SELECT k, v FROM fc_meta'))[0];
    const meta = {};
    metaRows.forEach(function (r) { meta[String(r.k)] = String(r.v); });
    if (meta.schema_version !== String(REL_SCHEMA)) return null;
    const siteRows = (await conn.query('SELECT v FROM fc_settings WHERE k = ?', ['site']))[0];
    const users = (await conn.query('SELECT data FROM fc_users ORDER BY uid'))[0];
    const posts = (await conn.query('SELECT data FROM fc_posts ORDER BY cid'))[0];
    const comments = (await conn.query('SELECT data FROM fc_comments ORDER BY coid'))[0];
    const pages = (await conn.query('SELECT data FROM fc_pages ORDER BY slug'))[0];
    const likeRows = (await conn.query('SELECT cid, n FROM fc_likes'))[0];
    const visitRows = (await conn.query('SELECT day, data FROM fc_visits'))[0];
    const likes = {};
    likeRows.forEach(function (r) { likes[String(r.cid)] = Number(r.n) || 0; });
    const visits = {};
    visitRows.forEach(function (r) { visits[String(r.day)] = JSON.parse(String(r.data)); });
    return relBuildState({
      site: siteRows[0] ? JSON.parse(String(siteRows[0].v)) : null,
      users: users.map(function (r) { return JSON.parse(String(r.data)); }),
      posts: posts.map(function (r) { return JSON.parse(String(r.data)); }),
      comments: comments.map(function (r) { return JSON.parse(String(r.data)); }),
      pages: pages.map(function (r) { return JSON.parse(String(r.data)); }),
      likes: likes,
      visits: visits,
      meta: meta
    });
  } finally {
    try { await conn.end(); } catch (e) { /* ignore */ }
  }
}

async function mysqlRelWrite(cfg, data) {
  const conn = await mysqlRelOpen(cfg);
  const next = relBuildMaps(data);
  const diff = relDiff(next);
  try {
    await conn.beginTransaction();
    await conn.query("INSERT INTO fc_settings (k, v) VALUES ('site', ?) ON DUPLICATE KEY UPDATE v = VALUES(v)", [JSON.stringify(data.site || {})]);
    const meta = relMetaPairs(data);
    for (let i = 0; i < meta.length; i += 1) {
      await conn.query('INSERT INTO fc_meta (k, v) VALUES (?, ?) ON DUPLICATE KEY UPDATE v = VALUES(v)', meta[i]);
    }
    for (let i = 0; i < diff.users.upserts.length; i += 1) {
      const k = diff.users.upserts[i][0];
      const json = diff.users.upserts[i][1];
      const u = JSON.parse(json);
      await conn.query('INSERT INTO fc_users (uid, username, mail, data) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE username = VALUES(username), mail = VALUES(mail), data = VALUES(data)', [k, u.username || '', u.mail || '', json]);
    }
    for (let i = 0; i < diff.users.deletes.length; i += 1) await conn.query('DELETE FROM fc_users WHERE uid = ?', [diff.users.deletes[i]]);
    for (let i = 0; i < diff.posts.upserts.length; i += 1) {
      const k = diff.posts.upserts[i][0];
      const json = diff.posts.upserts[i][1];
      const p = JSON.parse(json);
      await conn.query('INSERT INTO fc_posts (cid, created, updated, data) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE created = VALUES(created), updated = VALUES(updated), data = VALUES(data)', [k, Number(p.created) || 0, Number(p.updated || p.created) || 0, json]);
    }
    for (let i = 0; i < diff.posts.deletes.length; i += 1) await conn.query('DELETE FROM fc_posts WHERE cid = ?', [diff.posts.deletes[i]]);
    for (let i = 0; i < diff.comments.upserts.length; i += 1) {
      const k = diff.comments.upserts[i][0];
      const json = diff.comments.upserts[i][1];
      const c = JSON.parse(json);
      await conn.query('INSERT INTO fc_comments (coid, cid, created, data) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE cid = VALUES(cid), created = VALUES(created), data = VALUES(data)', [k, Number(c.cid) || 0, Number(c.created) || 0, json]);
    }
    for (let i = 0; i < diff.comments.deletes.length; i += 1) await conn.query('DELETE FROM fc_comments WHERE coid = ?', [diff.comments.deletes[i]]);
    for (let i = 0; i < diff.pages.upserts.length; i += 1) {
      await conn.query('INSERT INTO fc_pages (slug, data) VALUES (?, ?) ON DUPLICATE KEY UPDATE data = VALUES(data)', diff.pages.upserts[i]);
    }
    for (let i = 0; i < diff.pages.deletes.length; i += 1) await conn.query('DELETE FROM fc_pages WHERE slug = ?', [diff.pages.deletes[i]]);
    for (let i = 0; i < diff.likes.upserts.length; i += 1) {
      await conn.query('INSERT INTO fc_likes (cid, n) VALUES (?, ?) ON DUPLICATE KEY UPDATE n = VALUES(n)', [diff.likes.upserts[i][0], Number(diff.likes.upserts[i][1]) || 0]);
    }
    for (let i = 0; i < diff.likes.deletes.length; i += 1) await conn.query('DELETE FROM fc_likes WHERE cid = ?', [diff.likes.deletes[i]]);
    for (let i = 0; i < diff.visits.upserts.length; i += 1) {
      await conn.query('INSERT INTO fc_visits (day, data) VALUES (?, ?) ON DUPLICATE KEY UPDATE data = VALUES(data)', diff.visits.upserts[i]);
    }
    for (let i = 0; i < diff.visits.deletes.length; i += 1) await conn.query('DELETE FROM fc_visits WHERE day = ?', [diff.visits.deletes[i]]);
    await conn.commit();
    relApplySnap(next);
    return true;
  } catch (e) {
    try { await conn.rollback(); } catch (e2) { /* ignore */ }
    throw e;
  } finally {
    try { await conn.end(); } catch (e) { /* ignore */ }
  }
}

module.exports = {
  mysqlRelOpen,
  mysqlRelLoad,
  mysqlRelWrite
};

},
"src/storage/postgres.js": function (module, exports, require) {
'use strict';

const { REL_SCHEMA, relApplySnap, relBuildMaps, relBuildState, relDiff, relMetaPairs } = require('./model');

async function pgRelOpen(cfg) {
  let pg;
  try { pg = require('pg'); } catch (e) { throw new Error('未安装 pg 驱动，请执行 npm i pg'); }
  const opts = {
    host: cfg.host,
    port: cfg.port,
    user: cfg.user,
    password: cfg.password,
    database: cfg.database,
    ssl: cfg.ssl ? { rejectUnauthorized: false } : undefined,
    connectionTimeoutMillis: 8000
  };
  let client = new pg.Client(opts);
  try {
    await client.connect();
  } catch (e) {
    /* 有些托管平台的 DATABASE_URL/环境会让客户端请求 SSL，但内网 PG 不支持。
       遇到明确报错时自动降级为无 SSL 重连，避免整站卡在安装页。 */
    if (!/does not support SSL/i.test(String(e && e.message))) throw e;
    try { await client.end(); } catch (e2) { /* ignore */ }
    client = new pg.Client(Object.assign({}, opts, { ssl: false }));
    await client.connect();
  }
  const ddl = [
    'CREATE TABLE IF NOT EXISTS fc_meta (k text PRIMARY KEY, v text)',
    'CREATE TABLE IF NOT EXISTS fc_settings (k text PRIMARY KEY, v text)',
    'CREATE TABLE IF NOT EXISTS fc_users (uid integer PRIMARY KEY, username text, mail text, data text)',
    'CREATE TABLE IF NOT EXISTS fc_posts (cid integer PRIMARY KEY, created bigint, updated bigint, data text)',
    'CREATE TABLE IF NOT EXISTS fc_comments (coid integer PRIMARY KEY, cid integer, created bigint, data text)',
    'CREATE TABLE IF NOT EXISTS fc_pages (slug text PRIMARY KEY, data text)',
    'CREATE TABLE IF NOT EXISTS fc_likes (cid integer PRIMARY KEY, n integer NOT NULL DEFAULT 0)',
    'CREATE TABLE IF NOT EXISTS fc_visits (day text PRIMARY KEY, data text)',
    'CREATE INDEX IF NOT EXISTS fc_posts_created ON fc_posts (created)',
    'CREATE INDEX IF NOT EXISTS fc_comments_cid ON fc_comments (cid)'
  ];
  for (let i = 0; i < ddl.length; i += 1) await client.query(ddl[i]);
  return client;
}

async function pgRelLoad(cfg) {
  const client = await pgRelOpen(cfg);
  try {
    const metaRows = (await client.query('SELECT k, v FROM fc_meta')).rows;
    const meta = {};
    metaRows.forEach(function (r) { meta[String(r.k)] = String(r.v); });
    if (meta.schema_version !== String(REL_SCHEMA)) return null;
    const siteRows = (await client.query('SELECT v FROM fc_settings WHERE k = $1', ['site'])).rows;
    const users = (await client.query('SELECT data FROM fc_users ORDER BY uid')).rows;
    const posts = (await client.query('SELECT data FROM fc_posts ORDER BY cid')).rows;
    const comments = (await client.query('SELECT data FROM fc_comments ORDER BY coid')).rows;
    const pages = (await client.query('SELECT data FROM fc_pages ORDER BY slug')).rows;
    const likeRows = (await client.query('SELECT cid, n FROM fc_likes')).rows;
    const visitRows = (await client.query('SELECT day, data FROM fc_visits')).rows;
    const likes = {};
    likeRows.forEach(function (r) { likes[String(r.cid)] = Number(r.n) || 0; });
    const visits = {};
    visitRows.forEach(function (r) { visits[String(r.day)] = JSON.parse(String(r.data)); });
    return relBuildState({
      site: siteRows[0] ? JSON.parse(String(siteRows[0].v)) : null,
      users: users.map(function (r) { return JSON.parse(String(r.data)); }),
      posts: posts.map(function (r) { return JSON.parse(String(r.data)); }),
      comments: comments.map(function (r) { return JSON.parse(String(r.data)); }),
      pages: pages.map(function (r) { return JSON.parse(String(r.data)); }),
      likes: likes,
      visits: visits,
      meta: meta
    });
  } finally {
    try { await client.end(); } catch (e) { /* ignore */ }
  }
}

async function pgRelWrite(cfg, data) {
  const client = await pgRelOpen(cfg);
  const next = relBuildMaps(data);
  const diff = relDiff(next);
  try {
    await client.query('BEGIN');
    await client.query("INSERT INTO fc_settings (k, v) VALUES ('site', $1) ON CONFLICT (k) DO UPDATE SET v = EXCLUDED.v", [JSON.stringify(data.site || {})]);
    const meta = relMetaPairs(data);
    for (let i = 0; i < meta.length; i += 1) {
      await client.query('INSERT INTO fc_meta (k, v) VALUES ($1, $2) ON CONFLICT (k) DO UPDATE SET v = EXCLUDED.v', meta[i]);
    }
    for (let i = 0; i < diff.users.upserts.length; i += 1) {
      const k = diff.users.upserts[i][0];
      const json = diff.users.upserts[i][1];
      const u = JSON.parse(json);
      await client.query('INSERT INTO fc_users (uid, username, mail, data) VALUES ($1, $2, $3, $4) ON CONFLICT (uid) DO UPDATE SET username = EXCLUDED.username, mail = EXCLUDED.mail, data = EXCLUDED.data', [k, u.username || '', u.mail || '', json]);
    }
    for (let i = 0; i < diff.users.deletes.length; i += 1) await client.query('DELETE FROM fc_users WHERE uid = $1', [diff.users.deletes[i]]);
    for (let i = 0; i < diff.posts.upserts.length; i += 1) {
      const k = diff.posts.upserts[i][0];
      const json = diff.posts.upserts[i][1];
      const p = JSON.parse(json);
      await client.query('INSERT INTO fc_posts (cid, created, updated, data) VALUES ($1, $2, $3, $4) ON CONFLICT (cid) DO UPDATE SET created = EXCLUDED.created, updated = EXCLUDED.updated, data = EXCLUDED.data', [k, Number(p.created) || 0, Number(p.updated || p.created) || 0, json]);
    }
    for (let i = 0; i < diff.posts.deletes.length; i += 1) await client.query('DELETE FROM fc_posts WHERE cid = $1', [diff.posts.deletes[i]]);
    for (let i = 0; i < diff.comments.upserts.length; i += 1) {
      const k = diff.comments.upserts[i][0];
      const json = diff.comments.upserts[i][1];
      const c = JSON.parse(json);
      await client.query('INSERT INTO fc_comments (coid, cid, created, data) VALUES ($1, $2, $3, $4) ON CONFLICT (coid) DO UPDATE SET cid = EXCLUDED.cid, created = EXCLUDED.created, data = EXCLUDED.data', [k, Number(c.cid) || 0, Number(c.created) || 0, json]);
    }
    for (let i = 0; i < diff.comments.deletes.length; i += 1) await client.query('DELETE FROM fc_comments WHERE coid = $1', [diff.comments.deletes[i]]);
    for (let i = 0; i < diff.pages.upserts.length; i += 1) {
      await client.query('INSERT INTO fc_pages (slug, data) VALUES ($1, $2) ON CONFLICT (slug) DO UPDATE SET data = EXCLUDED.data', diff.pages.upserts[i]);
    }
    for (let i = 0; i < diff.pages.deletes.length; i += 1) await client.query('DELETE FROM fc_pages WHERE slug = $1', [diff.pages.deletes[i]]);
    for (let i = 0; i < diff.likes.upserts.length; i += 1) {
      await client.query('INSERT INTO fc_likes (cid, n) VALUES ($1, $2) ON CONFLICT (cid) DO UPDATE SET n = EXCLUDED.n', [diff.likes.upserts[i][0], Number(diff.likes.upserts[i][1]) || 0]);
    }
    for (let i = 0; i < diff.likes.deletes.length; i += 1) await client.query('DELETE FROM fc_likes WHERE cid = $1', [diff.likes.deletes[i]]);
    for (let i = 0; i < diff.visits.upserts.length; i += 1) {
      await client.query('INSERT INTO fc_visits (day, data) VALUES ($1, $2) ON CONFLICT (day) DO UPDATE SET data = EXCLUDED.data', diff.visits.upserts[i]);
    }
    for (let i = 0; i < diff.visits.deletes.length; i += 1) await client.query('DELETE FROM fc_visits WHERE day = $1', [diff.visits.deletes[i]]);
    await client.query('COMMIT');
    relApplySnap(next);
    return true;
  } catch (e) {
    try { await client.query('ROLLBACK'); } catch (e2) { /* ignore */ }
    throw e;
  } finally {
    try { await client.end(); } catch (e) { /* ignore */ }
  }
}

module.exports = {
  pgRelOpen,
  pgRelLoad,
  pgRelWrite
};

},
"src/storage/supabase.js": function (module, exports, require) {
'use strict';

const { REL_SCHEMA, relApplySnap, relBuildMaps, relBuildState, relDiff, relMetaPairs } = require('./model');
const { supabaseError, supabaseRequest } = require('./net');

async function supaRelGet(cfg, pathName) {
  const r = await supabaseRequest(cfg, 'GET', pathName);
  if (r.status >= 300) throw new Error(supabaseError(r));
  return Array.isArray(r.body) ? r.body : [];
}

async function supabaseRelLoad(cfg) {
  const metaRows = await supaRelGet(cfg, '/fc_meta?select=k,v');
  const meta = {};
  metaRows.forEach(function (r) { meta[String(r.k)] = String(r.v); });
  if (meta.schema_version !== String(REL_SCHEMA)) return null;
  const siteRows = await supaRelGet(cfg, '/fc_settings?select=v&k=eq.site&limit=1');
  const users = await supaRelGet(cfg, '/fc_users?select=data&order=uid.asc');
  const posts = await supaRelGet(cfg, '/fc_posts?select=data&order=cid.asc');
  const comments = await supaRelGet(cfg, '/fc_comments?select=data&order=coid.asc');
  const pages = await supaRelGet(cfg, '/fc_pages?select=data&order=slug.asc');
  const likeRows = await supaRelGet(cfg, '/fc_likes?select=cid,n');
  const visitRows = await supaRelGet(cfg, '/fc_visits?select=day,data');
  const likes = {};
  likeRows.forEach(function (r) { likes[String(r.cid)] = Number(r.n) || 0; });
  const visits = {};
  visitRows.forEach(function (r) { visits[String(r.day)] = JSON.parse(String(r.data)); });
  return relBuildState({
    site: siteRows[0] ? JSON.parse(String(siteRows[0].v)) : null,
    users: users.map(function (r) { return JSON.parse(String(r.data)); }),
    posts: posts.map(function (r) { return JSON.parse(String(r.data)); }),
    comments: comments.map(function (r) { return JSON.parse(String(r.data)); }),
    pages: pages.map(function (r) { return JSON.parse(String(r.data)); }),
    likes: likes,
    visits: visits,
    meta: meta
  });
}

async function supaRelUpsert(cfg, table, rows) {
  if (!rows.length) return;
  const r = await supabaseRequest(cfg, 'POST', '/' + table, JSON.stringify(rows), {
    'Prefer': 'resolution=merge-duplicates,return=minimal'
  });
  if (r.status >= 300) throw new Error(supabaseError(r));
}

async function supaRelDelete(cfg, table, col, key) {
  const r = await supabaseRequest(cfg, 'DELETE', '/' + table + '?' + col + '=eq.' + encodeURIComponent(key));
  if (r.status >= 300) throw new Error(supabaseError(r));
}

async function supabaseRelWrite(cfg, data) {
  const next = relBuildMaps(data);
  const diff = relDiff(next);
  await supaRelUpsert(cfg, 'fc_settings', [{ k: 'site', v: JSON.stringify(data.site || {}) }]);
  await supaRelUpsert(cfg, 'fc_meta', relMetaPairs(data).map(function (p) { return { k: p[0], v: p[1] }; }));
  const userRows = diff.users.upserts.map(function (p) {
    const u = JSON.parse(p[1]);
    return { uid: Number(p[0]), username: u.username || '', mail: u.mail || '', data: p[1] };
  });
  await supaRelUpsert(cfg, 'fc_users', userRows);
  for (let i = 0; i < diff.users.deletes.length; i += 1) await supaRelDelete(cfg, 'fc_users', 'uid', diff.users.deletes[i]);
  const postRows = diff.posts.upserts.map(function (p) {
    const post = JSON.parse(p[1]);
    return { cid: Number(p[0]), created: Number(post.created) || 0, updated: Number(post.updated || post.created) || 0, data: p[1] };
  });
  await supaRelUpsert(cfg, 'fc_posts', postRows);
  for (let i = 0; i < diff.posts.deletes.length; i += 1) await supaRelDelete(cfg, 'fc_posts', 'cid', diff.posts.deletes[i]);
  const commentRows = diff.comments.upserts.map(function (p) {
    const c = JSON.parse(p[1]);
    return { coid: Number(p[0]), cid: Number(c.cid) || 0, created: Number(c.created) || 0, data: p[1] };
  });
  await supaRelUpsert(cfg, 'fc_comments', commentRows);
  for (let i = 0; i < diff.comments.deletes.length; i += 1) await supaRelDelete(cfg, 'fc_comments', 'coid', diff.comments.deletes[i]);
  await supaRelUpsert(cfg, 'fc_pages', diff.pages.upserts.map(function (p) { return { slug: p[0], data: p[1] }; }));
  for (let i = 0; i < diff.pages.deletes.length; i += 1) await supaRelDelete(cfg, 'fc_pages', 'slug', diff.pages.deletes[i]);
  await supaRelUpsert(cfg, 'fc_likes', diff.likes.upserts.map(function (p) { return { cid: Number(p[0]), n: Number(p[1]) || 0 }; }));
  for (let i = 0; i < diff.likes.deletes.length; i += 1) await supaRelDelete(cfg, 'fc_likes', 'cid', diff.likes.deletes[i]);
  await supaRelUpsert(cfg, 'fc_visits', diff.visits.upserts.map(function (p) { return { day: p[0], data: p[1] }; }));
  for (let i = 0; i < diff.visits.deletes.length; i += 1) await supaRelDelete(cfg, 'fc_visits', 'day', diff.visits.deletes[i]);
  relApplySnap(next);
  return true;
}

module.exports = {
  supaRelGet,
  supabaseRelLoad,
  supaRelUpsert,
  supaRelDelete,
  supabaseRelWrite
};

},
"src/storage/net.js": function (module, exports, require) {
'use strict';

const http = require('node:http');
const https = require('node:https');

/* 通用 HTTP 请求（Supabase 等 REST 存储使用） */
function httpJsonRequest(urlStr, opt) {
  return new Promise(function (resolve, reject) {
    let u;
    try { u = new URL(urlStr); } catch (e) { reject(e); return; }
    const payload = opt.payload || null;
    const isHttp = u.protocol === 'http:';
    const req = (isHttp ? http : https).request({
      hostname: u.hostname,
      port: u.port || (isHttp ? 80 : 443),
      path: u.pathname + u.search,
      method: opt.method || 'GET',
      headers: opt.headers || {},
      timeout: opt.timeout || 8000
    }, function (res) {
      const chunks = [];
      res.on('data', function (c) { chunks.push(c); });
      res.on('end', function () {
        const text = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try { json = JSON.parse(text); } catch (e) { /* 非 JSON */ }
        resolve({ status: res.statusCode || 0, body: json, text: text });
      });
    });
    req.on('timeout', function () { req.destroy(new Error('存储请求超时')); });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

/* ---------- Supabase（PostgREST REST） ---------- */
function supabaseBase(cfg) {
  let base = String(cfg.url || '').trim().replace(/\/+$/, '');
  if (!/\/rest\/v1$/i.test(base)) base += '/rest/v1';
  return base;
}

function supabaseError(r) {
  const b = (r && r.body) || {};
  const code = String(b.code || '');
  const msg = String(b.message || b.hint || b.details || (r && r.text) || '').trim();
  if (code === '42P01' || code === 'PGRST205' || /does not exist|not find the table/i.test(msg)) {
    return '数据表不存在，请先在 Supabase SQL Editor 执行 supabase-schema.sql';
  }
  if (code === '42501' || (r && (r.status === 401 || r.status === 403))) {
    return '密钥无效或无访问权限（建议使用 service_role key）';
  }
  return 'Supabase 返回 HTTP ' + ((r && r.status) || 0) + (msg ? '：' + msg : '');
}

function supabaseRequest(cfg, method, pathName, body, extraHeaders) {
  const payload = body == null ? null : Buffer.from(body, 'utf8');
  const headers = {
    'apikey': cfg.token,
    'Authorization': 'Bearer ' + cfg.token,
    'Accept': 'application/json',
    'Content-Type': 'application/json'
  };
  if (payload) headers['Content-Length'] = payload.length;
  if (extraHeaders) Object.keys(extraHeaders).forEach(function (k) { headers[k] = extraHeaders[k]; });
  return httpJsonRequest(supabaseBase(cfg) + pathName, {
    method: method,
    timeout: 8000,
    payload: payload,
    headers: headers
  });
}

module.exports = {
  httpJsonRequest,
  supabaseBase,
  supabaseError,
  supabaseRequest
};

},
"src/router.js": function (module, exports, require) {
'use strict';

const { canManagePost, commentBack, csrf, currentUser, findUser, findUserByLogin, findUserByMail, isAdmin, isSuper, mailTaken, nameTaken, validUsername } = require('./auth');
const { biliCookie, biliMpd, handleBili, handleBiliShort } = require('./bili');
const { checkCaptcha, issueCaptcha } = require('./captcha');
const { collectSearch } = require('./collect');
const { approvedComments, commentsHtml } = require('./comments');
const { PAGE_SIZE } = require('./config');
const context = require('./context');
const { owoReplace } = require('./emoji');
const { buildFeed } = require('./feed');
const { htmlSend, jsonSend, parseCookies, readBody, redirect, send } = require('./http');
const { CDN_DEFAULTS, normalizeBase, normalizeFlavor, normalizeSource } = require('./libCdn');
const { checkMailCode, codeMailHtml, dropMailCode, issueMailCode, mailConfigured, mailHtmlWrap, notifyCommentMail, sendMail } = require('./mail');
const { markdownToHtml } = require('./markdown');
const { syncUserContent } = require('./nickname');
const { linkBlank, mediaParse } = require('./media');
const postAccess = require('./postAccess');
const { resolve: resolveMeting } = require('./meting');
const { handleMetingApi } = require('./metingApi');
const { handleM3u8, publicOrigin, serveM3u8Raw, serveSegmentRedirect } = require('./parse');
const rateLimit = require('./rateLimit');
const { handleInstall } = require('./routes/install');
const { handleToolParse } = require('./routes/tools');
const { fetchLinkMeta } = require('./linkPreview');
const { mailAvatar, opt, ownerAvatar, userAvatarUrl } = require('./site');
const session = require('./session');
const { makeAdmin, saveState, state, verifyAdmin } = require('./state');
const { isRemoteBootFailed } = require('./storage');
const { serveStatic } = require('./static');
const { counterStats, recordVisit } = require('./stats');
const { esc, fmtDate, safeEqual } = require('./utils');
const { voterId } = require('./voter');
const { forgotPage, installPage, loginPage } = require('./views/admin/auth');
const { adminAccountPage, adminCommentEditPage, adminCommentsPage, adminEditor, adminPostsPage, adminSettingsPage, adminTop, adminUserEditPage, adminUsersPage } = require('./views/admin/pages');
const { adminShell } = require('./views/admin/shell');
const { adminToolsPage } = require('./views/admin/tools');
const { cardHtml, postSearchText, unlockPage } = require('./views/card');
const { listBody, requestCtx } = require('./views/list');
const { shell } = require('./views/shell');

async function handleRequest(req, res) {
  return context.run(req, res, function () { return handleRequestInner(req, res); });
}

/* 限流命中：JSON 接口返回 429 + Retry-After，页面接口返回简短文本 */
function tooMany(res, result, json) {
  const sec = result.retryAfter || 60;
  if (json) {
    jsonSend(res, 429, { error: '操作过于频繁，请 ' + sec + ' 秒后重试' }, { 'Retry-After': String(sec) });
  } else {
    send(res, 429, '操作过于频繁，请 ' + sec + ' 秒后重试', {
      'Content-Type': 'text/plain; charset=utf-8',
      'Retry-After': String(sec)
    });
  }
}

async function handleRequestInner(req, res) {
  let u;
  try {
    u = new URL(req.url, 'http://localhost');
  } catch (e) {
    send(res, 400, 'Bad Request');
    return;
  }

  let pathname;
  try { pathname = decodeURIComponent(u.pathname); } catch (e) { pathname = u.pathname; }
  if (pathname.length > 1 && pathname.charAt(pathname.length - 1) === '/') {
    pathname = pathname.slice(0, -1);
  }

  if (serveStatic(req, res, pathname)) return;

  /* 远程存储 configured 但暂时不可用：不要进入安装流程，避免空状态覆盖已有数据 */
  if (!state.installed && isRemoteBootFailed()) {
    htmlSend(res, [
      '<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8">',
      '<meta name="viewport" content="width=device-width,initial-scale=1">',
      '<title>数据库未就绪</title>',
      '<style>body{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;max-width:680px;margin:48px auto;padding:0 20px;color:#2b2b2b;line-height:1.75}',
      'h1{font-size:22px;margin-bottom:8px}code{background:#f2f3f5;padding:2px 6px;border-radius:4px;font-size:.92em}',
      '.tip{background:#f6ffed;border-left:4px solid #52c41a;padding:12px 16px;margin:18px 0}',
      '.warn{background:#fff7e6;border-left:4px solid #fa8c16;padding:12px 16px;margin:18px 0}',
      'ol{padding-left:22px;margin:8px 0}li{margin:6px 0}small{color:#888}</style></head><body>',
      '<h1>数据库未就绪</h1>',
      '<div class="tip"><strong>数据仍在数据库中</strong>，只是当前无法连接。安装流程被临时关闭，是为了防止空数据覆盖原有内容。数据库恢复后，刷新页面即可。</div>',
      '<div class="warn"><strong>如果你确实要重新安装</strong>（会新建空白站点，请先确认不再需要原有数据）：',
      '<ol>',
      '<li>删除 <code>/data/storage.json</code></li>',
      '<li>重启 node 项目</li>',
      '<li>访问站点，进入安装页</li>',
      '</ol>',
      '</div></body></html>'
    ].join(''), 503);
    return;
  }

  /* 首次安装：完成前整站只开放 /install */
  if (!state.installed) {
    if (pathname === '/install' && req.method === 'GET') { htmlSend(res, installPage('')); return; }
    if (pathname === '/install' && req.method === 'POST') {
      const l = rateLimit.consume(req, 'install');
      if (!l.ok) { tooMany(res, l, false); return; }
      handleInstall(req, res);
      return;
    }
    redirect(res, '/install');
    return;
  }
  if (pathname === '/install') { redirect(res, '/'); return; }

  if (req.method === 'GET' && (pathname === '/b' || pathname === '/bili')) {
    handleBili(req, res);
    return;
  }
  if (req.method === 'GET' && pathname === '/m3u8') {
    handleM3u8(req, res);
    return;
  }
  /* /hls/ 路由内 http→https 跳转：只回 302 Location，不转发视频字节 */
  if (req.method === 'GET' && pathname === '/hls/seg') {
    await serveSegmentRedirect(req, res, u.searchParams.get('url') || '');
    return;
  }
  /* 路径形式：/hls/https://host/path/index.m3u8（: 与 / 不转码） */
  const hlsPath = pathname.match(/^\/hls\/(.+)$/);
  if (req.method === 'GET' && hlsPath) {
    let rawUrl = hlsPath[1];
    try { rawUrl = decodeURIComponent(rawUrl); } catch (e) { /* 含非法百分号时按原样处理 */ }
    rawUrl = rawUrl.replace(/^(https?):\/+/i, '$1://');
    await serveM3u8Raw(res, rawUrl.trim());
    return;
  }
  /* 短链：/b/BVxxxx 返回 DASH JSON（video / audio / mpd） */
  const biliShort = pathname.match(/^\/b\/(BV[0-9A-Za-z]+)$/);
  if (req.method === 'GET' && biliShort) {
    await handleBiliShort(req, res, biliShort[1]);
    return;
  }


  if (req.method === 'POST' && pathname === '/like.php') {
    const l = rateLimit.consume(req, 'like');
    if (!l.ok) { tooMany(res, l, true); return; }
    handleLike(req, res);
    return;
  }
  if (req.method === 'POST' && pathname === '/comments-ajax.php') {
    const l = rateLimit.consume(req, 'comment');
    if (!l.ok) { tooMany(res, l, true); return; }
    handleComment(req, res);
    return;
  }
  if ((req.method === 'POST' || req.method === 'GET') && pathname === '/forget.php') {
    redirect(res, '/', [
      '__typecho_remember_author=; Path=/; Max-Age=0; SameSite=Lax',
      '__typecho_remember_mail=; Path=/; Max-Age=0; SameSite=Lax',
      '__typecho_remember_url=; Path=/; Max-Age=0; SameSite=Lax'
    ]);
    return;
  }

  /* 后台 */
  if (pathname === '/admin/login') {
    if (req.method === 'GET') {
      if (isAdmin(req)) { redirect(res, '/admin'); return; }
      const resetOk = u.searchParams.get('reset') === '1' ? '密码已重置，请使用新密码登录' : '';
      htmlSend(res, loginPage('', '', resetOk));
      return;
    }
    if (req.method === 'POST') {
      const l = rateLimit.consume(req, 'login');
      if (!l.ok) { tooMany(res, l, false); return; }
      readBody(req).then(function (body) {
        if (!safeEqual(body.get('csrf') || '', csrf())) {
          htmlSend(res, loginPage('页面已过期，请重试'), 400);
          return;
        }
        const loginName = String(body.get('username') || '').trim().toLowerCase();
        const lock = rateLimit.blocked(req, 'loginFail', loginName);
        if (!lock.ok) { tooMany(res, lock, false); return; }
        const user = findUserByLogin(loginName);
        if (!user || !verifyAdmin(body.get('password') || '', user)) {
          rateLimit.consume(req, 'loginFail', loginName);
          htmlSend(res, loginPage('账号或密码不正确'), 401);
          return;
        }
        rateLimit.clear(req, 'loginFail', loginName);
        const sess = session.createSession(user.uid);
        redirect(res, '/admin', [session.sessionCookie(sess.token)]);
      });
      return;
    }
  }

  /* 注册：成功后直接登录（需在站点设置中开启注册） */
  if (pathname === '/admin/register') {
    if (opt('registerEnabled', '0') !== '1') { redirect(res, '/admin/login'); return; }
    if (req.method === 'GET') { redirect(res, '/admin/login'); return; }
    if (req.method === 'POST') {
      const l = rateLimit.consume(req, 'register');
      if (!l.ok) { tooMany(res, l, false); return; }
      readBody(req).then(function (body) {
        if (!safeEqual(body.get('csrf') || '', csrf())) {
          htmlSend(res, loginPage('页面已过期，请重试', 'register'), 400);
          return;
        }
        const username = (body.get('username') || '').trim();
        const nickname = (body.get('nickname') || '').trim() || username;
        const mail = (body.get('mail') || '').trim();
        const password = body.get('password') || '';
        const confirm = body.get('password2') || '';
        const mailOn = mailConfigured();
        if (!validUsername(username)) { htmlSend(res, loginPage('账号需为 2-20 位字母、数字、下划线或中文', 'register'), 400); return; }
        if (nameTaken(username)) {
          htmlSend(res, loginPage('该账号已被注册', 'register'), 400);
          return;
        }
        if (nickname !== username && nameTaken(nickname)) {
          htmlSend(res, loginPage('该昵称已被其他账号使用', 'register'), 400);
          return;
        }
        if (mailOn && !mail) { htmlSend(res, loginPage('请填写邮箱以接收验证码', 'register'), 400); return; }
        if (mail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) { htmlSend(res, loginPage('邮箱格式不正确', 'register'), 400); return; }
        if (mailTaken(mail)) { htmlSend(res, loginPage('该邮箱已被其他账号使用', 'register'), 400); return; }
        if (password.length < 8) { htmlSend(res, loginPage('密码至少 8 位', 'register'), 400); return; }
        if (password !== confirm) { htmlSend(res, loginPage('两次输入的密码不一致', 'register'), 400); return; }
        if (mailOn) {
          const badCode = checkMailCode('register', mail, body.get('code') || '');
          if (badCode) { htmlSend(res, loginPage(badCode, 'register'), 400); return; }
        }
        const pwd = makeAdmin(password);
        const user = {
          uid: state.nextUid++,
          username: username,
          nickname: nickname,
          mail: mail,
          salt: pwd.salt,
          hash: pwd.hash,
          role: 'user',
          created: Math.floor(Date.now() / 1000)
        };
        state.users.push(user);
        saveState();
        const sess = session.createSession(user.uid);
        redirect(res, '/admin', [session.sessionCookie(sess.token)]);
      });
      return;
    }
  }

  /* 人机验证图形验证码（获取邮箱验证码前必须通过） */
  if (req.method === 'GET' && pathname === '/admin/captcha') {
    const l = rateLimit.consume(req, 'captcha');
    if (!l.ok) { tooMany(res, l, true); return; }
    jsonSend(res, issueCaptcha());
    return;
  }

  /* 发送邮箱验证码（注册 / 找回密码） */
  if (req.method === 'POST' && pathname === '/admin/mail-code') {
    const l = rateLimit.consume(req, 'mailCode');
    if (!l.ok) { tooMany(res, l, true); return; }
    readBody(req).then(function (body) {
      if (!safeEqual(body.get('csrf') || '', csrf())) { jsonSend(res, { error: '页面已过期，请刷新后重试' }); return; }
      if (opt('captchaEnabled', '0') === '1') {
        const badCaptcha = checkCaptcha(body.get('captchaId'), body.get('captcha'));
        if (badCaptcha) { jsonSend(res, { error: badCaptcha }); return; }
      }
      const scene = body.get('scene') === 'reset' ? 'reset' : 'register';
      const mail = String(body.get('mail') || '').trim();
      if (!mailConfigured()) { jsonSend(res, { error: '站点尚未开启邮件功能' }); return; }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) { jsonSend(res, { error: '请填写正确的邮箱地址' }); return; }
      if (scene === 'register') {
        if (opt('registerEnabled', '0') !== '1') { jsonSend(res, { error: '站点未开放注册' }); return; }
        if (mailTaken(mail)) { jsonSend(res, { error: '该邮箱已被其他账号使用' }); return; }
      } else if (!findUserByMail(mail)) {
        jsonSend(res, { error: '该邮箱未注册' });
        return;
      }
      const issued = issueMailCode(scene, mail);
      if (issued.error) { jsonSend(res, { error: issued.error }); return; }
      sendMail(mail, '【' + opt('title', 'FriendCircle') + '】邮箱验证码', codeMailHtml(issued.code, scene))
        .then(function () { jsonSend(res, { ok: 1, message: '验证码已发送，请查收邮件（含垃圾箱）' }); })
        .catch(function (e) {
          dropMailCode(scene, mail);
          console.error('验证码邮件发送失败：' + (e && e.message ? e.message : e));
          jsonSend(res, { error: '邮件发送失败：' + (e && e.message ? e.message : '请检查 SMTP 配置') });
        });
    });
    return;
  }

  /* 找回密码页面 */
  if (pathname === '/admin/forgot') {
    if (req.method === 'GET') {
      if (isAdmin(req)) { redirect(res, '/admin'); return; }
      htmlSend(res, forgotPage(''));
      return;
    }
  }

  /* 邮箱验证码重置密码 */
  if (req.method === 'POST' && pathname === '/admin/reset') {
    const l = rateLimit.consume(req, 'reset');
    if (!l.ok) { tooMany(res, l, false); return; }
    readBody(req).then(function (body) {
      if (!safeEqual(body.get('csrf') || '', csrf())) { htmlSend(res, forgotPage('页面已过期，请重试'), 400); return; }
      const mail = String(body.get('mail') || '').trim();
      const code = String(body.get('code') || '').trim();
      const password = body.get('password') || '';
      const confirm = body.get('password2') || '';
      if (!mailConfigured()) { htmlSend(res, forgotPage('站点未开启邮件功能，请联系管理员重置密码'), 400); return; }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) { htmlSend(res, forgotPage('邮箱格式不正确'), 400); return; }
      const target = findUserByMail(mail);
      if (!target) { htmlSend(res, forgotPage('该邮箱未注册'), 400); return; }
      if (!code) { htmlSend(res, forgotPage('请填写邮箱验证码'), 400); return; }
      if (password.length < 8) { htmlSend(res, forgotPage('新密码至少 8 位'), 400); return; }
      if (password !== confirm) { htmlSend(res, forgotPage('两次输入的密码不一致'), 400); return; }
      const badCode = checkMailCode('reset', mail, code);
      if (badCode) { htmlSend(res, forgotPage(badCode), 400); return; }
      const pwd = makeAdmin(password);
      target.salt = pwd.salt;
      target.hash = pwd.hash;
      saveState();
      session.deleteUserSessions(target.uid);
      redirect(res, '/admin/login?reset=1');
    });
    return;
  }

  /* 本站 Meting API：公开 GET，供 APlayer data-api 实时拉取 */
  if (pathname === '/meting/api') {
    handleMetingApi(req, res, u);
    return;
  }

  /* 解析工具：公开访问，不校验登录 */
  if (req.method === 'GET' && pathname === '/tools') {
    htmlSend(res, adminToolsPage());
    return;
  }
  if (req.method === 'GET' && pathname === '/tools/mpd') {
    try {
      const xml = await biliMpd(req);
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/dash+xml; charset=utf-8');
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Cache-Control', 'no-store');
      res.end(xml);
    } catch (e) {
      res.statusCode = 502;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Cache-Control', 'no-store');
      res.end('MPD 生成失败：' + (e && e.message ? e.message : '网络错误'));
    }
    return;
  }
  if (req.method === 'POST' && pathname === '/tools/parse') {
    handleToolParse(req, res);
    return;
  }
  /* 链接预览：公开只读，服务端代为抓取 og 信息（含 SSRF 防护与限流） */
  if (req.method === 'GET' && pathname === '/tools/link-preview') {
    const rate = rateLimit.consume(req, 'linkPreview');
    if (!rate.ok) { tooMany(res, rate, true); return; }
    const meta = await fetchLinkMeta(u.searchParams.get('url') || '');
    jsonSend(res, 200, meta, { 'Cache-Control': 'public, max-age=3600' });
    return;
  }
  if (pathname === '/admin/logout') {
    session.deleteSession(req);
    redirect(res, '/admin', [session.clearSessionCookie()]);
    return;
  }

  if (pathname.indexOf('/admin') === 0) {
    const user = currentUser(req);
    if (!user) {
      redirect(res, '/admin/login');
      return;
    }

    if (pathname === '/admin/comments' && req.method === 'GET') {
      htmlSend(res, adminCommentsPage('', user, u.searchParams));
      return;
    }
    const commentEditMatch = pathname.match(/^\/admin\/comment-edit\/(\d+)$/);
    if (commentEditMatch && req.method === 'GET') {
      const me = currentUser(req);
      const c = state.comments.find(function (x) { return x.coid === Number(commentEditMatch[1]); });
      const post = c ? state.posts.find(function (p) { return p.cid === c.cid; }) : null;
      if (!c) { htmlSend(res, adminShell('未找到', adminTop(me) + '<div class="card">评论不存在</div>'), 404); return; }
      if (!canManagePost(me, post)) {
        htmlSend(res, adminShell('无权访问', adminTop(me) + '<div class="card">你只能编辑自己动态下的评论</div>'), 403);
        return;
      }
      htmlSend(res, adminCommentEditPage(c, post, '', me, u.searchParams.get('back')));
      return;
    }
    if (pathname === '/admin/users' && req.method === 'GET') {
      if (!isSuper(user)) { redirect(res, '/admin'); return; }
      htmlSend(res, adminUsersPage(
        u.searchParams.get('err') === 'last' ? '至少需要保留一个管理员账号' : '',
        u.searchParams.get('ok') === '1' ? '已保存' : '',
        user
      ));
      return;
    }
    const userEditMatch = pathname.match(/^\/admin\/user-edit\/(\d+)$/);
    if (userEditMatch && req.method === 'GET') {
      if (!isSuper(user)) { redirect(res, '/admin'); return; }
      const target = findUser(userEditMatch[1]);
      if (!target) { htmlSend(res, adminShell('未找到', adminTop(user) + '<div class="card">账号不存在</div>'), 404); return; }
      htmlSend(res, adminUserEditPage(target, '', user));
      return;
    }
    if (pathname === '/admin/posts' && req.method === 'GET') {
      htmlSend(res, adminPostsPage(user));
      return;
    }
    if (pathname === '/admin' && req.method === 'GET') {
      htmlSend(res, adminEditor(null, '', user));
      return;
    }
    if (pathname === '/admin/settings' && req.method === 'GET') {
      if (!isSuper(user)) { redirect(res, '/admin/account'); return; }
      htmlSend(res, adminSettingsPage('', u.searchParams.get('ok') === '1', user));
      return;
    }
    if (pathname === '/admin/collect' && req.method === 'GET') {
      collectSearch(req, res, u);
      return;
    }
    if (pathname === '/admin/account' && req.method === 'GET') {
      htmlSend(res, adminAccountPage('', u.searchParams.get('ok') === '1' ? '资料已更新' : '', user));
      return;
    }
    if (pathname === '/admin/new' && req.method === 'GET') {
      htmlSend(res, adminEditor(null, '', user));
      return;
    }
    if (pathname === '/admin/password' && req.method === 'GET') {
      redirect(res, '/admin/account');
      return;
    }
    if (pathname === '/admin/password' && req.method === 'POST') {
      readBody(req).then(function (body) {
        const me = currentUser(req);
        if (!me) { redirect(res, '/admin/login'); return; }
        if (!safeEqual(body.get('csrf') || '', csrf())) {
          htmlSend(res, adminAccountPage('页面已过期，请重试', '', me));
          return;
        }
        if (!verifyAdmin(body.get('current') || '', me)) {
          htmlSend(res, adminAccountPage('当前密码不正确', '', me));
          return;
        }
        const next = body.get('next') || '';
        if (next.length < 8) {
          htmlSend(res, adminAccountPage('新密码至少 8 位', '', me));
          return;
        }
        if (next !== (body.get('confirm') || '')) {
          htmlSend(res, adminAccountPage('两次输入的新密码不一致', '', me));
          return;
        }
        const pwd = makeAdmin(next);
        me.salt = pwd.salt;
        me.hash = pwd.hash;
        saveState();
        session.deleteUserSessions(me.uid, session.currentToken(req));
        redirect(res, '/admin/account?ok=1');
      });
      return;
    }
    if (pathname === '/admin/profile' && req.method === 'POST') {
      readBody(req).then(function (body) {
        const me = currentUser(req);
        if (!me) { redirect(res, '/admin/login'); return; }
        if (!safeEqual(body.get('csrf') || '', csrf())) {
          htmlSend(res, adminAccountPage('页面已过期，请重试', '', me));
          return;
        }
        const nickname = (body.get('nickname') || '').trim();
        const mail = (body.get('mail') || '').trim();
        const avatar = (body.get('avatar') || '').trim();
        if (!nickname) { htmlSend(res, adminAccountPage('昵称不能为空', '', me)); return; }
        if (nameTaken(nickname, me.uid)) { htmlSend(res, adminAccountPage('该昵称已被其他账号使用', '', me)); return; }
        if (mail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) {
          htmlSend(res, adminAccountPage('邮箱格式不正确', '', me));
          return;
        }
        if (mailTaken(mail, me.uid)) { htmlSend(res, adminAccountPage('该邮箱已被其他账号使用', '', me)); return; }
        if (avatar && !userAvatarUrl({ avatar: avatar })) {
          htmlSend(res, adminAccountPage('自定义头像地址需为站内路径或 http(s) 图片地址', '', me));
          return;
        }
        const oldMail = me.mail;
        me.nickname = nickname;
        me.mail = mail;
        me.avatar = avatar;
        syncUserContent(state, me, nickname, mail, [oldMail]);
        saveState();
        redirect(res, '/admin/account?ok=1');
      });
      return;
    }
    const editMatch = pathname.match(/^\/admin\/edit\/(\d+)$/);
    if (editMatch && req.method === 'GET') {
      const me = currentUser(req);
      const post = state.posts.find(function (p) { return p.cid === Number(editMatch[1]); });
      if (!post) { htmlSend(res, adminShell('未找到', adminTop(me) + '<div class="card">动态不存在</div>'), 404); return; }
      if (!canManagePost(me, post)) {
        htmlSend(res, adminShell('无权访问', adminTop(me) + '<div class="card">你只能编辑自己的动态</div>'), 403);
        return;
      }
      htmlSend(res, adminEditor(post, '', me));
      return;
    }
    if (pathname === '/admin/save' && req.method === 'POST') {
      readBody(req).then(function (body) {
        const me = currentUser(req);
        if (!me) { redirect(res, '/admin/login'); return; }
        if (!safeEqual(body.get('csrf') || '', csrf())) {
          htmlSend(res, adminEditor(null, '页面已过期，请重试', me));
          return;
        }
        const title = (body.get('title') || '').trim();
        const text = body.get('text') || '';
        if (!title) { htmlSend(res, adminEditor(null, '标题不能为空', me)); return; }
        const cid = Number(body.get('cid') || 0);
        if (cid) {
          const post = state.posts.find(function (p) { return p.cid === cid; });
          if (!post) { htmlSend(res, adminEditor(null, '动态不存在', me)); return; }
          if (!canManagePost(me, post)) { htmlSend(res, adminEditor(null, '你只能编辑自己的动态', me), 403); return; }
          post.title = title;
          post.text = text;
          post.location = (body.get('location') || '').trim();
          post.commentsOpen = body.get('commentsOpen') === '1';
          post.hidden = body.get('hidden') === '1';
          const clearEnc = body.get('clearEnc') === '1';
          const newPwd = body.get('encPassword') || '';
          if (clearEnc || newPwd) {
            if (!clearEnc && newPwd) {
              const h = postAccess.hashPassword(newPwd);
              post.encSalt = h.salt;
              post.encHash = h.hash;
            } else {
              delete post.encSalt;
              delete post.encHash;
            }
          }
        } else {
          const nextCid = state.posts.reduce(function (m, p) { return Math.max(m, p.cid); }, 0) + 1;
          const newPost = {
            cid: nextCid,
            uid: me.uid,
            title: title,
            slug: 'post-' + nextCid,
            location: (body.get('location') || '').trim(),
            created: Math.floor(Date.now() / 1000),
            author: me.nickname || me.username,
            mail: me.mail || '',
            commentsOpen: body.get('commentsOpen') === '1',
            hidden: body.get('hidden') === '1',
            text: text
          };
          const newPwd = body.get('encPassword') || '';
          if (newPwd) {
            const h = postAccess.hashPassword(newPwd);
            newPost.encSalt = h.salt;
            newPost.encHash = h.hash;
          }
          state.posts.push(newPost);
        }
        saveState();
        redirect(res, '/admin/posts');
      });
      return;
    }
    if (pathname === '/admin/delete' && req.method === 'POST') {
      readBody(req).then(function (body) {
        const me = currentUser(req);
        if (!safeEqual(body.get('csrf') || '', csrf())) { redirect(res, '/admin/posts'); return; }
        if (!me) { redirect(res, '/admin/login'); return; }
        const cid = Number(body.get('cid') || 0);
        const post = state.posts.find(function (p) { return p.cid === cid; });
        if (!canManagePost(me, post)) { redirect(res, '/admin/posts'); return; }
        state.posts = state.posts.filter(function (p) { return p.cid !== cid; });
        state.comments = state.comments.filter(function (c) { return c.cid !== cid; });
        delete state.likes[String(cid)];
        if (state.likeVoters) delete state.likeVoters[String(cid)];
        saveState();
        redirect(res, '/admin/posts');
      });
      return;
    }
    if (pathname === '/admin/comment-update' && req.method === 'POST') {
      readBody(req).then(function (body) {
        const me = currentUser(req);
        const back = commentBack(body.get('back'));
        if (!me) { redirect(res, '/admin/login'); return; }
        if (!safeEqual(body.get('csrf') || '', csrf())) { redirect(res, back); return; }
        const coid = Number(body.get('coid') || 0);
        const c = state.comments.find(function (x) { return x.coid === coid; });
        const post = c ? state.posts.find(function (p) { return p.cid === c.cid; }) : null;
        if (!c || !canManagePost(me, post)) { redirect(res, back); return; }
        const text = (body.get('text') || '').trim();
        if (!text) {
          htmlSend(res, adminCommentEditPage(c, post, '评论内容不能为空', me, back));
          return;
        }
        if (text.length > 2000) {
          htmlSend(res, adminCommentEditPage(c, post, '评论内容不能超过 2000 字', me, back));
          return;
        }
        c.text = text;
        saveState();
        redirect(res, back);
      });
      return;
    }
    if (pathname === '/admin/user-update' && req.method === 'POST') {
      readBody(req).then(function (body) {
        const me = currentUser(req);
        if (!me || !isSuper(me)) { redirect(res, '/admin'); return; }
        if (!safeEqual(body.get('csrf') || '', csrf())) { redirect(res, '/admin/users'); return; }
        const target = findUser(Number(body.get('uid') || 0));
        if (!target) { redirect(res, '/admin/users'); return; }
        const nickname = (body.get('nickname') || '').trim();
        const mail = (body.get('mail') || '').trim();
        const password = body.get('password') || '';
        if (!nickname) { htmlSend(res, adminUserEditPage(target, '昵称不能为空', me)); return; }
        if (nameTaken(nickname, target.uid)) { htmlSend(res, adminUserEditPage(target, '该昵称已被其他账号使用', me)); return; }
        if (mail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) { htmlSend(res, adminUserEditPage(target, '邮箱格式不正确', me)); return; }
        if (mailTaken(mail, target.uid)) { htmlSend(res, adminUserEditPage(target, '该邮箱已被其他账号使用', me)); return; }
        if (password && password.length < 8) { htmlSend(res, adminUserEditPage(target, '密码至少 8 位', me)); return; }
        let role = target.role;
        if (Number(target.uid) !== Number(me.uid)) {
          role = body.get('role') === 'admin' ? 'admin' : 'user';
          if (target.role === 'admin' && role !== 'admin' && state.users.filter(function (x) { return x.role === 'admin'; }).length <= 1) {
            htmlSend(res, adminUserEditPage(target, '至少需要保留一个管理员账号', me));
            return;
          }
        }
        const oldMail = target.mail;
        target.nickname = nickname;
        target.mail = mail;
        const prevRole = target.role;
        target.role = role;
        if (password) {
          const pwd = makeAdmin(password);
          target.salt = pwd.salt;
          target.hash = pwd.hash;
        }
        syncUserContent(state, target, nickname, mail, [oldMail]);
        saveState();
        if (password || (Number(target.uid) !== Number(me.uid) && prevRole !== role)) {
          session.deleteUserSessions(target.uid, Number(target.uid) === Number(me.uid) ? session.currentToken(req) : '');
        }
        redirect(res, '/admin/users?ok=1');
      });
      return;
    }
    if (pathname === '/admin/user-delete' && req.method === 'POST') {
      readBody(req).then(function (body) {
        const me = currentUser(req);
        if (!me || !isSuper(me)) { redirect(res, '/admin'); return; }
        if (!safeEqual(body.get('csrf') || '', csrf())) { redirect(res, '/admin/users'); return; }
        const target = findUser(Number(body.get('uid') || 0));
        if (!target || Number(target.uid) === Number(me.uid)) { redirect(res, '/admin/users'); return; }
        if (target.role === 'admin' && state.users.filter(function (x) { return x.role === 'admin'; }).length <= 1) {
          redirect(res, '/admin/users?err=last');
          return;
        }
        const cids = state.posts.filter(function (p) { return Number(p.uid) === Number(target.uid); })
          .map(function (p) { return p.cid; });
        state.users = state.users.filter(function (x) { return Number(x.uid) !== Number(target.uid); });
        state.posts = state.posts.filter(function (p) { return Number(p.uid) !== Number(target.uid); });
        state.comments = state.comments.filter(function (c) { return cids.indexOf(c.cid) === -1; });
        cids.forEach(function (cid) {
          delete state.likes[String(cid)];
          if (state.likeVoters) delete state.likeVoters[String(cid)];
        });
        saveState();
        session.deleteUserSessions(target.uid);
        redirect(res, '/admin/users?ok=1');
      });
      return;
    }
    if (pathname === '/admin/comment-status' && req.method === 'POST') {
      readBody(req).then(function (body) {
        const back = commentBack(body.get('back'));
        if (!safeEqual(body.get('csrf') || '', csrf())) { redirect(res, back); return; }
        const me = currentUser(req);
        const coid = Number(body.get('coid') || 0);
        const status = body.get('status') === 'pending' ? 'pending' : 'approved';
        const c = state.comments.find(function (x) { return x.coid === coid; });
        const post = c ? state.posts.find(function (p) { return p.cid === c.cid; }) : null;
        if (c && canManagePost(me, post)) {
          const was = c.status;
          c.status = status;
          saveState();
          /* 审核通过时补发提醒；此前 pending 不通知，避免绕过审核 */
          if (was !== 'approved' && status === 'approved' && post) {
            notifyCommentMail(post, c, c.parent, publicOrigin(req));
          }
        }
        redirect(res, back);
      });
      return;
    }
    if (pathname === '/admin/comment-delete' && req.method === 'POST') {
      readBody(req).then(function (body) {
        const back = commentBack(body.get('back'));
        if (!safeEqual(body.get('csrf') || '', csrf())) { redirect(res, back); return; }
        const me = currentUser(req);
        const coid = Number(body.get('coid') || 0);
        const c = state.comments.find(function (x) { return x.coid === coid; });
        const post = c ? state.posts.find(function (p) { return p.cid === c.cid; }) : null;
        if (c && canManagePost(me, post)) {
          state.comments = state.comments.filter(function (x) { return x.coid !== coid; });
          saveState();
        }
        redirect(res, back);
      });
      return;
    }
    if (pathname === '/admin/settings' && req.method === 'POST') {
      readBody(req).then(function (body) {
        const me = currentUser(req);
        if (!me || !isSuper(me)) { redirect(res, '/admin'); return; }
        if (!safeEqual(body.get('csrf') || '', csrf())) { redirect(res, '/admin/settings'); return; }
        /* 分容器提交：只更新当前表单实际包含的字段，避免互相覆盖 */
        const has = function (k) { return body.has(k); };
        ['title', 'signature', 'cover', 'logo', 'bgm', 'friends'].forEach(function (k) {
          if (has(k)) state.site[k] = String(body.get(k) || '').trim();
        });
        /* 订阅源频道描述跟随后台个性签名 */
        if (has('signature')) state.site.description = state.site.signature;
        if (has('profileMode')) state.site.profileMode = body.get('profileMode') === 'site' ? 'site' : 'admin';
        if (has('avatarSource')) {
          const src = String(body.get('avatarSource') || '').trim();
          state.site.avatarSource = ['gravatar', 'cravatar', 'weavatar', 'loli', 'lty', 'gravatarCn', 'sep', 'zeruns', 'qbox', 'helingqi'].indexOf(src) !== -1 ? src : 'gravatar';
        }
        if (has('coverType')) {
          state.site.coverType = ['auto', 'image', 'video'].indexOf(body.get('coverType')) !== -1 ? body.get('coverType') : 'auto';
        }
        if (has('darkMode')) {
          state.site.darkMode = ['auto', 'light', 'dark'].indexOf(body.get('darkMode')) !== -1 ? body.get('darkMode') : 'auto';
        }
        if (has('inlineComments')) state.site.inlineComments = Math.max(1, Number(body.get('inlineComments')) || 5);
        if (has('counterEnabled')) state.site.counterEnabled = body.get('counterEnabled') === '0' ? '0' : '1';
        if (has('rssEnabled')) state.site.rssEnabled = body.get('rssEnabled') === '1' ? '1' : '0';
        if (has('registerEnabled')) state.site.registerEnabled = body.get('registerEnabled') === '1' ? '1' : '0';
        if (has('commentReview')) state.site.commentReview = body.get('commentReview') === '1' ? '1' : '0';
        if (has('loginBg')) state.site.loginBg = String(body.get('loginBg') || '').trim();
        if (has('biliCookie')) state.site.biliCookie = String(body.get('biliCookie') || '').trim();
        if (has('collectEnabled')) state.site.collectEnabled = body.get('collectEnabled') === '1' ? '1' : '0';
        if (has('collectApi')) state.site.collectApi = String(body.get('collectApi') || '').trim();
        if (has('collectParse')) state.site.collectParse = String(body.get('collectParse') || '').trim();
        if (has('counterPosition')) {
          const pos = body.get('counterPosition');
          state.site.counterPosition = ['bottom-right', 'bottom-left', 'top-right', 'top-left'].indexOf(pos) !== -1 ? pos : 'bottom-right';
        }
        if (has('counterRefresh')) state.site.counterRefresh = Math.max(0, Number(body.get('counterRefresh')) || 0);
        /* 前端库来源：jsDelivr / cdnjs / 本地 / 自定义 CDN（自定义只需一个根地址 + 路径格式） */
        if (has('libSource')) state.site.libSource = normalizeSource(body.get('libSource'));
        if (has('libCdnFlavor')) state.site.libCdnFlavor = normalizeFlavor(body.get('libCdnFlavor'));
        if (has('libCdnBase')) {
          state.site.libCdnBase = normalizeBase(body.get('libCdnBase'), CDN_DEFAULTS[normalizeFlavor(state.site.libCdnFlavor)]);
        }
        /* 邮件通知（SMTP）：先用待写入的值校验，避免校验失败时已改动内存状态 */
        if (has('mailEnabled')) {
          const mailOn = body.get('mailEnabled') === '1' ? '1' : '0';
          const nextHost = has('smtpHost') ? String(body.get('smtpHost') || '').trim() : state.site.smtpHost;
          const nextUser = has('smtpUser') ? String(body.get('smtpUser') || '').trim() : state.site.smtpUser;
          const nextFrom = has('smtpFrom') ? String(body.get('smtpFrom') || '').trim() : state.site.smtpFrom;
          if (mailOn === '1' && !nextHost) {
            htmlSend(res, adminSettingsPage('已开启邮件功能，请填写 SMTP 服务器', '', me));
            return;
          }
          if (mailOn === '1' && !(nextFrom || nextUser)) {
            htmlSend(res, adminSettingsPage('已开启邮件功能，请填写发件人邮箱或 SMTP 账号', '', me));
            return;
          }
        }
        if (has('mailEnabled')) state.site.mailEnabled = body.get('mailEnabled') === '1' ? '1' : '0';
        if (has('captchaEnabled')) state.site.captchaEnabled = body.get('captchaEnabled') === '1' ? '1' : '0';
        if (has('notifyComment')) state.site.notifyComment = body.get('notifyComment') === '0' ? '0' : '1';
        if (has('notifyReply')) state.site.notifyReply = body.get('notifyReply') === '0' ? '0' : '1';
        if (has('smtpHost')) state.site.smtpHost = String(body.get('smtpHost') || '').trim();
        if (has('smtpPort')) state.site.smtpPort = Math.max(1, Number(body.get('smtpPort')) || 465);
        if (has('smtpSecure')) {
          state.site.smtpSecure = ['ssl', 'starttls', 'none'].indexOf(body.get('smtpSecure')) !== -1 ? body.get('smtpSecure') : 'ssl';
        }
        if (has('smtpUser')) state.site.smtpUser = String(body.get('smtpUser') || '').trim();
        if (has('smtpFrom')) state.site.smtpFrom = String(body.get('smtpFrom') || '').trim();
        if (has('smtpFromName')) state.site.smtpFromName = String(body.get('smtpFromName') || '').trim();
        const newMailPass = String(body.get('smtpPass') || '');
        if (newMailPass) state.site.smtpPass = newMailPass;
        saveState();
        redirect(res, '/admin/settings?ok=1');
      });
      return;
    }

    /* 发送测试邮件 */
    if (pathname === '/admin/mail-test' && req.method === 'POST') {
      readBody(req).then(function (body) {
        const me = currentUser(req);
        if (!me || !isSuper(me)) { redirect(res, '/admin'); return; }
        if (!safeEqual(body.get('csrf') || '', csrf())) { redirect(res, '/admin/settings'); return; }
        const to = String(body.get('to') || '').trim();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
          htmlSend(res, adminSettingsPage('测试收件邮箱格式不正确', '', me));
          return;
        }
        if (!mailConfigured()) {
          htmlSend(res, adminSettingsPage('请先开启邮件功能并填写 SMTP 服务器、发件人邮箱', '', me));
          return;
        }
        sendMail(to, '【测试】' + opt('title', 'FriendCircle') + ' 邮件配置正常',
          mailHtmlWrap('<h2 style="margin:0 0 12px;font-size:18px">邮件配置正常</h2>'
            + '<p style="margin:0">这是一封来自 ' + esc(opt('title', 'FriendCircle')) + ' 的测试邮件，说明 SMTP 配置可用。</p>'))
          .then(function () { htmlSend(res, adminSettingsPage('', '测试邮件已发送至 ' + to, me)); })
          .catch(function (e) { htmlSend(res, adminSettingsPage('邮件发送失败：' + (e && e.message ? e.message : e), '', me)); });
      });
      return;
    }

    htmlSend(res, adminShell('404', adminTop(user) + '<div class="card">页面不存在</div>'), 404);
    return;
  }

  /* 统计 JSON */
  if (u.searchParams.get('counter_stats') === 'json') {
    jsonSend(res, counterStats(), { 'Cache-Control': 'no-store' });
    return;
  }

  /* RSS */
  if (pathname === '/feed.xml') {
    send(res, 200, buildFeed(req), { 'Content-Type': 'text/xml; charset=utf-8' });
    return;
  }

  /* 加密动态解锁 */
  const unlockMatch = pathname.match(/^\/post\/(\d+)\/unlock$/);
  if (unlockMatch && req.method === 'POST') {
    const l = rateLimit.consume(req, 'unlock');
    if (!l.ok) { tooMany(res, l); return; }
    readBody(req).then(function (body) {
      const cid = Number(unlockMatch[1]);
      const post = state.posts.find(function (p) { return p.cid === cid; });
      if (!post || Number(body.get('cid') || 0) !== cid) { notFound(req, res); return; }
      const back = postAccess.safeBack(body.get('back'), '/post/' + cid + '/');
      const ajax = body.get('ajax') === '1' || String(req.headers['x-requested-with'] || '') === 'XMLHttpRequest';
      if (!safeEqual(body.get('csrf') || '', csrf())) {
        const msg = '页面已过期，请重试';
        if (ajax) { jsonSend(res, 400, { ok: false, error: msg }); return; }
        htmlSend(res, shell({ archiveTitle: '加密动态', body: unlockPage(post, msg, requestCtx(req), back), user: currentUser(req) }), 400);
        return;
      }
      if (!postAccess.verifyPassword(post, body.get('password') || '')) {
        const msg = '密码不正确，请重试';
        if (ajax) { jsonSend(res, 403, { ok: false, error: msg }); return; }
        htmlSend(res, shell({ archiveTitle: '加密动态', body: unlockPage(post, msg, requestCtx(req), back), user: currentUser(req) }), 403);
        return;
      }
      if (ajax) { jsonSend(res, { ok: true, back: back }, { 'Set-Cookie': postAccess.unlockCookie(cid) }); return; }
      redirect(res, back, [postAccess.unlockCookie(cid)]);
    });
    return;
  }

  /* 详情 */
  const postMatch = pathname.match(/^\/post\/(\d+)$/);
  if (postMatch) {
    const post = state.posts.find(function (p) { return p.cid === Number(postMatch[1]); });
    if (!post) { notFound(req, res); return; }
    const me = currentUser(req);
    /* 隐藏动态：未登录访客一律 404，不泄露存在 */
    if (postAccess.isHidden(post) && !postAccess.canBypassHidden(me)) { notFound(req, res); return; }
    /* 加密动态：未解锁且非作者/超管时显示解锁表单，不渲染正文 */
    const ctx = requestCtx(req);
    if (postAccess.isEncrypted(post) && !postAccess.canBypassLock(me, post)
      && !postAccess.isUnlocked(parseCookies(req), post.cid)) {
      const body = unlockPage(post, '', ctx);
      htmlSend(res, shell({ archiveTitle: '加密动态', body: body, user: currentUser(req) }));
      return;
    }
    recordVisit(req);
    const body = '<div class="fc-detail-bar"><a class="fc-detail-back" href="/">'
      + '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6" /></svg>返回</a>'
      + '<span class="fc-detail-title">详情</span></div>'
      + cardHtml(post, true, ctx)
      + '<div class="footer"><span class="footer-text">没有更多了</span></div>';
    htmlSend(res, shell({ archiveTitle: post.title, body: body, user: currentUser(req) }));
    return;
  }

  /* 独立页面 */
  const pageMatch = pathname.match(/^\/page\/([^/]+)$/);
  if (pageMatch) {
    const slug = pageMatch[1];
    const page = state.pages.find(function (p) { return p.slug === slug; });
    if (!page) { notFound(req, res); return; }
    recordVisit(req);
    const content = owoReplace(linkBlank(markdownToHtml(mediaParse(page.text))));
    const body = '<div class="fc-detail-bar"><a class="fc-detail-back" href="/">'
      + '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6" /></svg>返回</a>'
      + '<span class="fc-detail-title">' + esc(page.title) + '</span></div>'
      + '<article class="fc-card fc-page-card"><div class="fc-card-body"><div class="fc-card-head">'
      + '<div class="fc-card-name"><p>' + esc(page.title) + '</p></div>'
      + '<span class="fc-text fc-page-text">' + content + '</span>'
      + '</div></div></article>'
      + '<div class="footer"><span class="footer-text">没有更多了</span></div>';
    htmlSend(res, shell({ archiveTitle: page.title, body: body, user: currentUser(req) }));
    return;
  }

  /* 归档 / 首页 / 搜索：隐藏动态对未登录访客不可见 */
  let posts = postAccess.visiblePosts(state.posts, currentUser(req));
  let archiveTitle = '';
  let isIndex = true;
  const search = u.searchParams.get('s') || '';
  let filterQuery = '';

  if (search) {
    isIndex = false;
    archiveTitle = '搜索：' + search;
    const kw = search.toLowerCase();
    const me = currentUser(req);
    const cookies = parseCookies(req);
    posts = posts.filter(function (p) {
      /* 未解锁的加密动态仅按标题匹配，避免正文关键词侧信道泄露 */
      const body = postAccess.canReadBody(me, cookies, p) ? postSearchText(p) : '';
      return (p.title + ' ' + body).toLowerCase().indexOf(kw) !== -1;
    });
    filterQuery = 's=' + encodeURIComponent(search);
  } else if (pathname.indexOf('/date/') === 0) {
    isIndex = false;
    const parts = pathname.slice('/date/'.length).split('/');
    const ym = parts[0] + (parts[1] ? '-' + parts[1] : '');
    archiveTitle = ym;
    posts = posts.filter(function (p) { return fmtDate(p.created).indexOf(ym) === 0; });
  } else if (pathname.indexOf('/author/') === 0) {
    isIndex = false;
    const name = pathname.slice('/author/'.length);
    archiveTitle = name + ' 的动态';
    posts = posts.filter(function (p) { return (p.author || '') === name; });
  } else if (pathname !== '/' && pathname !== '') {
    notFound(req, res);
    return;
  }

  if (!pathname.match(/^\/date\//) && !pathname.match(/^\/author\//) && pathname !== '/' && pathname !== '') {
    notFound(req, res);
    return;
  }

  recordVisit(req);

  posts.sort(function (a, b) { return b.created - a.created; });
  const totalPages = Math.max(1, Math.ceil(posts.length / PAGE_SIZE));
  let page = Math.max(1, parseInt(u.searchParams.get('page'), 10) || 1);
  if (page > totalPages) page = totalPages;
  const slice = posts.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const ctx = requestCtx(req);
  const basePath = isIndex ? '/' : pathname;
  const body = listBody(slice, page, totalPages, archiveTitle, isIndex, filterQuery, ctx, basePath);
  htmlSend(res, shell({ archiveTitle: archiveTitle, body: body, user: currentUser(req) }));
}

function notFound(req, res) {
  const body = '<div class="fc-detail-bar"><a class="fc-detail-back" href="/">返回</a><span class="fc-detail-title">404</span></div>'
    + '<div class="fc-empty">页面不存在</div>';
  htmlSend(res, shell({ archiveTitle: '404', body: body, user: currentUser(req) }), 404);
}

/* ==================== 点赞 / 评论接口 ==================== */

function handleLike(req, res) {
  readBody(req).then(function (body) {
    const cid = Number(body.get('cid') || 0);
    const cancel = body.get('cancel') === '1';
    const key = String(cid);
    const target = state.posts.find(function (p) { return p.cid === cid; });
    if (!cid || !target) {
      jsonSend(res, { error: '动态不存在' });
      return;
    }
    const me = currentUser(req);
    if (postAccess.isHidden(target) && !postAccess.canBypassHidden(me)
      || postAccess.isEncrypted(target) && !postAccess.canBypassLock(me, target)
        && !postAccess.isUnlocked(parseCookies(req), cid)) {
      jsonSend(res, { error: '动态不存在' });
      return;
    }
    if (!state.likeVoters) state.likeVoters = {};
    if (!state.likeVoters[key]) state.likeVoters[key] = {};
    const voter = voterId(req, res);
    const voted = !!state.likeVoters[key][voter];
    let count = Number(state.likes[key] || 0);
    if (cancel) {
      /* 幂等：未赞或已取消时不再减计数 */
      if (!voted) { jsonSend(res, { count: count, liked: false }); return; }
      delete state.likeVoters[key][voter];
      count = Math.max(0, count - 1);
    } else {
      /* 同一身份重复点赞不累加 */
      if (voted) { jsonSend(res, { count: count, liked: true }); return; }
      state.likeVoters[key][voter] = 1;
      count = count + 1;
    }
    state.likes[key] = count;
    saveState();
    jsonSend(res, { count: count, liked: !cancel });
  });
}

function handleComment(req, res) {
  readBody(req).then(function (body) {
    const cid = Number(body.get('cid') || 0);
    const post = state.posts.find(function (p) { return p.cid === cid; });
    if (!post) { jsonSend(res, { error: '动态不存在' }); return; }
    const viewer = currentUser(req);
    if (postAccess.isHidden(post) && !postAccess.canBypassHidden(viewer)
      || postAccess.isEncrypted(post) && !postAccess.canBypassLock(viewer, post)
        && !postAccess.isUnlocked(parseCookies(req), cid)) {
      jsonSend(res, { error: '动态不存在' });
      return;
    }
    if (!post.commentsOpen) { jsonSend(res, { error: '评论已关闭' }); return; }
    if (!safeEqual(body.get('_') || '', csrf())) {
      jsonSend(res, { error: '页面已过期，请刷新后重试' });
      return;
    }
    const text = (body.get('text') || '').trim();
    const me = currentUser(req);
    const asOwner = !!me;
    let author = (body.get('author') || '').trim();
    let mail = (body.get('mail') || '').trim();
    let url = (body.get('url') || '').trim();
    const parent = Number(body.get('parent') || 0) || 0;
    if (!text) { jsonSend(res, { error: '请输入评论内容' }); return; }
    if (text.length > 2000) { jsonSend(res, { error: '评论内容过长' }); return; }
    if (me) {
      author = me.nickname || me.username;
      mail = me.mail || '';
      url = '';
    } else {
      if (!author) { jsonSend(res, { error: '请填写昵称' }); return; }
      if (!mail) { jsonSend(res, { error: '请填写邮箱' }); return; }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) { jsonSend(res, { error: '邮箱格式不正确' }); return; }
      if (url && !/^https?:\/\//i.test(url)) { jsonSend(res, { error: '网站地址需以 http(s):// 开头' }); return; }
    }

    /* 登录用户（博主/注册账号）发言直接显示；游客评论按站点设置进入审核 */
    const needReview = !asOwner && opt('commentReview', '1') === '1';
    const coid = state.comments.reduce(function (m, c) { return Math.max(m, c.coid); }, 0) + 1;
    const comment = {
      coid: coid,
      cid: cid,
      uid: me ? me.uid : 0,
      author: author.slice(0, 40),
      mail: mail.slice(0, 120),
      url: url.slice(0, 200),
      text: text,
      created: Math.floor(Date.now() / 1000),
      parent: parent,
      status: needReview ? 'pending' : 'approved'
    };
    state.comments.push(comment);
    saveState();
    /* 待审核评论不触发邮件，避免垃圾评论绕过审核直接通知 */
    if (!needReview) notifyCommentMail(post, comment, parent, publicOrigin(req));

    const listAll = body.get('listall') === '1';
    const total = approvedComments(cid).length;
    const limit = listAll ? null : Math.max(1, Number(opt('inlineComments', 5)) || 5);
    const list = commentsHtml(cid, '/post/' + cid + '/', total, limit);

    const cookies = asOwner ? [] : [
      '__typecho_remember_author=' + encodeURIComponent(author) + '; Path=/; Max-Age=2592000; SameSite=Lax',
      '__typecho_remember_mail=' + encodeURIComponent(mail) + '; Path=/; Max-Age=2592000; SameSite=Lax',
      '__typecho_remember_url=' + encodeURIComponent(url) + '; Path=/; Max-Age=2592000; SameSite=Lax'
    ];
    const avatarOut = me ? (userAvatarUrl(me) || (me.mail ? mailAvatar(me.mail) : ownerAvatar())) : mailAvatar(mail);
    jsonSend(res, {
      list: list,
      avatar: avatarOut,
      total: total,
      waiting: needReview ? 1 : 0
    }, cookies.length ? { 'Set-Cookie': cookies } : undefined);
  });
}

module.exports = {
  handleRequest,
  notFound,
  handleLike,
  handleComment
};

},
"src/auth.js": function (module, exports, require) {
'use strict';

const context = require('./context');
const session = require('./session');
const { state } = require('./state');

function findUser(id) {
  return state.users.find(function (u) { return Number(u.uid) === Number(id); }) || null;
}

/* 支持账号或邮箱登录（不区分大小写） */
function findUserByLogin(name) {
  const k = String(name || '').trim().toLowerCase();
  if (!k) return null;
  return state.users.find(function (u) { return String(u.username).toLowerCase() === k; })
    || state.users.find(function (u) { return String(u.mail || '').trim().toLowerCase() === k; })
    || null;
}

/* 按邮箱查找账号（用于找回密码） */
function findUserByMail(mail) {
  const k = String(mail || '').trim().toLowerCase();
  if (!k) return null;
  return state.users.find(function (u) { return String(u.mail || '').trim().toLowerCase() === k; }) || null;
}

function isSuper(user) {
  return !!(user && user.role === 'admin');
}

function currentUser(req) {
  const sess = session.getSession(req);
  if (!sess) return null;
  return findUser(sess.uid);
}

function isAdmin(req) {
  return !!currentUser(req);
}

/* 权限判断：管理员可管理全部，普通账号仅限自己的动态 */
function canManagePost(user, post) {
  return !!user && !!post && (isSuper(user) || Number(post.uid) === Number(user.uid));
}

/* 评论管理页返回地址：只允许回到分页/筛选后的列表，防止开放跳转 */
function commentBack(value) {
  const m = /^\/admin\/comments(?:\?([^#]*))?$/.exec(String(value || ''));
  if (!m) return '/admin/comments';
  const q = new URLSearchParams(m[1] || '');
  const parts = [];
  const status = q.get('status');
  if (status === 'approved' || status === 'pending') parts.push('status=' + status);
  const page = Math.floor(Number(q.get('page') || 0));
  if (page > 1) parts.push('page=' + page);
  return '/admin/comments' + (parts.length ? '?' + parts.join('&') : '');
}

function validUsername(name) {
  return /^[A-Za-z0-9_\u4e00-\u9fa5]{2,20}$/.test(String(name || ''));
}

/* 账号或昵称是否已被占用 */
function nameTaken(name, exceptUid) {
  const k = String(name || '').trim().toLowerCase();
  if (!k) return false;
  return state.users.some(function (u) {
    if (exceptUid != null && Number(u.uid) === Number(exceptUid)) return false;
    return String(u.username).toLowerCase() === k || String(u.nickname || '').toLowerCase() === k;
  });
}

/* 每个会话/匿名访客独立 token；没有请求上下文时返回空串，避免退化为全局固定值 */
function csrf() {
  const ctx = context.current();
  if (!ctx || !ctx.req) return '';
  return session.csrfFor(ctx.req, ctx.res);
}

/* 表单里的 CSRF 隐藏域（13 处表单共用，避免重复拼接） */
function csrfInput() {
  return '<input type="hidden" name="csrf" value="' + csrf() + '">';
}

/* 邮箱是否已被其他账号使用（不区分大小写；空邮箱不占用） */
function mailTaken(mail, exceptUid) {
  const k = String(mail || '').trim().toLowerCase();
  if (!k) return false;
  return state.users.some(function (u) {
    if (exceptUid != null && Number(u.uid) === Number(exceptUid)) return false;
    return String(u.mail || '').trim().toLowerCase() === k;
  });
}

module.exports = {
  findUser,
  findUserByLogin,
  findUserByMail,
  isSuper,
  currentUser,
  isAdmin,
  canManagePost,
  commentBack,
  validUsername,
  nameTaken,
  csrf,
  csrfInput,
  mailTaken
};

},
"src/context.js": function (module, exports, require) {
'use strict';

/* 请求级上下文：让 csrfInput() 等无参视图函数能拿到当前 req/res。
   零依赖，随 build.js 原样打包。 */

const { AsyncLocalStorage } = require('node:async_hooks');

const store = new AsyncLocalStorage();

function run(req, res, fn) {
  return store.run({ req: req, res: res }, fn);
}

function current() {
  return store.getStore() || null;
}

module.exports = {
  run,
  current
};

},
"src/bili.js": function (module, exports, require) {
'use strict';

const https = require('node:https');
const zlib = require('node:zlib');
const { state } = require('./state');
const { assertPublicUrl } = require('./urlSafety');
const { esc } = require('./utils');

const BILI_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_14_6) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
/* B 站解析 Cookie：默认不加载，仅从站点设置读取。
   /b/BVxxxx 短链始终 302 跳转 720P 直链；该 Cookie 仅供正文 MPD 播放 1080P 使用。 */
function biliCookie() {
  return String((state.site && state.site.biliCookie) || '').trim();
}

async function biliGet(url, redirects, extraHeaders) {
  await assertPublicUrl(url, '视频链接');
  return new Promise(function (resolve, reject) {
    const headers = Object.assign({
      'User-Agent': BILI_UA,
      'Accept': 'application/json, text/plain, */*',
      'Accept-Language': 'zh-CN,zh;q=0.9',
      'Referer': 'https://www.bilibili.com/'
    }, biliCookie() ? { 'Cookie': biliCookie() } : {}, extraHeaders || {});
    const req = https.get(url, {
      headers: headers,
      timeout: 12000
    }, function (res) {
      const status = res.statusCode || 0;
      if ([301, 302, 303, 307, 308].indexOf(status) !== -1 && res.headers.location && redirects < 5) {
        res.resume();
        let next;
        try { next = new URL(res.headers.location, url).toString(); } catch (e) { reject(e); return; }
        assertPublicUrl(next, '视频链接')
          .then(function () { resolve(biliGet(next, redirects + 1, extraHeaders)); })
          .catch(reject);
        return;
      }
      const chunks = [];
      res.on('data', function (c) { chunks.push(c); });
      res.on('end', function () {
        let buf = Buffer.concat(chunks);
        try {
          const enc = String(res.headers['content-encoding'] || '');
          if (enc.indexOf('gzip') !== -1) buf = zlib.gunzipSync(buf);
          else if (enc.indexOf('deflate') !== -1) buf = zlib.inflateSync(buf);
          else if (enc.indexOf('br') !== -1) buf = zlib.brotliDecompressSync(buf);
        } catch (e) { /* 保持原始内容 */ }
        resolve({
          status: status,
          headers: res.headers,
          body: buf.toString('utf8'),
          url: url
        });
      });
    });
    req.on('timeout', function () { req.destroy(new Error('请求 B 站超时')); });
    req.on('error', reject);
  });
}

async function biliBvid(input) {
  let u;
  try { u = new URL(input); } catch (e) { return { error: '无效链接' }; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return { error: '无效链接' };
  if (u.hostname === 'b23.tv' || u.hostname === 'www.b23.tv') {
    const r = await biliGet(u.toString(), 0);
    try { u = new URL(r.url); } catch (e) { return { error: '无效链接' }; }
  }
  if (['www.bilibili.com', 'm.bilibili.com', 'bilibili.com'].indexOf(u.hostname) === -1) return { error: '无效链接' };
  const m = u.pathname.match(/\/video\/(BV[0-9A-Za-z]+)/);
  if (!m) return { error: '无效链接' };
  return { bvid: m[1] };
}

/* 从 B 站视频链接提取 BV 号与分集 p（?p=N），供正文播放器转 MPD 使用 */
/* 只把 B 站原始视频页链接转为本站 DASH 清单；
   /b/BVxxx 是解析工具输出的 720P 单文件入口，插入博客时保持普通视频，不转 DASH */
function biliUrlInfo(input) {
  const s = String(input || '');
  const m = s.match(/bilibili\.com\/video\/(BV[0-9A-Za-z]+)/i);
  if (!m) return null;
  let p = 1;
  try {
    const u = new URL(s);
    p = Math.max(1, Math.floor(Number(u.searchParams.get('p') || 1)) || 1);
  } catch (e) { /* 非法 URL 时按第一集处理 */ }
  return { bvid: m[1], p: p };
}

function biliBvidFromUrl(input) {
  const info = biliUrlInfo(input);
  return info ? info.bvid : '';
}

async function biliJson(url) {
  const r = await biliGet(url, 0);
  try { return JSON.parse(r.body); } catch (e) { return null; }
}

async function biliVideoUrl(input, page) {
  const info = await biliBvid(input);
  if (info.error) return info.error;
  const list = await biliJson('https://api.bilibili.com/x/player/pagelist?bvid=' + info.bvid);
  if (!list || list.code !== 0 || !Array.isArray(list.data) || !list.data.length) return '获取视频列表失败';
  if (page > list.data.length) return '选集超出范围';
  const cid = list.data[page - 1].cid;
  const play = await biliJson('https://api.bilibili.com/x/player/playurl?otype=json&fnver=0&fnval=3&player=3&qn=64&bvid='
    + info.bvid + '&cid=' + cid + '&platform=html5&high_quality=1');
  const durl = play && play.data && play.data.durl && play.data.durl[0];
  if (!durl || !durl.url) return '获取视频地址失败';
  return durl.url.replace('upos-hz-mirrorakam.akamaized.net', 'upos-sz-estgoss.bilivideo.com');
}

/* ---------- B 站 DASH（1080P 画面 + 音频 + MPD） ---------- */

function biliDashTrackOk(t) {
  return !!(t && t.baseUrl && t.SegmentBase && t.SegmentBase.Initialization && t.SegmentBase.indexRange);
}

/* 优先 1080P（id=80）AVC（codecid=7），其次 1080P 任意编码，最后取最高画质的 AVC */
function biliPickVideo(list) {
  const all = (list || []).filter(biliDashTrackOk);
  if (!all.length) return null;
  const preferAvc = function (arr) {
    return arr.find(function (v) { return Number(v.codecid) === 7; }) || arr[0];
  };
  const q1080 = all.filter(function (v) { return Number(v.id) === 80; });
  if (q1080.length) return preferAvc(q1080);
  const avcOnly = all.filter(function (v) { return Number(v.codecid) === 7; });
  if (avcOnly.length) return avcOnly.sort(function (a, b) { return Number(b.id) - Number(a.id); })[0];
  return all.sort(function (a, b) { return Number(b.id) - Number(a.id); })[0];
}

/* 音轨：优先 AAC（mp4a），取码率最高的一条 */
function biliPickAudio(list) {
  const all = (list || []).filter(biliDashTrackOk);
  if (!all.length) return null;
  const aac = all.filter(function (a) {
    return /mp4a/i.test(String(a.codecs || '')) || /audio\/mp4/i.test(String(a.mimeType || ''));
  });
  const arr = aac.length ? aac : all;
  return arr.sort(function (a, b) { return Number(b.bandwidth) - Number(a.bandwidth); })[0];
}

/* ===== 直连 CDN（与 Typecho 主题 bili.php 一致）=====
   清单 BaseURL 直接写 B 站 CDN 地址：mcdn 节点天然免 Referer，优先；
   没有 mcdn 时（海外服务器常见 akamaized 等境外节点）并行探测，只保留免 Referer 能取到数据的地址。
   全部探测失败则退回原始候选，交给浏览器逐个尝试。 */
function biliDirectCandidates(t) {
  const all = [];
  if (t && t.baseUrl) all.push(String(t.baseUrl));
  if (t && Array.isArray(t.backupUrl)) {
    t.backupUrl.forEach(function (u) { if (u) all.push(String(u)); });
  }
  const uniq = [];
  all.forEach(function (u) { if (uniq.indexOf(u) === -1) uniq.push(u); });
  return uniq;
}

/* 探测能否免 Referer 直连：Range 取 2 字节。
   206 视为可用；200 只在体积很小时视为可用——节点忽略 Range 返回整文件时判为不可用，
   避免浏览器拿到整文件下载。收到首块即断开，不真正下载。 */
function biliProbeDirect(target) {
  return new Promise(function (resolve) {
    let u;
    try { u = new URL(target); } catch (e) { resolve(false); return; }
    let done = false;
    let timer = null;
    const finish = function () {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try { rq.destroy(); } catch (e) {}
      resolve(false);
    };
    const rq = https.request({
      hostname: u.hostname,
      port: u.port || 443,
      path: u.pathname + u.search,
      method: 'GET',
      servername: u.hostname,
      rejectUnauthorized: false,
      headers: { 'User-Agent': BILI_UA, 'Accept': '*/*', 'Range': 'bytes=0-1' }
    }, function (r) {
      const code = r.statusCode || 0;
      const len = Number(r.headers['content-length'] || 0);
      const ok = code === 206 || (code === 200 && len > 0 && len <= 4096);
      const doneOnce = function () {
        if (done) return;
        done = true;
        clearTimeout(timer);
        try { rq.destroy(); } catch (e) {}
        resolve(ok);
      };
      r.on('data', doneOnce);
      r.on('end', doneOnce);
      r.on('error', function () { if (!done) finish(); });
    });
    /* 硬性上限：DNS 或连接阶段卡住时也要尽快返回，避免拖慢清单生成 */
    timer = setTimeout(finish, 5000);
    rq.on('error', function () { if (!done) finish(); });
    rq.end();
  });
}

/* 探测结果缓存：成功缓存 5 分钟；失败只缓存 1 分钟，既避免同一视频反复等探测，又能较快恢复 */
const biliProbeCache = new Map();
const BILI_PROBE_FAIL_TTL = 60 * 1000;

/* 并行探测一批地址，返回 url -> 是否可直连 */
async function biliProbeMany(urls) {
  const result = new Map();
  const pending = [];
  urls.forEach(function (u) {
    const hit = biliProbeCache.get(u);
    const ttl = hit && hit.ok ? BILI_STREAM_TTL : BILI_PROBE_FAIL_TTL;
    if (hit && (Date.now() - hit.at) < ttl) result.set(u, !!hit.ok);
    else pending.push(u);
  });
  await Promise.all(pending.map(async function (u) {
    const ok = await biliProbeDirect(u);
    result.set(u, ok);
    biliProbeCache.set(u, { at: Date.now(), ok: ok });
    if (biliProbeCache.size > 256) {
      const oldest = biliProbeCache.keys().next();
      if (!oldest.done) biliProbeCache.delete(oldest.value);
    }
  }));
  return result;
}

/* 轨道直连地址：国内环境（playurl 给了 mcdn）只用 mcdn，不换轨、不探测；
   国外环境（没有 mcdn）才探测并取首个可直连节点，实现自动换轨 */
function biliDirectUrls(t, probe) {
  const cands = biliDirectCandidates(t);
  const mcdn = cands.filter(function (u) { return u.indexOf('mcdn.bilivideo.cn') !== -1; });
  if (mcdn.length) return mcdn;
  for (let i = 0; i < cands.length; i++) {
    if (probe.get(cands[i])) return [cands[i]];
  }
  return [];
}

function biliBaseUrlsXml(urls) {
  let x = '';
  for (let i = 0; i < urls.length; i++) x += '<BaseURL>' + esc(urls[i]) + '</BaseURL>';
  return x;
}

function biliSegmentBaseXml(t) {
  const sb = (t && t.SegmentBase) || {};
  return '<SegmentBase indexRange="' + esc(sb.indexRange || '') + '" indexRangeExact="true">'
    + '<Initialization range="' + esc(sb.Initialization || '') + '"/></SegmentBase>';
}

function biliMpdXml(v, a, durationSec, vUrls, aUrls) {
  const dur = 'PT' + Math.max(0.001, Number(durationSec) || 0).toFixed(3) + 'S';
  const vRate = v.frameRate ? ' frameRate="' + esc(v.frameRate) + '"' : '';
  return '<?xml version="1.0" encoding="utf-8"?>'
    + '<MPD xmlns="urn:mpeg:dash:schema:mpd:2011" profiles="urn:mpeg:dash:profile:isoff-live:2011"'
    + ' type="static" mediaPresentationDuration="' + dur + '" minBufferTime="PT1.5S">'
    + '<Period id="0" start="PT0S" duration="' + dur + '">'
    + '<AdaptationSet id="1" contentType="video" mimeType="' + esc(v.mimeType || 'video/mp4') + '"'
    + ' segmentAlignment="true" startWithSAP="1">'
    + '<Representation id="video" bandwidth="' + (Number(v.bandwidth) || 0) + '"'
    + ' codecs="' + esc(v.codecs || '') + '" width="' + (Number(v.width) || 0) + '"'
    + ' height="' + (Number(v.height) || 0) + '"' + vRate + '>'
    + biliBaseUrlsXml(vUrls)
    + biliSegmentBaseXml(v)
    + '</Representation></AdaptationSet>'
    + '<AdaptationSet id="2" contentType="audio" mimeType="' + esc(a.mimeType || 'audio/mp4') + '"'
    + ' segmentAlignment="true" startWithSAP="1">'
    + '<Representation id="audio" bandwidth="' + (Number(a.bandwidth) || 0) + '"'
    + ' codecs="' + esc(a.codecs || 'mp4a.40.2') + '">'
    + biliBaseUrlsXml(aUrls)
    + biliSegmentBaseXml(a)
    + '</Representation></AdaptationSet>'
    + '</Period></MPD>';
}

async function biliDashStream(bvid, cid) {
  const play = await biliJson('https://api.bilibili.com/x/player/playurl?bvid=' + bvid + '&cid=' + cid
    + '&qn=80&fnver=0&fnval=4048&fourk=1&platform=pc');
  if (!play || play.code !== 0) throw new Error((play && play.message) || '获取播放信息失败');
  const dash = play.data && play.data.dash;
  if (!dash) throw new Error('未获取到 DASH 流，1080P 需要在站点设置中配置 B 站解析 Cookie');
  const videos = (dash.video || []).filter(biliDashTrackOk);
  const audios = (dash.audio || []).filter(biliDashTrackOk);
  if (!videos.length || !audios.length) throw new Error('DASH 流缺少视频或音频轨道');
  const duration = Number(dash.duration) || (Number(play.data.timelength) / 1000) || 0;
  /* 保留全部轨道：清单生成时按「是否有 206 直连地址」挑分辨率 */
  return { videos: videos, audios: audios, duration: duration };
}

/* playurl 签名 URL 缓存 5 分钟：避免每次取清单都请求 playurl */
const biliStreamCache = new Map();
const BILI_STREAM_TTL = 5 * 60 * 1000;

async function biliStreamCached(bvid, cid) {
  const key = bvid + ':' + cid;
  const hit = biliStreamCache.get(key);
  if (hit && (Date.now() - hit.at) < BILI_STREAM_TTL) return hit.stream;
  const stream = await biliDashStream(bvid, cid);
  biliStreamCache.set(key, { at: Date.now(), stream: stream });
  if (biliStreamCache.size > 64) {
    const oldest = biliStreamCache.keys().next();
    if (!oldest.done) biliStreamCache.delete(oldest.value);
  }
  return stream;
}

/* 动态生成 MPD：每次重新取流，避免签名 URL 过期 */
async function biliMpd(req) {
  const q = new URL(req.url, 'http://localhost').searchParams;
  const bvid = String(q.get('bvid') || '').trim();
  if (!/^BV[0-9A-Za-z]+$/.test(bvid)) throw new Error('无效的 BV 号');
  let cid = String(q.get('cid') || '').trim();
  if (!/^\d+$/.test(cid)) {
    const list = await biliJson('https://api.bilibili.com/x/player/pagelist?bvid=' + bvid);
    if (!list || list.code !== 0 || !Array.isArray(list.data) || !list.data.length) throw new Error('获取视频列表失败');
    const p = Math.max(1, Math.floor(Number(q.get('p') || 1)) || 1);
    if (p > list.data.length) throw new Error('分集超出范围');
    cid = String(list.data[p - 1].cid);
  }
  const stream = await biliStreamCached(bvid, cid);
  /* 国内环境（有 mcdn）直接用 mcdn，不探测、不换轨；没有 mcdn 才视为国外环境，并行探测可用节点 */
  const needProbe = [];
  stream.videos.concat(stream.audios).forEach(function (t) {
    const cands = biliDirectCandidates(t);
    const hasMcdn = cands.some(function (u) { return u.indexOf('mcdn.bilivideo.cn') !== -1; });
    if (hasMcdn) return;
    cands.forEach(function (u) {
      if (needProbe.indexOf(u) === -1) needProbe.push(u);
    });
  });
  const probe = needProbe.length ? await biliProbeMany(needProbe) : new Map();
  /* 可直连优先：1080P 没有 206 地址时自动降到有 206 的较高分辨率轨道；全都没有才保留原画质 */
  const vPlayable = stream.videos.filter(function (t) { return biliDirectUrls(t, probe).length > 0; });
  const aPlayable = stream.audios.filter(function (t) { return biliDirectUrls(t, probe).length > 0; });
  const v = biliPickVideo(vPlayable) || biliPickVideo(stream.videos);
  const a = biliPickAudio(aPlayable) || biliPickAudio(stream.audios);
  if (!v || !a) throw new Error('DASH 流缺少视频或音频轨道');
  let vUrls = biliDirectUrls(v, probe);
  let aUrls = biliDirectUrls(a, probe);
  /* 探测全部失败时退回原始候选：服务端探测受网络影响，浏览器侧可能仍可用 */
  if (!vUrls.length) vUrls = biliDirectCandidates(v);
  if (!aUrls.length) aUrls = biliDirectCandidates(a);
  /* 只输出 B 站 CDN 直链清单（与主题 bili.php 一致）：媒体由访客浏览器直连，服务端不出媒体流量 */
  return biliMpdXml(v, a, stream.duration, vUrls, aUrls);
}

async function biliCoverUrl(input) {
  const info = await biliBvid(input);
  if (info.error) return info.error;

  const view = await biliJson('https://api.bilibili.com/x/web-interface/view?bvid=' + info.bvid);
  if (view && view.data && view.data.pic) return view.data.pic;

  /* 云端 IP 易触发风控，带 buvid3 再试一次 */
  let buvid = '';
  try {
    const spi = await biliJson('https://api.bilibili.com/x/frontend/finger/spi');
    buvid = (spi && spi.data && (spi.data.b_3 || spi.data.buvid3)) || '';
  } catch (e) { /* ignore */ }
  if (buvid) {
    try {
      const r = await biliGet('https://api.bilibili.com/x/web-interface/view?bvid=' + info.bvid, 0, {
        'Cookie': 'buvid3=' + buvid,
        'Referer': 'https://www.bilibili.com/video/' + info.bvid
      });
      const j = JSON.parse(r.body);
      if (j && j.data && j.data.pic) return j.data.pic;
    } catch (e) { /* ignore */ }
  }

  /* 最后回退到视频页 og:image */
  const pages = [
    'https://www.bilibili.com/video/' + info.bvid,
    'https://m.bilibili.com/video/' + info.bvid
  ];
  for (let i = 0; i < pages.length; i++) {
    try {
      const r = await biliGet(pages[i], 0, {
        'Accept': 'text/html,application/xhtml+xml',
        'Cookie': buvid ? 'buvid3=' + buvid : '',
        'Referer': 'https://www.bilibili.com/'
      });
      const m = r.body.match(/<meta[^>]+(?:property|name)="og:image"[^>]+content="([^"]+)"/i)
        || r.body.match(/<meta[^>]+content="([^"]+)"[^>]+(?:property|name)="og:image"/i);
      if (m) return m[1].indexOf('//') === 0 ? 'https:' + m[1] : m[1];
    } catch (e) { /* ignore */ }
  }
  return '获取封面失败';
}

function biliText(res, code, msg) {
  res.statusCode = code;
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(msg);
}

async function handleBili(req, res) {
  res.setHeader('Referrer-Policy', 'no-referrer');
  const q = new URL(req.url, 'http://localhost').searchParams;
  const input = (q.get('url') || '').trim();
  const page = Math.max(1, Math.floor(Number(q.get('p') || 1)) || 1);
  const isCover = q.get('t') === 'p';
  if (!input) { biliText(res, 400, '视频链接不能为空'); return; }
  try {
    const target = isCover ? await biliCoverUrl(input) : await biliVideoUrl(input, page);
    if (/失败|无效|超出范围/.test(target) && target.indexOf('://') === -1) {
      biliText(res, 200, target);
      return;
    }
    res.statusCode = 302;
    res.setHeader('Location', target);
    res.setHeader('Cache-Control', 'no-store');
    res.end();
  } catch (e) {
    biliText(res, 502, '获取失败：' + (e && e.message ? e.message : '网络错误'));
  }
}

/* /b/BVxxxx：不读取站点 Cookie，直接 302 跳转 720P 直链 */
async function handleBiliShort(req, res, bvid) {
  try {
    const target = await biliVideoUrl('https://www.bilibili.com/video/' + bvid, 1);
    if (/失败|无效|超出范围/.test(target) && target.indexOf('://') === -1) {
      biliText(res, 502, target);
      return;
    }
    res.statusCode = 302;
    res.setHeader('Location', target);
    res.setHeader('Cache-Control', 'no-store');
    res.end();
  } catch (e) {
    biliText(res, 502, '获取失败：' + (e && e.message ? e.message : '网络错误'));
  }
}

module.exports = {
  BILI_UA,
  biliCookie,
  biliGet,
  biliBvid,
  biliUrlInfo,
  biliBvidFromUrl,
  biliJson,
  biliVideoUrl,
  biliDashTrackOk,
  biliPickVideo,
  biliPickAudio,
  biliDirectCandidates,
  biliProbeDirect,
  biliProbeCache,
  BILI_PROBE_FAIL_TTL,
  biliProbeMany,
  biliDirectUrls,
  biliBaseUrlsXml,
  biliSegmentBaseXml,
  biliMpdXml,
  biliDashStream,
  biliStreamCache,
  BILI_STREAM_TTL,
  biliStreamCached,
  biliMpd,
  biliCoverUrl,
  biliText,
  handleBili,
  handleBiliShort
};

},
"src/urlSafety.js": function (module, exports, require) {
'use strict';

/* 出站 URL 安全校验：阻止内网/保留地址、凭据、非 http(s) 协议与恶意重定向。
   零依赖，build.js 打包时会把 node: 内置模块原样保留。 */

const dns = require('node:dns');
const net = require('node:net');

const BLOCKED_HOSTS = new Set([
  'localhost',
  'metadata',
  'metadata.google.internal',
  'metadata.google.com',
  'metadata.goog',
  'instance-data',
  'instance-data.ec2.internal',
  '169.254.169.254'
]);

function ipv4Value(ip) {
  const parts = String(ip).split('.');
  if (parts.length !== 4) return -1;
  let n = 0;
  for (let i = 0; i < 4; i += 1) {
    const p = Number(parts[i]);
    if (!Number.isInteger(p) || p < 0 || p > 255) return -1;
    n = n * 256 + p;
  }
  return n;
}

function isBlockedIpv4(ip) {
  const n = ipv4Value(ip);
  if (n < 0) return true;
  const blocked = [
    [0, 0x00ffffff],                 // 0.0.0.0/8
    [0x0a000000, 0x0affffff],        // 10/8
    [0x64400000, 0x644fffff],        // 100.64/10 (CGNAT)
    [0x7f000000, 0x7fffffff],        // 127/8
    [0xa9fe0000, 0xa9feffff],        // 169.254/16 (含云元数据)
    [0xac100000, 0xac1fffff],        // 172.16/12
    [0xc0000000, 0xc00000ff],        // 192.0.0/24
    [0xc0000200, 0xc00002ff],        // 192.0.2/24 (TEST-NET-1)
    [0xc0a80000, 0xc0a8ffff],        // 192.168/16
    [0xc6120000, 0xc613ffff],        // 198.18/15
    [0xc6336400, 0xc63364ff],        // 198.51.100/24
    [0xcb007100, 0xcb0071ff],        // 203.0.113/24
    [0xe0000000, 0xffffffff]         // 224/4 组播及保留
  ];
  return blocked.some(function (range) { return n >= range[0] && n <= range[1]; });
}

function isBlockedIpv6(ip) {
  const s = String(ip).toLowerCase().split('%')[0];
  if (s === '::' || s === '::1') return true;
  /* IPv4 映射/兼容形式：::ffff:127.0.0.1 / ::127.0.0.1 */
  const mapped = /^::(?:ffff:)?(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/.exec(s);
  if (mapped) return isBlockedIpv4(mapped[1]);
  /* Node URL 会把映射地址归一化为十六进制：::ffff:7f00:1 */
  const hexMapped = /^::(?:ffff:)?([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(s);
  if (hexMapped) {
    const hi = parseInt(hexMapped[1], 16);
    const lo = parseInt(hexMapped[2], 16);
    return isBlockedIpv4([(hi >> 8) & 255, hi & 255, (lo >> 8) & 255, lo & 255].join('.'));
  }
  if (/^fc/.test(s) || /^fd/.test(s)) return true;   // fc00::/7 唯一本地
  if (/^fe[89ab]/.test(s)) return true;              // fe80::/10 链路本地
  if (/^ff/.test(s)) return true;                    // ff00::/8 组播
  return false;
}

function isBlockedIp(ip) {
  const kind = net.isIP(ip);
  if (kind === 4) return isBlockedIpv4(ip);
  if (kind === 6) return isBlockedIpv6(ip);
  return true;
}

function lookupHost(host) {
  return new Promise(function (resolve) {
    dns.lookup(host, { all: true }, function (err, addresses) {
      if (err || !Array.isArray(addresses) || !addresses.length) { resolve(null); return; }
      resolve(addresses.map(function (a) { return a.address; }));
    });
  });
}

/* 校验并归一化 URL；返回 URL 对象，失败时抛出可直接展示的错误 */
async function assertPublicUrl(rawUrl, label) {
  const name = label || '链接';
  let u;
  try {
    u = new URL(String(rawUrl == null ? '' : rawUrl).trim());
  } catch (e) {
    throw new Error(name + '格式不正确');
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error(name + '仅支持 http/https');
  if (u.username || u.password) throw new Error(name + '不允许包含账号或密码');

  const host = String(u.hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) throw new Error(name + '缺少主机地址');
  if (BLOCKED_HOSTS.has(host)
    || host === '::1'
    || host.endsWith('.localhost')
    || host.endsWith('.local')
    || host.endsWith('.internal')) {
    throw new Error('不允许访问该主机');
  }

  if (net.isIP(host)) {
    if (isBlockedIp(host)) throw new Error('不允许访问内网或保留地址');
  } else {
    const ips = await lookupHost(host);
    if (!ips) throw new Error('无法解析主机地址');
    if (ips.some(isBlockedIp)) throw new Error('主机解析到内网或保留地址');
  }
  return u;
}

/* 逐跳校验重定向的 fetch：避免 fetch 自动跟随到内网地址 */
async function fetchGuarded(rawUrl, options, maxRedirects, label) {
  let current = await assertPublicUrl(rawUrl, label);
  const limit = Number.isFinite(maxRedirects) ? Math.max(0, maxRedirects) : 5;
  const opts = Object.assign({}, options || {}, { redirect: 'manual' });

  for (let hop = 0; hop <= limit; hop += 1) {
    const r = await fetch(current.toString(), opts);
    const loc = r.headers.get('location');
    if (r.status >= 300 && r.status < 400 && loc) {
      if (hop === limit) throw new Error('重定向次数过多');
      let next;
      try { next = new URL(loc, current); } catch (e) { throw new Error('重定向地址无效'); }
      current = await assertPublicUrl(next.toString(), label);
      continue;
    }
    return r;
  }
  throw new Error('重定向次数过多');
}

module.exports = {
  assertPublicUrl,
  fetchGuarded,
  isBlockedIp
};

},
"src/captcha.js": function (module, exports, require) {
'use strict';

const crypto = require('node:crypto');

const captchas = new Map();

function captchaSvg(code) {
  const w = 120;
  const h = 40;
  const colors = ['#4f6ef7', '#7c3aed', '#0f766e', '#b45309'];
  const lineColors = ['#c7d2fe', '#ddd6fe', '#fbcfe8', '#bfdbfe'];
  function rnd(a, b) { return a + crypto.randomInt(0, Math.max(1, b - a)); }
  function pick(arr) { return arr[crypto.randomInt(0, arr.length)]; }
  let s = '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '">'
    + '<rect width="100%" height="100%" fill="#eef2ff" rx="8"/>';
  for (let i = 0; i < 4; i++) {
    s += '<line x1="' + rnd(0, w) + '" y1="' + rnd(0, h) + '" x2="' + rnd(0, w) + '" y2="' + rnd(0, h)
      + '" stroke="' + pick(lineColors) + '" stroke-width="1.2"/>';
  }
  for (let i = 0; i < 12; i++) {
    s += '<circle cx="' + rnd(0, w) + '" cy="' + rnd(0, h) + '" r="1" fill="#94a3b8"/>';
  }
  code.split('').forEach(function (ch, i) {
    const x = 18 + i * 24;
    const y = 27 + rnd(-3, 3);
    const rot = rnd(-16, 16);
    s += '<text x="' + x + '" y="' + y + '" font-family="Arial,Helvetica,sans-serif" font-size="22" font-weight="700" fill="'
      + pick(colors) + '" transform="rotate(' + rot + ' ' + x + ' ' + y + ')">' + ch + '</text>';
  });
  return s + '</svg>';
}

function issueCaptcha() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 4; i++) code += chars[crypto.randomInt(0, chars.length)];
  const id = crypto.randomBytes(16).toString('hex');
  const now = Date.now();
  captchas.forEach(function (v, k) { if (now > v.expires) captchas.delete(k); });
  if (captchas.size > 5000) captchas.clear();
  captchas.set(id, { code: code, expires: now + 5 * 60000, tries: 0 });
  return { id: id, svg: captchaSvg(code) };
}

function checkCaptcha(id, answer) {
  const key = String(id || '');
  const rec = captchas.get(key);
  if (!rec) return '人机验证已失效，请点击“换一张”后重试';
  if (Date.now() > rec.expires) { captchas.delete(key); return '人机验证已过期，请点击“换一张”后重试'; }
  rec.tries++;
  if (rec.tries > 5) { captchas.delete(key); return '人机验证错误次数过多，请点击“换一张”后重试'; }
  if (String(answer || '').trim().toUpperCase() !== rec.code) return '人机验证码不正确';
  captchas.delete(key);
  return '';
}

module.exports = {
  captchas,
  captchaSvg,
  issueCaptcha,
  checkCaptcha
};

},
"src/collect.js": function (module, exports, require) {
'use strict';

/* 视频采集：后台编辑器搜索代理，逻辑与 Typecho VideoCollectorData 插件一致 */
const http = require('node:http');
const https = require('node:https');
const { jsonSend } = require('./http');
const { opt } = require('./site');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36';

/* 与 Typecho 插件一致：部分采集 API 的 HTTPS 证书不可用，允许忽略证书校验 */
function requestText(url, redirects) {
  return new Promise(function (resolve, reject) {
    const lib = /^https:/i.test(url) ? https : http;
    const req = lib.get(url, {
      headers: { 'User-Agent': UA, Accept: 'application/json,text/plain,*/*' },
      timeout: 15000,
      rejectUnauthorized: false
    }, function (res) {
      const status = res.statusCode || 0;
      if (status >= 300 && status < 400 && res.headers.location && (redirects || 0) < 3) {
        res.resume();
        resolve(requestText(new URL(res.headers.location, url).toString(), (redirects || 0) + 1));
        return;
      }
      if (status < 200 || status >= 300) {
        res.resume();
        reject(new Error('HTTP ' + status));
        return;
      }
      let body = '';
      res.setEncoding('utf8');
      res.on('data', function (c) { body += c; });
      res.on('end', function () { resolve(body); });
      res.on('error', reject);
    });
    req.on('timeout', function () { req.destroy(new Error('请求超时')); });
    req.on('error', reject);
  });
}

async function requestJson(url) {
  let text;
  try {
    text = await requestText(url, 0);
  } catch (e) {
    /* HTTPS 失败（证书异常、443 被拦截等）时退化为 HTTP */
    if (/^https:/i.test(url)) text = await requestText(url.replace(/^https:/i, 'http:'), 0);
    else throw e;
  }
  try {
    return JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch (e) {
    throw new Error('API 返回内容不是有效 JSON');
  }
}

function appendParam(url, param) {
  return url + (url.indexOf('?') === -1 ? '?' : '&') + param;
}

function buildApiUrl(apiUrl, keyword, page) {
  const wd = encodeURIComponent(keyword);
  let url = String(apiUrl || '').replace(/([?&])ac=list/i, '$1ac=detail');
  if (url.indexOf('ac=') === -1) url = appendParam(url, 'ac=detail');
  if (url.indexOf('wd=') !== -1) url = url.replace(/(wd=)([^&]*)/i, '$1' + wd);
  else url = appendParam(url, 'wd=' + wd);
  if (/[?&]pg=/i.test(url)) url = url.replace(/([?&]pg=)(\d+)/i, '$1' + page);
  else url = appendParam(url, 'pg=' + page);
  return url;
}

async function collectSearch(req, res, u) {
  if (String(opt('collectEnabled', '0')) !== '1') {
    jsonSend(res, { code: 0, msg: '视频采集未开启，请先在站点设置中启用' });
    return;
  }
  const keyword = String(u.searchParams.get('keyword') || '').trim();
  if (!keyword) {
    jsonSend(res, { code: 0, msg: '请输入搜索关键词' });
    return;
  }
  const apiUrl = String(opt('collectApi', '') || '').trim();
  if (!apiUrl) {
    jsonSend(res, { code: 0, msg: '请先在站点设置中填写采集 API 地址' });
    return;
  }
  const page = Math.max(1, Number(u.searchParams.get('page')) || 1);
  try {
    const data = await requestJson(buildApiUrl(apiUrl, keyword, page));
    jsonSend(res, {
      code: 1,
      list: Array.isArray(data.list) ? data.list : [],
      page: data.pg || data.page || page,
      pagecount: data.pagecount || data.totalpages || 1,
      total: data.total || 0
    });
  } catch (e) {
    jsonSend(res, { code: 0, msg: '请求采集 API 失败：' + (e && e.message ? e.message : '网络错误') });
  }
}

module.exports = { collectSearch };

},
"src/site.js": function (module, exports, require) {
'use strict';

const { state } = require('./state');
const { md5 } = require('./utils');

function opt(name, def) {
  const v = state.site[name];
  return (v === undefined || v === null || v === '') ? def : String(v);
}

/* 站点 LOGO：留空时使用默认图标，同时用于页面图标、登录页与后台顶栏 */
function siteLogo() {
  const v = String(opt('logo', '') || '').trim();
  return v || '/assets/img/favicon.png';
}

function parseLines(value, parts) {
  const out = [];
  String(value || '').split(/\r\n|\r|\n/).forEach(function (line) {
    line = line.trim();
    if (!line) return;
    const fields = line.split('|').slice(0, parts).map(function (s) { return s.trim(); });
    if (!fields[0]) return;
    out.push(fields);
  });
  return out;
}

function bgmSongs() {
  return parseLines(opt('bgm', ''), 2).map(function (f) {
    let name = f[1];
    if (!name) {
      const clean = f[0].split('?')[0].split('/').pop() || f[0];
      name = clean.replace(/\.[a-z0-9]+$/i, '');
      try { name = decodeURIComponent(name); } catch (e) {}
    }
    return { url: f[0], name: name };
  });
}

function friendList() {
  return parseLines(opt('friends', ''), 3).map(function (f) {
    let name = f[0];
    let url = f[1] || '';
    let avatar = f[2] || '';
    const m = name.match(/^(.*?)(https?:\/\/\S+)$/i);
    if (m) {
      name = m[1].trim();
      if (!avatar && url && /^https?:\/\//i.test(url)) avatar = url;
      url = m[2];
    }
    if (!/^https?:\/\//i.test(url)) return null;
    if (!name) name = url.replace(/^https?:\/\//i, '').split('/')[0];
    return { name: name, url: url, avatar: /^https?:\/\//i.test(avatar) ? avatar : '' };
  }).filter(Boolean);
}

function avatarSourcePair() {
  const suffix = '?s=128&r=X&d=mp';
  const sources = {
    gravatar: ['https://gravatar.com/avatar/', suffix],
    cravatar: ['https://cravatar.com/avatar/', suffix],
    weavatar: ['https://weavatar.com/avatar/', suffix],
    loli: ['https://gravatar.loli.net/avatar/', suffix],
    lty: ['https://api.lty.fun/avatar/', '?s=128&r=X'],
    /* 国内镜像 */
    gravatarCn: ['https://gravatar.cn/avatar/', suffix],
    sep: ['https://cdn.sep.cc/avatar/', suffix],
    zeruns: ['https://gravatar.zeruns.tech/avatar/', suffix],
    qbox: ['https://dn-qiniu-avatar.qbox.me/avatar/', suffix],
    helingqi: ['https://cdn.helingqi.com/avatar/', suffix]
  };
  return sources[opt('avatarSource', 'gravatar')] || sources.gravatar;
}

function mailAvatar(mail) {
  const src = avatarSourcePair();
  return src[0] + md5(String(mail).trim().toLowerCase()) + src[1];
}

/* 账号自定义头像地址：仅允许站内相对路径或 http(s) 图片地址 */
function userAvatarUrl(user) {
  const a = String((user && user.avatar) || '').trim();
  if (!a) return '';
  if (/^\/(?!\/)/.test(a)) return a;
  if (/^https?:\/\/\S+$/i.test(a)) return a;
  return '';
}

/* 账号头像：自定义头像优先，否则按邮箱走头像源，最后回退默认图 */
function accountAvatar(user) {
  const custom = userAvatarUrl(user);
  if (custom) return custom;
  const mail = String((user && user.mail) || '').trim();
  return mail ? mailAvatar(mail) : '/assets/img/avatar.svg';
}

function ownerUser() {
  return state.users.find(function (u) { return u.role === 'admin'; }) || state.users[0] || null;
}

/* 博主邮箱：以管理员账号的邮箱为准（在账号设置里维护），旧数据回退到站点设置里的值 */
function ownerMail() {
  const adm = ownerUser();
  const m = adm && adm.mail ? String(adm.mail).trim() : '';
  return m || String(opt('mail', '') || '').trim();
}

/* 博主昵称：以管理员账号为准，兼容旧数据回退站点标题 */
function ownerNickname() {
  const adm = ownerUser();
  return (adm && (adm.nickname || adm.username)) || opt('title', 'FriendCircle');
}

/* 顶部头像（访客）：管理员账号自定义头像 → 邮箱头像 → 默认图 */
function ownerAvatar() {
  const custom = userAvatarUrl(ownerUser());
  if (custom) return custom;
  const mail = ownerMail();
  if (mail) return mailAvatar(mail);
  return '/assets/img/avatar.svg';
}

/* 动态卡片头像：账号自定义头像优先，否则用邮箱头像 */
function siteMailAvatar() {
  const custom = userAvatarUrl(ownerUser());
  if (custom) return custom;
  const mail = ownerMail();
  return mail ? mailAvatar(mail) : '/assets/img/avatar.svg';
}

/* 登录状态下：按当前登录账号取自定义头像 → 该账号邮箱头像；未设置时回退顶部默认头像 */
function loginAvatar(user) {
  const u = user || ownerUser();
  const custom = userAvatarUrl(u);
  if (custom) return custom;
  const mail = String((u && u.mail) || '').trim();
  if (mail) return mailAvatar(mail);
  return ownerAvatar();
}

module.exports = {
  opt,
  siteLogo,
  parseLines,
  bgmSongs,
  friendList,
  avatarSourcePair,
  mailAvatar,
  userAvatarUrl,
  accountAvatar,
  ownerMail,
  ownerNickname,
  ownerAvatar,
  siteMailAvatar,
  loginAvatar
};

},
"src/comments.js": function (module, exports, require) {
'use strict';

const { commentText } = require('./emoji');
const { send } = require('./http');
const { csrf } = require('./auth');
const { mailAvatar, ownerAvatar, userAvatarUrl } = require('./site');
const { state } = require('./state');
const { esc } = require('./utils');

function approvedComments(cid) {
  return state.comments
    .filter(function (c) { return c.cid === cid && c.status === 'approved'; })
    .sort(function (a, b) { return a.created - b.created; });
}

function commentsHtml(cid, permalink, total, limit) {
  const all = approvedComments(cid);
  const list = (limit === null || limit === undefined) ? all : all.slice(-limit);
  if (!list.length) return '';
  let html = '<ul class="fc-comments">';
  list.forEach(function (c) {
    const author = esc(c.author);
    let name = author;
    if (c.url && /^https?:\/\//i.test(c.url)) {
      name = '<a href="' + esc(c.url) + '" target="_blank" rel="noopener noreferrer nofollow">' + author + '</a>';
    }
    let reply = '';
    if (c.parent) {
      const p = state.comments.find(function (x) { return x.coid === c.parent; });
      if (p) reply = '&nbsp;回复 <span class="fc-comment-name">' + esc(p.author) + '</span>';
    }
    html += '<li data-coid="' + c.coid + '" data-author="' + esc(c.author) + '" title="回复">'
      + '<div class="fc-comment-body">'
      + '<span class="fc-comment-name">' + name + '</span>' + reply
      + '&nbsp;：<span class="fc-comment-text">' + commentText(c.text) + '</span>'
      + '</div></li>';
  });
  html += '</ul>';
  if (total > list.length) {
    html += '<a class="fc-comments-more" href="' + esc(permalink) + '#comments">查看更多评论</a>';
  }
  return html;
}

function commentForm(post, ctx, listAll) {
  if (!post.commentsOpen) {
    return '<div class="fc-inline-form fc-inline-closed">评论已关闭</div>';
  }
  const me = ctx.me;
  const asOwner = !!me;
  const hasInfo = asOwner || !!(ctx.author && ctx.mail);
  const token = csrf();
  const avatar = asOwner ? (userAvatarUrl(me) || (me.mail ? mailAvatar(me.mail) : ownerAvatar())) : (hasInfo ? mailAvatar(ctx.mail) : '');
  let html = '<form class="fc-inline-form" hidden method="post"'
    + ' data-cid="' + post.cid + '"'
    + ' data-permalink="/post/' + post.cid + '/"'
    + ' data-url="/comments-ajax.php"'
    + ' data-has-info="' + (hasInfo ? '1' : '0') + '"'
    + (asOwner ? ' data-owner="1"' : '')
    + (listAll ? ' data-listall="1"' : '') + '>';
  html += '<input type="hidden" name="_" value="' + token + '">';
  html += '<input type="hidden" name="parent" value="">';
  html += '<p class="fc-reply-bar" hidden></p>';
  html += '<input type="hidden" name="author" value="' + esc(asOwner ? (me.nickname || me.username) : ctx.author) + '">';
  html += '<input type="hidden" name="mail" value="' + esc(asOwner ? (me.mail || '') : ctx.mail) + '">';
  html += '<input type="hidden" name="url" value="' + esc(asOwner ? '' : ctx.url) + '">';
  html += '<div class="fc-inline-row">';
  if (avatar) html += '<img class="fc-inline-avatar" src="' + esc(avatar) + '" alt="" onerror="this.onerror=null;this.src=\'/assets/img/avatar.svg\';">';
  html += '<textarea class="fc-inline-input" name="text" rows="1" placeholder="' + esc(asOwner ? '以 ' + (me.nickname || me.username) + ' 身份评论' : '评论') + '"></textarea>';
  html += '<button type="button" class="owo-trigger" aria-label="插入表情" title="插入表情" data-owo="/OwO.json">'
    + '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
    + '<circle cx="12" cy="12" r="9" />'
    + '<path d="M8.5 14.5s1.2 1.8 3.5 1.8 3.5-1.8 3.5-1.8" />'
    + '<line x1="9" y1="9.5" x2="9.01" y2="9.5" />'
    + '<line x1="15" y1="9.5" x2="15.01" y2="9.5" />'
    + '</svg></button>';
  html += '<button type="button" class="fc-inline-send">发送</button>';
  html += '</div>';
  html += '<div class="owo-box" hidden></div>';
  html += '</form>';
  return html;
}

module.exports = {
  approvedComments,
  commentsHtml,
  commentForm
};

},
"src/emoji.js": function (module, exports, require) {
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { PUBLIC } = require('./config');
const { esc } = require('./utils');

let owoMap = null;
function loadOwo() {
  const map = {};
  try {
    const data = JSON.parse(fs.readFileSync(path.join(PUBLIC, 'OwO.json'), 'utf8'));
    Object.keys(data).forEach(function (k) {
      const group = data[k];
      if (!group || !Array.isArray(group.container)) return;
      group.container.forEach(function (item) {
        if (!item || !item.text || !item.icon) return;
        map[item.text] = String(item.icon).replace(/<img\b/i, '<img class="fc-owo-emoji"');
      });
    });
  } catch (e) {}
  return map;
}

function owoReplace(html) {
  if (null === owoMap) owoMap = loadOwo();
  return String(html).replace(/\{:([^:{}\s]{1,100}):\}/g, function (m, code) {
    return owoMap[code] || m;
  });
}

function commentText(text) {
  return owoReplace(esc(text).replace(/\r\n|\r|\n/g, '<br>'));
}

module.exports = {
  owoMap,
  loadOwo,
  owoReplace,
  commentText
};

},
"src/feed.js": function (module, exports, require) {
'use strict';

/* RSS 输出：description 为纯文本摘要，content:encoded 为与站内一致的完整正文 HTML */
const { publicOrigin } = require('./parse');
const { opt } = require('./site');
const { state } = require('./state');
const { esc } = require('./utils');
const { renderPost } = require('./views/card');
const postAccess = require('./postAccess');

const FEED_LIMIT = 20;

/* Host 头可被伪造，只保留合法域名/IP 形式，其余回落到 localhost */
function safeOrigin(req) {
  let origin = '';
  try { origin = publicOrigin(req); } catch (e) { /* ignore */ }
  try {
    const u = new URL(origin);
    const host = String((req && req.headers && req.headers.host) || '').trim();
    if (u.username || u.password) return 'http://localhost';
    const domain = /^[A-Za-z0-9.-]+(:\d{1,5})?$/.test(host);
    const ipV6 = /^\[[0-9a-fA-F:]+\](:\d{1,5})?$/.test(host);
    if ((!domain && !ipV6) || !host) return 'http://localhost';
    return origin;
  } catch (e) {
    return 'http://localhost';
  }
}

/* CDATA 中遇到 ]]> 需要拆分，同时剔除 XML 不允许的控制字符 */
function cdata(value) {
  return '<![CDATA[' + String(value == null ? '' : value)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/]]>/g, ']]]]><![CDATA[>') + ']]>';
}

/* 正文里可能承载站内地址的属性（与线上正文渲染输出一致） */
const URL_ATTRS = /^(?:src|href|poster|srcset|data-(?:src|href|poster|url|urls|cover|pic|lrc|preview|bg|background|images|api))$/i;
const BARE_PATH = /^(?:[A-Za-z0-9_.-]+\/)+[^\s]*$/;
const FILE_EXT = /\.(?:png|jpe?g|gif|webp|svg|ico|avif|mp4|webm|m3u8|mpd|mp3|m4a|ogg|wav|css|js|pdf|txt|lrc|json|xml)(?:[?#]|$)/i;

/* 单个地址补全：绝对地址、协议相对、锚点与内联数据保持原样 */
function absUrl(value, origin) {
  const raw = String(value == null ? '' : value);
  const v = raw.trim();
  if (!v) return raw;
  if (/^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(v)) return raw;
  if (v.charAt(0) === '/') return origin + v;
  const clean = v.replace(/^(?:\.\/|\.\.\/)+/, '');
  if (BARE_PATH.test(clean) || FILE_EXT.test(clean)) return origin + '/' + clean;
  return raw;
}

/* 正文中的站内相对地址补全为绝对地址，保证订阅器里图片、音视频与链接可用 */
function absoluteUrls(html, origin) {
  const root = String(origin || '').replace(/\/+$/, '');
  let out = String(html || '').replace(/([A-Za-z_:][\w:.-]*)\s*=\s*("|')([\s\S]*?)\2/gi, function (m, attr, quote, val) {
    if (!URL_ATTRS.test(attr)) return m;
    let next = val;
    if (/^srcset$/i.test(attr)) {
      next = val.split(',').map(function (part) {
        return part.replace(/^(\s*)(\S+)/, function (mm, space, url) {
          return space + absUrl(url, root);
        });
      }).join(',');
    } else if (/^data-urls$/i.test(attr)) {
      next = val.split(/(&#10;|\n)/i).map(function (part) {
        return /^(?:&#10;|\n)$/i.test(part) ? part : absUrl(part, root);
      }).join('');
    } else if (/^data-images$/i.test(attr)) {
      next = val.replace(/(&quot;)([^&]*)\1/g, function (mm, q, url) {
        return q + absUrl(url, root) + q;
      });
    } else {
      next = absUrl(val, root);
    }
    return attr + '=' + quote + next + quote;
  });
  /* style 属性或 <style> 中的 CSS url() */
  return out.replace(/\burl\(\s*(['"]?)([^)'"]+)\1\s*\)/gi, function (m, q, val) {
    const abs = absUrl(val, root);
    return abs === val ? m : 'url(' + q + abs + q + ')';
  });
}

/* 先解码 HTML 实体再去掉标签，避免 description 出现 &amp;amp; 双重转义 */
function plainText(html) {
  return String(html || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

function authorOf(post) {
  const owner = state.users.find(function (u) { return Number(u.uid) === Number(post.uid); });
  return (owner && (owner.nickname || owner.username)) || post.author || opt('title', 'FriendCircle');
}

function feedXml(origin, posts) {
  const list = (posts || state.posts).slice()
    .sort(function (a, b) { return b.created - a.created; })
    .slice(0, FEED_LIMIT);
  const root = String(origin || '').replace(/\/+$/, '') || 'http://localhost';
  let items = '';
  list.forEach(function (p) {
    const rendered = renderPost(p);
    const link = root + '/post/' + p.cid + '/';
    const location = String(p.location || '').trim();
    items += '<item>'
      + '<title>' + esc(p.title || ('动态 #' + p.cid)) + '</title>'
      + '<link>' + esc(link) + '</link>'
      + '<guid isPermaLink="true">' + esc(link) + '</guid>'
      + '<pubDate>' + new Date(p.created * 1000).toUTCString() + '</pubDate>'
      + '<dc:creator>' + esc(authorOf(p)) + '</dc:creator>'
      + (location ? '<category>' + esc(location) + '</category>' : '')
      + '<description>' + esc(plainText(rendered.list)) + '</description>'
      + '<content:encoded>' + cdata(absoluteUrls(rendered.detail, root)) + '</content:encoded>'
      + '</item>';
  });
  const lastBuild = list.length ? new Date(list[0].created * 1000).toUTCString() : new Date().toUTCString();
  return '<?xml version="1.0" encoding="UTF-8"?>'
    + '<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:atom="http://www.w3.org/2005/Atom">'
    + '<channel>'
    + '<title>' + esc(opt('title', 'FriendCircle')) + '</title>'
    + '<link>' + esc(root + '/') + '</link>'
    + '<description>' + esc(opt('description', '') || opt('signature', '')) + '</description>'
    + '<language>zh-CN</language>'
    + '<atom:link href="' + esc(root + '/feed.xml') + '" rel="self" type="application/rss+xml"/>'
    + '<lastBuildDate>' + lastBuild + '</lastBuildDate>'
    + items
    + '</channel></rss>';
}

function buildFeed(req) {
  /* RSS 公开可读：隐藏与加密动态一律排除，避免私密内容经订阅源泄露 */
  const publicPosts = (state.posts || []).filter(function (p) {
    return !postAccess.isHidden(p) && !postAccess.isEncrypted(p);
  });
  return feedXml(safeOrigin(req), publicPosts);
}

module.exports = {
  FEED_LIMIT,
  safeOrigin,
  cdata,
  absoluteUrls,
  plainText,
  feedXml,
  buildFeed
};

},
"src/parse.js": function (module, exports, require) {
'use strict';

const { jsonSend } = require('./http');
const { assertPublicUrl, fetchGuarded } = require('./urlSafety');

function publicOrigin(req) {
  const host = req.headers.host || 'localhost';
  const local = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(host);
  /* 线上代理常把内部 http 透传过来，非本地域名统一按 https 生成外链 */
  const proto = local ? (String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() || 'http') : 'https';
  return proto + '://' + host;
}

/* 从整段分享文案中提取第一个链接 */
function extractFirstUrl(text) {
  const m = /https?:\/\/[A-Za-z0-9\-._~:\/?#\[\]@!$&'()*+,;=%]+/i.exec(String(text || ''));
  return m ? m[0] : '';
}

function detectLinkType(url) {
  let u;
  try { u = new URL(url); } catch (e) { return ''; }
  const host = u.hostname.toLowerCase();
  if (host === 'bilibili.com' || /\.bilibili\.com$/.test(host) || host === 'b23.tv' || /\.b23\.tv$/.test(host)) return 'bilibili';
  if (host === 'douyin.com' || /\.douyin\.com$/.test(host) || host === 'iesdouyin.com' || /\.iesdouyin\.com$/.test(host)) return 'douyin';
  if (/\.m3u8(?:$|\?)/i.test(url)) return 'm3u8';
  return '';
}

/* ---------- m3u8 ---------- */

/* xgplay 广告片段在原始播放列表中的固定位置；按原始序号一次性标记，避免删除后序号漂移 */
const XGPLAY_SEGMENT_RANGES = [[150, 154], [455, 459], [910, 914], [1515, 1519]];

function inSegmentRanges(n, ranges) {
  return ranges.some(function (r) { return n >= r[0] && n <= r[1]; });
}

function m3u8Resolve(baseUrl, relative) {
  try { return new URL(relative, baseUrl).href; } catch (e) { return relative; }
}

function m3u8Mode(url) {
  let host = '';
  try { host = new URL(url).hostname.toLowerCase(); } catch (e) { /* 忽略 */ }
  /* 命中 ffzy/dytt/phimgood/feifei 时按 EXT-X-DISCONTINUITY 包裹组删除，优先于 xgplay */
  if (/ffzy|dytt|phimgood|feifei/.test(host)) return 'discontinuity';
  /* xgplay：按固定片段序号删除广告片段后重组 */
  if (/xgplay/.test(host)) return 'segments';
  return 'none';
}

const MAX_PLAYLIST_BYTES = 2 * 1024 * 1024;

async function fetchPlaylist(url) {
  const r = await fetchGuarded(url, {
    headers: {
      'User-Agent': HLS_UA,
      'Accept': '*/*'
    },
    signal: AbortSignal.timeout(60000)
  }, 5, 'm3u8 地址');
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const declared = Number(r.headers.get('content-length') || 0);
  if (declared > MAX_PLAYLIST_BYTES) throw new Error('m3u8 内容过大');
  let content = '';
  if (r.body) {
    const reader = r.body.getReader();
    const chunks = [];
    let size = 0;
    for (;;) {
      const step = await reader.read();
      if (step.done) break;
      size += step.value.length;
      if (size > MAX_PLAYLIST_BYTES) {
        try { await reader.cancel(); } catch (e) { /* 忽略 */ }
        throw new Error('m3u8 内容过大');
      }
      chunks.push(Buffer.from(step.value));
    }
    content = Buffer.concat(chunks).toString('utf8');
  } else {
    content = await r.text();
    if (Buffer.byteLength(content, 'utf8') > MAX_PLAYLIST_BYTES) throw new Error('m3u8 内容过大');
  }
  if (content.indexOf('#EXTM3U') === -1) throw new Error('返回内容不是有效的 m3u8');
  return { content: content, url: r.url || url };
}

function firstStreamUri(content) {
  const lines = content.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].trim().indexOf('#EXT-X-STREAM-INF') === 0) {
      for (let j = i + 1; j < lines.length; j++) {
        const t = lines[j].trim();
        if (t && t.charAt(0) !== '#') return t;
      }
    }
  }
  return null;
}

const HLS_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

const HLS_SEG_REDIRECT = '/hls/seg';

function upgradeScheme(url) {
  return /^http:\/\//i.test(url) ? 'https://' + url.slice(7) : url;
}

function segmentRedirectUrl(url) {
  return HLS_SEG_REDIRECT + '?url=' + encodeURIComponent(url);
}

/* 逐跳解析片段重定向链，把首个降级到 http:// 的跳转升级为 https:// 并返回；
   只读取响应头不下载视频字节，避免 HTTPS 页面下 XHR 跟随 http 跳转触发 Mixed Content */
async function resolveHttpsSegment(rawUrl) {
  let current = await assertPublicUrl(rawUrl, '片段地址');
  const seen = new Set();
  for (let hop = 0; hop <= 5; hop += 1) {
    if (seen.has(current.href)) break;
    seen.add(current.href);
    let r;
    try {
      r = await fetch(current.href, {
        method: 'GET', redirect: 'manual',
        headers: { 'User-Agent': HLS_UA, 'Accept': '*/*', 'Range': 'bytes=0-0' },
        signal: AbortSignal.timeout(15000)
      });
    } catch (e) {
      return upgradeScheme(current.href);
    }
    if (r.body) { try { await r.body.cancel(); } catch (e) { /* 忽略 */ } }
    const loc = r.headers.get('location');
    if (r.status >= 300 && r.status < 400 && loc) {
      let next;
      try { next = new URL(loc, current); } catch (e) { return upgradeScheme(current.href); }
      if (next.protocol !== 'http:' && next.protocol !== 'https:') return upgradeScheme(current.href);
      if (next.protocol === 'http:') { next.protocol = 'https:'; return next.href; }
      current = await assertPublicUrl(next.href, '片段地址');
      continue;
    }
    return upgradeScheme(current.href);
  }
  return upgradeScheme(current.href);
}

/* /hls/ 路由内的 http→https 跳转：只返回 302 Location，不转发任何视频字节 */
async function serveSegmentRedirect(req, res, input) {
  const target = String(input || '').trim();
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 'no-store');
  if (!target) {
    res.statusCode = 400;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.end('缺少片段地址');
    return;
  }
  let upgraded;
  try {
    upgraded = await resolveHttpsSegment(target);
  } catch (e) {
    res.statusCode = 502;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.end('无法解析片段地址：' + (e && e.message ? e.message : '网络错误'));
    return;
  }
  res.statusCode = 302;
  res.setHeader('Location', upgraded);
  res.end();
}

/* 按 HLS 规范补全片段地址；mode: none / segments（xgplay 按固定片段删除后重组）/ discontinuity（删 EXT-X-DISCONTINUITY 包裹组）；
   redirectSegments 为 true 时把片段地址改写为 /hls/seg 协议升级跳转 */
function processM3u8(content, baseUrl, mode, redirectSegments) {
  const lines = content.split(/\r?\n/);
  const del = new Set();
  if (mode === 'segments') {
    /* 一次遍历按原始片段序号标记全部命中区间，避免删除后序号漂移导致 455/910/1515 错位 */
    let seg = 0, groupStart = 0;
    lines.forEach(function (line, i) {
      const t = line.trim();
      if (t && t.charAt(0) !== '#') {
        seg++;
        if (inSegmentRanges(seg, XGPLAY_SEGMENT_RANGES)) {
          for (let j = groupStart; j <= i; j++) {
            /* 保留不连续标记，避免破坏 HLS 时间轴；仅删除命中片段及其专属标签 */
            if (lines[j].trim().indexOf('#EXT-X-DISCONTINUITY') === 0) continue;
            del.add(j);
          }
        }
        groupStart = i + 1;
      }
    });
  } else if (mode === 'discontinuity') {
    /* 包裹组：删除第 2 与第 3 个、第 4 与第 5 个……标记之间的所有行（含标记本身，ENDLIST 保留） */
    const pos = [];
    let endList = -1;
    lines.forEach(function (line, i) {
      const t = line.trim();
      if (t === '#EXT-X-DISCONTINUITY') pos.push(i);
      else if (t === '#EXT-X-ENDLIST') endList = i;
    });
    for (let i = 1; i < pos.length; i += 2) {
      const start = pos[i];
      const end = (i + 1 < pos.length) ? pos[i + 1] : endList;
      if (end > start) {
        for (let j = start; j <= end; j++) {
          if (j === endList) continue;
          del.add(j);
        }
      }
    }
  }
  /* 重组：保留全局头尾标签与剩余片段，合并删除后相邻或末尾的冗余不连续标记 */
  const out = [];
  lines.forEach(function (line, i) {
    if (del.has(i)) return;
    const t = line.trim();
    if (t && t.charAt(0) !== '#') {
      /* /hls/ 路由内 http→https：允许 http 上游播放列表，输出片段一律升级为 https；
         上游 302 降级到 http 时改走 /hls/seg 的 302 协议升级，不经本站转发视频字节 */
      const abs = m3u8Resolve(baseUrl, t);
      out.push(redirectSegments ? segmentRedirectUrl(abs) : upgradeScheme(abs));
    } else if (mode === 'segments' && t === '#EXT-X-DISCONTINUITY') {
      const prev = out.length ? out[out.length - 1].trim() : '';
      if (prev !== '#EXT-X-DISCONTINUITY' && prev !== '#EXT-X-ENDLIST') out.push(line);
    } else {
      out.push(line);
    }
  });
  return out.join('\n');
}

async function buildM3u8(url) {
  let pl = await fetchPlaylist(url);
  let base = pl.url, content = pl.content;
  if (content.indexOf('#EXT-X-STREAM-INF') !== -1) {
    const sub = firstStreamUri(content);
    if (!sub) throw new Error('主 m3u8 中未找到子 m3u8 地址');
    const subPl = await fetchPlaylist(m3u8Resolve(base, sub));
    base = subPl.url;
    content = subPl.content;
  }
  const mode = m3u8Mode(url);
  const plain = processM3u8(content, base, mode, false);
  const first = plain.split(/\r?\n/).map(function (l) { return l.trim(); })
    .find(function (l) { return l && l.charAt(0) !== '#'; });
  if (first && /^https:\/\//i.test(first)) {
    try {
      /* 上游 302 降级到 http 时，本份播放列表的片段改走 /hls/seg 的 302 协议升级 */
      if (await resolveHttpsSegment(first) !== first) return processM3u8(content, base, mode, true);
    } catch (e) { /* 探测失败则按常规 https 输出 */ }
  }
  return plain;
}

async function handleM3u8(req, res) {
  const q = new URL(req.url, 'http://localhost').searchParams;
  const input = (q.get('url') || '').trim();
  if (q.has('raw')) { await serveM3u8Raw(res, input); return; }
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 'no-store');
  if (!input) { jsonSend(res, 400, { code: 400, msg: '请提供 m3u8 地址' }); return; }
  try {
    await buildM3u8(input);
    jsonSend(res, 200, { code: 200, url: publicOrigin(req) + '/hls/' + m3u8PathEncode(input) });
  } catch (e) {
    jsonSend(res, 502, { code: 502, msg: '无法获取 m3u8：' + (e && e.message ? e.message : '网络错误') });
  }
}

/* 结果链接只编码会破坏路径结构的字符，保留 : 与 / 可读 */
function m3u8PathEncode(url) {
  return encodeURIComponent(url).replace(/%2F/gi, '/').replace(/%3A/gi, ':');
}

async function serveM3u8Raw(res, input) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 'no-store');
  if (!input) { res.statusCode = 400; res.setHeader('Content-Type', 'text/plain; charset=utf-8'); res.end('请提供 m3u8 地址'); return; }
  try {
    const processed = await buildM3u8(input);
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
    res.end(processed);
  } catch (e) {
    res.statusCode = 502;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.end('无法获取 m3u8：' + (e && e.message ? e.message : '网络错误'));
  }
}

/* ---------- 抖音（移植自 dy_simple.php） ---------- */

const DOUYIN_COOKIE = process.env.DOUYIN_COOKIE || 'ttwid=1%7CRejU7p-9wM-Qu_kG3IwTGTUCLrZHqB14nkyV-aaViJI%7C1790666684%7Cc31a024ddfe52459acaff945bb806643c229e0682cbced738176c70945f676a2';
const DOUYIN_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const DOUYIN_MOBILE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';

async function douyinExpand(shortUrl) {
  const r = await fetchGuarded(shortUrl, {
    headers: {
      'User-Agent': DOUYIN_UA,
      'Cookie': DOUYIN_COOKIE
    },
    signal: AbortSignal.timeout(15000)
  }, 5, '抖音链接');
  if (r.status >= 400) return shortUrl;
  return r.url || shortUrl;
}

function findDouyinVideoId(data) {
  const paths = [
    ['loaderData', 'video_(id)/page', 'videoInfoRes', 'item_list', 0, 'video'],
    ['videoInfoRes', 'item_list', 0, 'video'],
    ['item_list', 0, 'video']
  ];
  for (const path of paths) {
    let v = data;
    for (const key of path) {
      if (v && typeof v === 'object' && key in v) v = v[key];
      else { v = null; break; }
    }
    if (!v || typeof v !== 'object') continue;
    for (const key of ['play_addr', 'download_addr', 'play_addr_lowbr']) {
      const addr = v[key];
      if (!addr || typeof addr !== 'object') continue;
      if (typeof addr.uri === 'string' && /^v\d{1,2}[0-9a-z]{14,}$/i.test(addr.uri)) return addr.uri;
      const url0 = addr.url_list && addr.url_list[0];
      if (typeof url0 === 'string') {
        const m = /[?&]video_id=(v\d{1,2}[0-9a-z]{14,})/i.exec(url0);
        if (m) return m[1];
      }
    }
  }
  return findDouyinVideoIdDeep(data);
}

function findDouyinVideoIdDeep(data) {
  if (Array.isArray(data)) {
    for (const item of data) {
      const r = findDouyinVideoIdDeep(item);
      if (r) return r;
    }
    return null;
  }
  if (data && typeof data === 'object') {
    for (const key of Object.keys(data)) {
      const v = data[key];
      if (typeof v === 'string' && /^v\d{1,2}[0-9a-z]{14,}$/i.test(v)) return v;
      const r = findDouyinVideoIdDeep(v);
      if (r) return r;
    }
  }
  return null;
}

async function douyinFetchSharePage(awemeId, cookie) {
  const r = await fetch('https://www.iesdouyin.com/share/video/' + awemeId, {
    redirect: 'follow',
    headers: {
      'User-Agent': DOUYIN_MOBILE_UA,
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'zh-CN,zh;q=0.9',
      'Referer': 'https://www.douyin.com/',
      'Cookie': cookie || ''
    },
    signal: AbortSignal.timeout(15000)
  });
  if (!r.ok) return null;
  const raw = await r.text();
  let ttwid = '';
  try {
    const cookies = r.headers.getSetCookie ? r.headers.getSetCookie() : [];
    cookies.forEach(function (c) {
      const m = /^ttwid=([^;]+)/i.exec(c);
      if (m) ttwid = m[1];
    });
  } catch (e) { /* 忽略 */ }
  const m = /window\._ROUTER_DATA\s*=\s*(.*?)<\/script>/s.exec(raw)
    || /window\.__INITIAL_STATE__\s*=\s*(.*?)<\/script>/s.exec(raw);
  if (!m) return { data: null, ttwid: ttwid };
  let data;
  try { data = JSON.parse(m[1].trim().replace(/;$/, '')); } catch (e) { data = null; }
  return { data: data, ttwid: ttwid };
}

async function douyinVideoId(shareUrl) {
  const longUrl = await douyinExpand(shareUrl);
  const m = /(?:video|note)\/(\d+)/.exec(longUrl);
  if (!m) throw new Error('无法从链接中提取视频 ID，请确认分享链接完整');
  let cookie = DOUYIN_COOKIE;
  for (let i = 0; i < 2; i++) {
    const page = await douyinFetchSharePage(m[1], cookie);
    if (!page || !page.data) return '';
    const vid = findDouyinVideoId(page.data);
    if (vid) return vid;
    if (i === 0 && page.ttwid) {
      cookie = /ttwid=/.test(cookie)
        ? cookie.replace(/ttwid=[^;]+/, 'ttwid=' + page.ttwid)
        : 'ttwid=' + page.ttwid + '; ' + cookie;
    }
  }
  return '';
}

module.exports = {
  publicOrigin,
  extractFirstUrl,
  detectLinkType,
  XGPLAY_SEGMENT_RANGES,
  inSegmentRanges,
  m3u8Resolve,
  m3u8Mode,
  fetchPlaylist,
  firstStreamUri,
  processM3u8,
  buildM3u8,
  handleM3u8,
  m3u8PathEncode,
  upgradeScheme,
  segmentRedirectUrl,
  serveSegmentRedirect,
  serveM3u8Raw,
  DOUYIN_COOKIE,
  DOUYIN_UA,
  DOUYIN_MOBILE_UA,
  douyinExpand,
  findDouyinVideoId,
  findDouyinVideoIdDeep,
  douyinFetchSharePage,
  douyinVideoId
};

},
"src/views/card.js": function (module, exports, require) {
'use strict';

const { csrfInput } = require('../auth');
const { approvedComments, commentForm, commentsHtml } = require('../comments');
const { owoReplace } = require('../emoji');
const { markdownToHtml } = require('../markdown');
const { extractPlayers, images, linkBlank, mediaParse, momentText } = require('../media');
const renderCache = require('../renderCache');
const { extractLinks, linkCardHtml, linkCardsHtml, linkKey } = require('../linkPreview');
const postAccess = require('../postAccess');
const { mailAvatar, opt, siteMailAvatar, userAvatarUrl } = require('../site');
const { state } = require('../state');
const { esc, fmtDate } = require('../utils');

/* 列表正文：已生成长条卡片的 markdown 链接整段移除（连纯文字也不保留），
   内容统一由卡片展示，避免正文与卡片重复。仅删除能匹配到卡片 URL 的 [文字](url)，
   保留脚注、图片与其它超链接；删除后合并产生的新空格。 */
function stripCardLinks(html, links) {
  if (!Array.isArray(links) || !links.length || String(html).indexOf('<a') === -1) return String(html);
  const keys = new Set();
  links.forEach(function (l) { const k = linkKey(l.url); if (k) keys.add(k); });
  if (!keys.size) return String(html);
  const out = String(html).replace(/<a\s[^>]*\bhref="([^"]*)"[^>]*>[\s\S]*?<\/a>/gi, function (m, href) {
    const k = linkKey(href);
    return k && keys.has(k) ? '' : m;
  });
  return out.replace(/[ \t]{2,}/g, ' ');
}

/* 详情正文：把命中长条卡片的 markdown 链接就地替换为单张卡片，卡片出现在原文对应位置，
   其余文字与脚注保持不动。列表页改用 stripCardLinks + 末尾统一追加，互不影响。 */
function inlineCardLinks(html, links) {
  if (!Array.isArray(links) || !links.length || String(html).indexOf('<a') === -1) return String(html);
  const map = new Map();
  links.forEach(function (l) { const k = linkKey(l.url); if (k) map.set(k, l); });
  if (!map.size) return String(html);
  return String(html).replace(/<a\s[^>]*\bhref="([^"]*)"[^>]*>[\s\S]*?<\/a>/gi, function (m, href) {
    const k = linkKey(href);
    const item = k && map.get(k);
    return item ? linkCardHtml(item) : m;
  });
}

/* 正文解析结果按内容指纹缓存，列表/搜索/详情重复渲染时不再重复解析 */
function renderPost(post) {
  return renderCache.get(post, function () {
    const raw = markdownToHtml(mediaParse(post.text));
    const extracted = extractPlayers(raw);
    const links = extractLinks(post.text);
    const listHtml = momentText(extracted[1], true);
    return {
      raw: raw,
      detail: owoReplace(inlineCardLinks(linkBlank(raw), links)),
      players: extracted[0].replace(/<div class="video-tabs">[\s\S]*?<\/div>/g, ''),
      list: owoReplace(stripCardLinks(listHtml, links)),
      search: momentText(mediaParse(post.text), false),
      images: images(raw),
      links: links
    };
  });
}

/* 供搜索使用，避免重复做 mediaParse + momentText */
function postSearchText(post) {
  return renderPost(post).search;
}

function cardHtml(post, detail, ctx) {
  /* 列表中的加密动态：已解锁（或作者/超管）正常渲染，其余只显示标题 + 提示 */
  const unlocked = postAccess.canBypassLock(ctx && ctx.me, post)
    || postAccess.isUnlocked(ctx && ctx.cookies, post.cid);
  const lockedInList = !detail && postAccess.isEncrypted(post) && !unlocked;
  const rendered = renderPost(post);
  const back = (ctx && ctx.path) || '/';
  const text = lockedInList
    ? '<p class="fc-locked-note">' + esc(post.title || ('动态 #' + post.cid)) + '</p>'
      + '<p class="fc-locked-hint">这条动态已加密，请输入访问密码查看</p>'
      + '<form class="fc-unlock-form fc-unlock-inline" method="post" action="/post/' + post.cid + '/unlock">'
      + csrfInput()
      + '<input type="hidden" name="cid" value="' + post.cid + '">'
      + '<input type="hidden" name="back" value="' + esc(back) + '">'
      + '<div class="fc-unlock-row">'
      + '<input type="password" name="password" placeholder="请输入访问密码" autocomplete="current-password" required>'
      + '<button class="fc-unlock-submit" type="submit">解锁查看</button></div>'
      + '<p class="fc-unlock-tip">解锁后 7 天内无需重复输入</p>'
      + '</form>'
    : (detail ? rendered.detail : rendered.list);
  const players = detail || lockedInList ? '' : rendered.players;

  const likeNum = Number(state.likes[String(post.cid)] || 0);
  const total = approvedComments(post.cid).length;
  const permalink = '/post/' + post.cid + '/';
  const owner = state.users.find(function (u) { return Number(u.uid) === Number(post.uid); });
  const author = (owner && (owner.nickname || owner.username)) || post.author || opt('title', 'FriendCircle');
  const authorUrl = '/author/' + encodeURIComponent(author);
  const avatar = userAvatarUrl(owner) || ((owner && owner.mail) ? mailAvatar(owner.mail) : siteMailAvatar());
  const location = post.location || '';

  let html = '<article class="fc-card" data-cid="' + post.cid + '">';
  html += '<div class="fc-card-side"><div class="fc-card-avatar">'
    + '<a href="' + esc(authorUrl) + '" title="' + esc(author) + '"><img src="' + esc(avatar) + '" alt="' + esc(author) + '" loading="lazy" onerror="this.onerror=null;this.src=\'/assets/img/avatar.svg\';"></a>'
    + '</div>';
  if (detail) {
    html += '<a class="fc-back-float" href="/" title="返回" aria-label="返回">'
      + '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6" /></svg>'
      + '</a>';
  }
  html += '</div>';

  html += '<div class="fc-card-body">';
  html += '<div class="fc-card-head">';
  html += '<div class="fc-card-name"><p><a href="' + esc(authorUrl) + '">' + esc(author) + '</a></p></div>';
  html += detail
    ? '<div class="fc-text fc-detail-text">' + text + '</div>'
    : (lockedInList
      ? '<div class="fc-text fc-locked-card">' + text + '</div>'
      : '<div class="fc-text fc-fold">' + text + '</div>');
  if (!detail && !lockedInList) html += '<a class="fc-fulltext" href="' + permalink + '" hidden>全文</a>';
  html += '</div>';

  if (!detail && !lockedInList) html += players;

  /* 九宫格仅用于列表卡片；详情页图片按正文原样顺排展示 */
  if (!detail && !lockedInList) {
    const allImages = rendered.images;
    const shown = allImages.slice(0, 9);
    const more = allImages.length - shown.length;
    if (shown.length) {
      html += '<div class="fc-gallery"';
      /* 九宫格只渲染前 9 张，但灯箱需要浏览全部图片，故把完整列表写入 data 属性 */
      if (more > 0) html += ' data-images="' + esc(JSON.stringify(allImages)) + '"';
      html += '>';
      shown.forEach(function (src, i) {
        html += '<div class="fc-photo"><img src="' + esc(src) + '" alt="" loading="lazy">';
        if (i === 8 && more > 0) html += '<span class="fc-photo-more">+' + more + '</span>';
        html += '</div>';
      });
      html += '</div>';
    }
  }

  if (location) {
    html += '<div class="fc-location"><a>' + esc(location) + '</a></div>';
  }

  /* 列表卡片：正文下方的长条链接卡片（网页占位异步填充，文件直接渲染） */
  if (!detail && !lockedInList) html += linkCardsHtml(rendered.links);

  html += '<div class="fc-card-footer">';
  html += '<div class="fc-card-time"><a href="' + permalink + '"><span data-time="' + post.created + '">' + fmtDate(post.created) + '</span></a></div>';
  html += '<div class="fc-card-actions">';
  html += '<div class="fc-action-capsule">';
  html += '<button class="pill-btn like-btn" type="button" data-cid="' + post.cid + '" data-url="/like.php" aria-label="赞">'
    + '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" /></svg>'
    + '<span class="pill-text">赞</span></button><p></p>';
  html += '<button class="pill-btn comment-btn" type="button" data-cid="' + post.cid + '" aria-label="评论">'
    + '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" /></svg>'
    + '<span class="pill-text">评论</span></button>';
  html += '</div>';
  html += '<div class="fc-action-dots" title="赞、评论"><p class="fc-action-icon"></p><p></p></div>';
  html += '</div></div>';

  const showPanel = likeNum > 0 || total > 0;
  if (!lockedInList) {
    html += '<div class="fc-panel"' + (detail ? ' id="comments"' : '') + (showPanel ? '' : ' hidden') + '>';
    html += '<div class="fc-likes"' + (likeNum <= 0 ? ' hidden' : '') + '>'
      + '<div class="fc-likes-icon"><svg viewBox="0 0 24 24" fill="currentColor" stroke="none"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" /></svg></div>'
      + '<ul class="fc-likes-list"><li><span class="like-count">' + likeNum + '</span>&nbsp;人点赞</li></ul></div>';
    html += '<div class="fc-inline-list">'
      + commentsHtml(post.cid, permalink, total, detail ? null : Math.max(1, Number(opt('inlineComments', 5)) || 5))
      + '</div>';
    html += commentForm(post, ctx, detail);
    html += '</div>';
  }

  html += '</div></article>';
  return html;
}

/* 加密动态的解锁页：只显示标题与密码表单，正文不渲染 */
function unlockPage(post, error, ctx, back) {
  let html = '<div class="fc-detail-bar"><a class="fc-detail-back" href="/">'
    + '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6" /></svg>返回</a>'
    + '<span class="fc-detail-title">加密动态</span></div>';
  html += '<article class="fc-card"><div class="fc-card-body"><div class="fc-card-head">';
  html += '<div class="fc-card-name fc-unlock-name"><p>' + esc(post.title || ('动态 #' + post.cid)) + '</p></div>';
  html += '<div class="fc-unlock-box"><div class="fc-unlock-icon">'
    + '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>'
    + '</div><h2 class="fc-unlock-title">加密动态</h2>'
    + '<p class="fc-unlock-desc">' + esc(post.title || ('动态 #' + post.cid)) + ' 需要访问密码才能查看</p>';
  if (error) html += '<div class="fc-unlock-error">' + esc(error) + '</div>';
  html += '<form class="fc-unlock-form" method="post" action="/post/' + post.cid + '/unlock">'
    + csrfInput()
    + '<input type="hidden" name="cid" value="' + post.cid + '">'
    + (back ? '<input type="hidden" name="back" value="' + esc(back) + '">' : '')
    + '<div class="fc-unlock-row">'
    + '<input type="password" name="password" placeholder="请输入访问密码" autocomplete="current-password" required>'
    + '<button class="fc-unlock-submit" type="submit">解锁查看</button></div>'
    + '<p class="fc-unlock-tip">解锁后 7 天内无需重复输入</p>'
    + '</form></div>';
  html += '</div></div></article>';
  return html;
}

module.exports = {
  cardHtml,
  postSearchText,
  renderPost,
  unlockPage
};

},
"src/markdown.js": function (module, exports, require) {
'use strict';

const { sanitizeHtml, safeUrl } = require('./sanitize');
const { esc } = require('./utils');

function mdEscape(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function mdInline(text) {
  if (!text) return '';
  const codes = [];
  const tags = [];
  let s = String(text);

  /* 行内代码先占位，避免内部符号被继续解析 */
  s = s.replace(/`([^`\n]+)`/g, function (m, code) {
    codes.push(code);
    return '\u0000C' + (codes.length - 1) + '\u0000';
  });

  /* 已有 HTML 标签占位，避免属性被误处理 */
  s = s.replace(/<\/?[a-zA-Z][^>]*>/g, function (m) {
    tags.push(m);
    return '\u0000H' + (tags.length - 1) + '\u0000';
  });

  /* URL 允许一层括号（如 javascript:alert(1) 会被后续协议过滤），避免吞掉相邻链接 */
  s = s.replace(/!\[([^\]]*)\]\(\s*((?:[^()\s]|\([^()]*\))+)(?:\s+["']([^"']*)["'])?\s*\)/g, function (m, alt, url, title) {
    const safe = safeUrl(url, 'src');
    if (!safe) return '';
    return '<img src="' + esc(safe) + '" alt="' + esc(alt) + '"' + (title ? ' title="' + esc(title) + '"' : '') + '>';
  });
  s = s.replace(/\[([^\]]+)\]\(\s*((?:[^()\s]|\([^()]*\))+)(?:\s+["']([^"']*)["'])?\s*\)/g, function (m, label, url, title) {
    const safe = safeUrl(url, 'href');
    if (!safe) return label;
    return '<a href="' + esc(safe) + '" target="_blank" rel="noopener noreferrer nofollow"'
      + (title ? ' title="' + esc(title) + '"' : '') + '>' + label + '</a>';
  });

  /* 脚注引用：[^id] → 上标编号（按首次出现顺序编号） */
  if (mdFnCtx) {
    s = s.replace(/\[\^([^\]\s]+)\]/g, function (m, id) {
      if (!Object.prototype.hasOwnProperty.call(mdFnCtx.map, id)) return m;
      let n = mdFnCtx.used.indexOf(id);
      if (n === -1) {
        mdFnCtx.used.push(id);
        n = mdFnCtx.used.length - 1;
      }
      return '<sup class="fc-fn-ref" id="fnref-' + esc(id) + '"><a href="#fn-' + esc(id) + '">[' + (n + 1) + ']</a></sup>';
    });
  }

  s = s.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/__([^_\n]+)__/g, '<strong>$1</strong>');
  s = s.replace(/~~([^~\n]+)~~/g, '<del>$1</del>');
  s = s.replace(/(^|[^*\w])\*([^*\n]+)\*/g, '$1<em>$2</em>');
  s = s.replace(/(^|[^_\w])_([^_\n]+)_/g, '$1<em>$2</em>');

  s = s.replace(/\u0000H(\d+)\u0000/g, function (m, i) { return tags[Number(i)]; });
  s = s.replace(/\u0000C(\d+)\u0000/g, function (m, i) { return '<code>' + mdEscape(codes[Number(i)]) + '</code>'; });
  return s;
}

function mdIsBlockStart(line) {
  const t = line.trim();
  return t === ''
    || /^```/.test(t)
    || /^#{1,6}\s+/.test(t)
    || /^(?:[-*+]|\d+[.)])\s+/.test(t)
    || /^>\s?/.test(t)
    || /^(?:-\s*){3,}$/.test(t)
    || /^\s*\|.*\|\s*$/.test(t)
    || /^(?:\*\s*){3,}$/.test(t)
    || /^(?:_\s*){3,}$/.test(t)
    || t.charAt(0) === '<'
    || /^\u0000B\d+\u0000$/.test(t);
}

/* 多行原生 HTML 块整体保护，避免被 Markdown 行解析拆断（例如播放器容器） */
function mdProtectHtmlBlocks(text, blocks) {
  const tags = 'div|table|figure|section|article|details|iframe|video|audio|ul|ol|blockquote|form|fieldset';
  const startRe = new RegExp('^\\s*<(' + tags + ')\\b', 'i');
  const lines = text.split('\n');
  const out = [];
  let i = 0;
  while (i < lines.length) {
    const m = lines[i].match(startRe);
    if (!m) { out.push(lines[i]); i++; continue; }
    const tag = m[1].toLowerCase();
    const openRe = new RegExp('<' + tag + '\\b', 'gi');
    const closeRe = new RegExp('</' + tag + '\\s*>', 'gi');
    let depth = 0;
    let j = i;
    let ended = false;
    for (; j < lines.length; j++) {
      const opens = (lines[j].match(openRe) || []).length;
      const closes = (lines[j].match(closeRe) || []).length;
      depth += opens - closes;
      if (depth <= 0 && (opens || closes)) { ended = true; break; }
    }
    if (ended) {
      blocks.push(lines.slice(i, j + 1).join('\n'));
      out.push('\u0000B' + (blocks.length - 1) + '\u0000');
      i = j + 1;
    } else {
      out.push(lines[i]);
      i++;
    }
  }
  return out.join('\n');
}

/* 脚注上下文：markdownToHtml 渲染期间有效 */
let mdFnCtx = null;

/* 收集 [^id]: 说明 定义（跳过代码块），返回去掉定义后的文本 */
function collectFootnotes(src) {
  const map = {};
  const order = [];
  const kept = [];
  let inFence = false;
  src.split('\n').forEach(function (line) {
    if (/^\s*```/.test(line)) { inFence = !inFence; kept.push(line); return; }
    if (!inFence) {
      const m = line.match(/^\[\^([^\]\s]+)\]:[ \t]*(.+?)\s*$/);
      if (m) {
        if (!Object.prototype.hasOwnProperty.call(map, m[1])) { map[m[1]] = m[2]; order.push(m[1]); }
        kept.push('');
        return;
      }
    }
    kept.push(line);
  });
  return { text: kept.join('\n'), map: map, order: order };
}

/* 脚注列表：只输出正文中引用过的条目，编号与引用顺序一致 */
function footnoteHtml(ctx) {
  if (!ctx.used.length) return '';
  const items = ctx.used.map(function (id) {
    return '<li id="fn-' + esc(id) + '"><span>' + mdInline(ctx.map[id]) + '</span>'
      + ' <a class="fc-fn-back" href="#fnref-' + esc(id) + '" aria-label="返回正文">↩</a></li>';
  }).join('');
  return '<section class="fc-footnotes"><h4>脚注</h4><ol>' + items + '</ol></section>';
}

/* 允许 Markdown 与 HTML / 短代码混排：HTML 块原样保留，Markdown 块正常转换 */
function markdownToHtml(src) {
  if (mdFnCtx) return mdRender(src);
  const fn = collectFootnotes(String(src == null ? '' : src).replace(/\r\n?/g, '\n'));
  const ctx = { map: fn.map, order: fn.order, used: [] };
  mdFnCtx = ctx;
  let html;
  try {
    html = mdRender(fn.text);
  } finally {
    mdFnCtx = null;
  }
  return sanitizeHtml(html + footnoteHtml(ctx));
}

function mdRender(src) {
  let s = String(src == null ? '' : src).replace(/\r\n?/g, '\n');
  const blocks = [];
  s = s.replace(/<(pre|script|style|textarea)\b[\s\S]*?<\/\1\s*>/gi, function (m) {
    blocks.push(m);
    return '\u0000B' + (blocks.length - 1) + '\u0000';
  });
  s = mdProtectHtmlBlocks(s, blocks);

  const lines = s.split('\n');
  const out = [];
  let i = 0;

  const splitRow = function (line) {
    let t = String(line).trim();
    if (t.charAt(0) === '|') t = t.slice(1);
    if (t.charAt(t.length - 1) === '|') t = t.slice(0, -1);
    return t.split('|').map(function (c) { return c.trim(); });
  };
  const isTableSep = function (line) {
    return /^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(line);
  };

  const indentOf = function (l) {
    return l.replace(/\t/g, '  ').match(/^\s*/)[0].length;
  };
  const isListLine = function (l) {
    return /^\s*(?:[-*+]|\d+[.)])\s+/.test(l);
  };
  const listTypeOf = function (l) {
    return /^\s*\d+[.)]\s+/.test(l) ? 'ol' : 'ul';
  };
  /* 有序列表保留书写时的起始编号，例如从 3. 开始应渲染为 3、4、5 */
  const listStartOf = function (l) {
    const m = l.match(/^\s*(\d+)[.)]\s+/);
    if (!m) return 1;
    return Math.max(0, parseInt(m[1], 10) || 0);
  };
  const renderLi = function (item) {
    const task = item.match(/^\[([ xX])\]\s+([\s\S]*)$/);
    if (task) {
      return '<li class="fc-task"><input type="checkbox" disabled' + (task[1].toLowerCase() === 'x' ? ' checked' : '') + '> ' + mdInline(task[2]) + '</li>';
    }
    return '<li>' + mdInline(item) + '</li>';
  };
  /* 按缩进递归解析列表：更深缩进归入上一个 li，遇到更浅缩进或换类型即结束 */
  const parseList = function (idx, base) {
    const type = listTypeOf(lines[idx]);
    const start = type === 'ol' ? listStartOf(lines[idx]) : 1;
    let html = '<' + type + (type === 'ol' && start !== 1 ? ' start="' + start + '"' : '') + '>';
    while (idx < lines.length && isListLine(lines[idx])) {
      const ind = indentOf(lines[idx]);
      if (ind < base) break;
      if (ind > base) {
        const sub = parseList(idx, ind);
        html = html.replace(/<\/li>$/, '') + sub.html + '</li>';
        idx = sub.idx;
        continue;
      }
      if (listTypeOf(lines[idx]) !== type) break;
      html += renderLi(lines[idx].replace(/^\s*(?:[-*+]|\d+[.)])\s+/, ''));
      idx++;
    }
    return { html: html + '</' + type + '>', idx: idx };
  };

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (trimmed === '') { i++; continue; }

    const blockOnly = trimmed.match(/^\u0000B(\d+)\u0000$/);
    if (blockOnly) {
      out.push(blocks[Number(blockOnly[1])]);
      i++;
      continue;
    }

    const fence = line.match(/^\s*```\s*([\w+#.-]*)\s*$/);
    if (fence) {
      const lang = fence[1];
      const buf = [];
      i++;
      while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) {
        buf.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      out.push('<pre><code' + (lang ? ' class="language-' + esc(lang) + '"' : '') + '>'
        + mdEscape(buf.join('\n')) + '</code></pre>');
      continue;
    }

    const heading = line.match(/^\s*(#{1,6})\s+(.*?)\s*#*\s*$/);
    if (heading) {
      const level = heading[1].length;
      out.push('<h' + level + '>' + mdInline(heading[2]) + '</h' + level + '>');
      i++;
      continue;
    }

    if (/^\s*(?:-\s*){3,}$/.test(line) || /^\s*(?:\*\s*){3,}$/.test(line) || /^\s*(?:_\s*){3,}$/.test(line)) {
      out.push('<hr>');
      i++;
      continue;
    }

    if (line.indexOf('|') !== -1 && i + 1 < lines.length && isTableSep(lines[i + 1])) {
      const heads = splitRow(line);
      const aligns = splitRow(lines[i + 1]).map(function (c) {
        const left = c.charAt(0) === ':';
        const right = c.charAt(c.length - 1) === ':';
        return left && right ? 'center' : right ? 'right' : left ? 'left' : '';
      });
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].trim() !== '' && lines[i].indexOf('|') !== -1) {
        rows.push(splitRow(lines[i]));
        i++;
      }
      let table = '<table><thead><tr>' + heads.map(function (h, k) {
        return '<th' + (aligns[k] ? ' style="text-align:' + aligns[k] + '"' : '') + '>' + mdInline(h) + '</th>';
      }).join('') + '</tr></thead>';
      if (rows.length) {
        table += '<tbody>' + rows.map(function (r) {
          return '<tr>' + heads.map(function (h, k) {
            return '<td' + (aligns[k] ? ' style="text-align:' + aligns[k] + '"' : '') + '>' + mdInline(r[k] || '') + '</td>';
          }).join('') + '</tr>';
        }).join('') + '</tbody>';
      }
      out.push('<div class="fc-table-wrap">' + table + '</table></div>');
      continue;
    }

    if (/^\s*>\s?/.test(line)) {
      const buf = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        buf.push(lines[i].replace(/^\s*>\s?/, ''));
        i++;
      }
      out.push('<blockquote>' + markdownToHtml(buf.join('\n')) + '</blockquote>');
      continue;
    }

    if (isListLine(line)) {
      const r = parseList(i, indentOf(line));
      out.push(r.html);
      i = r.idx;
      continue;
    }

    /* 原生 HTML 行原样输出，交给已有模板与短代码逻辑处理 */
    if (trimmed.charAt(0) === '<') {
      out.push(line);
      i++;
      continue;
    }

    const buf = [];
    while (i < lines.length && !mdIsBlockStart(lines[i])) {
      buf.push(lines[i].trim());
      i++;
    }
    if (buf.length) out.push('<p>' + mdInline(buf.join(' ')) + '</p>');
  }

  return out.join('\n').replace(/\u0000B(\d+)\u0000/g, function (m, idx) {
    return blocks[Number(idx)];
  });
}

module.exports = {
  mdEscape,
  mdInline,
  mdIsBlockStart,
  mdProtectHtmlBlocks,
  mdFnCtx,
  collectFootnotes,
  footnoteHtml,
  markdownToHtml,
  mdRender
};

},
"src/sanitize.js": function (module, exports, require) {
'use strict';

/* 轻量 HTML 白名单净化：零依赖，用于正文渲染。
   保留 Markdown 结构与本站短代码生成的播放器属性，剔除脚本、事件属性与危险协议。 */

const { esc } = require('./utils');

const ALLOWED_TAGS = new Set([
  'p', 'br', 'hr', 'div', 'span', 'section', 'article', 'figure', 'figcaption',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'pre', 'code',
  'ul', 'ol', 'li', 'table', 'thead', 'tbody', 'tr', 'th', 'td',
  'b', 'strong', 'i', 'em', 'u', 's', 'del', 'strike', 'mark', 'sub', 'sup', 'small',
  'a', 'img', 'video', 'audio', 'source', 'track'
]);

const VOID_TAGS = new Set(['br', 'hr', 'img', 'source', 'track']);

/* 整段移除（含内容）的危险元素 */
const DROP_ELEMENTS = 'script|style|iframe|object|embed|template|svg|math|noscript|form|textarea|frame|frameset|applet|base|link|meta';

const GLOBAL_ATTRS = ['class', 'id', 'title', 'style', 'data-*'];
const TAG_ATTRS = {
  a: ['href', 'target', 'rel', 'name'],
  img: ['src', 'alt', 'width', 'height', 'loading'],
  ol: ['start', 'type'],
  ul: ['type'],
  li: ['value', 'type'],
  td: ['colspan', 'rowspan', 'align'],
  th: ['colspan', 'rowspan', 'align'],
  video: ['src', 'controls', 'autoplay', 'loop', 'muted', 'poster', 'preload', 'playsinline'],
  audio: ['src', 'controls', 'autoplay', 'loop', 'muted', 'preload'],
  source: ['src', 'type'],
  track: ['src', 'type', 'label', 'srclang', 'default']
};

function safeUrl(value, attr) {
  let s = String(value == null ? '' : value).replace(/[\u0000-\u001f\u007f]/g, '').trim();
  if (!s) return '';
  if (/^(?:javascript|vbscript|livescript|mocha|file):/i.test(s)) return '';
  if (/^data:/i.test(s)) {
    if (attr === 'src' && /^data:image\/(?:png|jpe?g|gif|webp);base64,[A-Za-z0-9+/=\s]+$/i.test(s)) {
      return s.replace(/\s/g, '');
    }
    return '';
  }
  if (/^mailto:/i.test(s)) return attr === 'href' && /^mailto:[^\s@]+@[^\s@]+/i.test(s) ? s : '';
  if (/^https?:\/\//i.test(s)) return s;  // 明确放行 http(s)
  if (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(s)) return '';  // 其他未知协议一律拒绝
  return s;  // 协议相对、相对路径
}

/* 短代码生成的属性已 esc 过一次，净化时需先还原实体，避免 &amp;amp; 双重转义 */
function decodeAttr(value) {
  return String(value).replace(/&(amp|lt|gt|quot|#0?39|#x27|#10|#xa);/gi, function (m, name) {
    const k = name.toLowerCase();
    if (k === 'amp') return '&';
    if (k === 'lt') return '<';
    if (k === 'gt') return '>';
    if (k === 'quot') return '"';
    /* data-urls 用 &#10; 分隔多集地址；必须在此解码，否则后续 esc 会变成 &amp;#10; */
    if (k === '#10' || k === '#xa') return '\n';
    return "'";
  });
}

function safeStyle(value) {
  const s = String(value == null ? '' : value);
  if (/expression\s*\(|-moz-binding\s*:|behavior\s*:|url\s*\(\s*['"]?\s*(?:javascript|vbscript|data):/i.test(s)) return '';
  return s;
}

function sanitizeAttrs(tag, raw) {
  const out = [];
  const re = /([:\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;
  const allowed = GLOBAL_ATTRS.concat(TAG_ATTRS[tag] || []);
  let m;
  while ((m = re.exec(raw)) !== null) {
    const name = m[1].toLowerCase();
    let value = decodeAttr(m[2] !== undefined ? m[2] : (m[3] !== undefined ? m[3] : (m[4] || '')));
    if (/^on[a-z]+$/.test(name) || name === 'srcdoc' || name === 'formaction' || name === 'xlink:href') continue;
    const okay = allowed.some(function (a) {
      return a === name || (a === 'data-*' && /^data-[a-z0-9_-]+$/i.test(name));
    });
    if (!okay) continue;
    if (name === 'href' || name === 'src' || name === 'poster') {
      value = safeUrl(value, name);
      if (!value) continue;
    } else if (name === 'start' || name === 'value') {
      /* 有序列表起始编号，仅允许整数 */
      if (!/^-?\d+$/.test(value.trim())) continue;
      value = value.trim();
    } else if (name === 'style') {
      value = safeStyle(value);
      if (!value.trim()) continue;
    }
    /* 换行还原为实体，避免 esc 把 & 转义成 &amp; 导致浏览器读到字面 &#10; */
    out.push(' ' + name + '="' + esc(value).replace(/\n/g, '&#10;') + '"');
  }
  return out.join('');
}

function sanitizeHtml(html) {
  let s = String(html == null ? '' : html);
  s = s.replace(/<!--[\s\S]*?-->/g, '').replace(/<\?[\s\S]*?\?>/g, '').replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, '');

  let prev;
  do {
    prev = s;
    s = s.replace(new RegExp('<(' + DROP_ELEMENTS + ')\\b[^>]*>[\\s\\S]*?<\\/\\1\\s*>', 'gi'), '');
    s = s.replace(new RegExp('<(' + DROP_ELEMENTS + ')\\b[^>]*\\/?>', 'gi'), '');
  } while (s !== prev);

  return s.replace(/<\/?([a-zA-Z][a-zA-Z0-9]*)\b([^>]*)>/g, function (full, rawTag, rawAttrs) {
    const tag = rawTag.toLowerCase();
    if (!ALLOWED_TAGS.has(tag)) return '';
    if (full.charAt(1) === '/') return VOID_TAGS.has(tag) ? '' : '</' + tag + '>';
    const selfClosing = /\/\s*$/.test(rawAttrs);
    const attrs = sanitizeAttrs(tag, rawAttrs.replace(/\/\s*$/, ''));
    return '<' + tag + attrs + (selfClosing ? ' />' : '>');
  });
}

module.exports = {
  sanitizeHtml,
  safeUrl
};

},
"src/media.js": function (module, exports, require) {
'use strict';

const { biliUrlInfo } = require('./bili');
const { resolve: resolveMeting } = require('./meting');
const { esc } = require('./utils');

function parseAtts(text) {
  const atts = {};
  const re = /([\w-]+)\s*=\s*"([^"]*)"|([\w-]+)\s*=\s*'([^']*)'|([\w-]+)\s*=\s*([^\s'"]+)/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    if (m[1]) atts[m[1]] = m[2];
    else if (m[3]) atts[m[3]] = m[4];
    else if (m[5]) atts[m[5]] = m[6];
  }
  return atts;
}

function cleanValue(v) {
  return String(v)
    .replace(/\\\//g, '/')
    .replace(/<[^>]*>/g, '')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&amp;/g, '&')
    .trim();
}

function aplayerHtml(name, artist, url, cover, lrc) {
  return '<div class="aplayer fc-aplayer"'
    + ' data-name="' + esc(name) + '"'
    + ' data-artist="' + esc(artist) + '"'
    + ' data-url="' + esc(url) + '"'
    + ' data-cover="' + esc(cover) + '"'
    + ' data-lrc="' + esc(lrc) + '"></div>';
}

function isUrl(v) {
  return /^(?:https?:)?\/\//i.test(v) || /^\//.test(v);
}

function metingHtml(api) {
  return '<div class="aplayer fc-aplayer fc-aplayer-api" data-api="' + esc(api) + '"></div>';
}

/* [Music url="..."] 中直接写第三方 Meting API 时按接口渲染（需带 server 与 id 查询参数） */
function thirdPartyMetingApi(value) {
  const s = cleanValue(value);
  if (!/^https?:\/\//i.test(s)) return '';
  try {
    const u = new URL(s);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
    if (u.username || u.password) return '';
    if (!u.searchParams.get('server') || !u.searchParams.get('id')) return '';
    u.hash = '';
    return u.toString();
  } catch (e) {
    return '';
  }
}

/* 兼容 WordPress / Hexo 常见的 [meting] 标签与 meting api 地址 */
function metingAttrs(attrs) {
  const a = parseAtts(attrs);
  const value = a.api || a.url || a.meting || (a.server
    ? [a.server, a.type || 'song', a.id || ''].filter(Boolean).join('/')
    : '');
  const r = value ? resolveMeting(cleanValue(value)) : null;
  return r ? metingHtml(r.api) : '';
}

/* B 站视频转本站 MPD：保留链接中的 ?p=N 分集参数 */
function biliMpdUrl(v) {
  const info = biliUrlInfo(v);
  if (!info) return '';
  return '/tools/mpd?bvid=' + encodeURIComponent(info.bvid) + (info.p > 1 ? '&p=' + info.p : '');
}

function mediaParse(html) {
  const parts = String(html).split(/(<pre\b[\s\S]*?<\/pre>|<code\b[\s\S]*?<\/code>)/i);
  return parts.map(function (part) {
    if (/^<(?:pre|code)\b/i.test(part)) return part;
    return mediaParseSegment(part);
  }).join('');
}

function mediaParseSegment(html) {
  let s = String(html);
  if (s.indexOf('[') === -1) return s;

  /* Meting 标签：[meting server="netease" type="song" id="123"] 或 [meting]netease/song/123[/meting] */
  s = s.replace(/\[meting\s*\]\s*([^\[\]\s]+)\s*\[\/meting\]/gi, function (m, value) {
    const r = resolveMeting(cleanValue(value));
    return r ? metingHtml(r.api) : m;
  });
  s = s.replace(/\[meting\s*([^\]]*)\/?\]/gi, function (m, attrs) {
    return metingAttrs(attrs) || m;
  });

  s = s.replace(/\[Music\s*(\{[\s\S]*?\})\s*\/\]/gi, function (m, json) {
    try {
      const d = JSON.parse(cleanValue(json));
      const url = d.url ? cleanValue(d.url) : '';
      if (!url) return m;
      /* url 是 Meting 链接（本站 API / 平台链接 / server/type/id）时按 Meting 渲染 */
      const r = resolveMeting(url);
      if (r) return metingHtml(r.api);
      return aplayerHtml(
        d.name || d.title || '',
        d.artist || d.author || '',
        url,
        d.pic || '',
        d.lrc || ''
      );
    } catch (e) { return m; }
  });

  s = s.replace(/\[Music\s*\]\s*([^\[\]\s]+)\s*\[\/Music\]/gi, function (m, api) {
    const a = cleanValue(api);
    const r = resolveMeting(a);
    if (r) return metingHtml(r.api);
    if (!/^https?:\/\//i.test(a)) return m;
    return metingHtml(a);
  });

  s = s.replace(/\[Music[^\]]*api="([^"]+)"[^\]]*\/\]/gi, function (m, api) {
    const a = cleanValue(api);
    const r = resolveMeting(a);
    if (r) return metingHtml(r.api);
    if (!/^https?:\/\//i.test(a)) return m;
    return metingHtml(a);
  });

  s = s.replace(/\[Music([^\]]*)\]/gi, function (m, attrs) {
    const a = parseAtts(attrs);
    if (a.api || a.meting || a.server) {
      const r = metingAttrs(attrs);
      if (r) return r;
    }
    const url = a.url ? cleanValue(a.url) : '';
    if (!url) return m;
    /* 关键：url 值是 Meting 链接则走 Meting 播放器，否则按普通音频直链渲染 */
    const r = resolveMeting(url);
    if (r) return metingHtml(r.api);
    /* 第三方 Meting API 直链：带 server 与 id 查询参数时按接口渲染 */
    const thirdParty = thirdPartyMetingApi(url);
    if (thirdParty) return metingHtml(thirdParty);
    return aplayerHtml(
      a.title ? cleanValue(a.title) : '',
      a.author ? cleanValue(a.author) : '',
      url,
      a.pic ? cleanValue(a.pic) : '',
      a.lrc ? cleanValue(a.lrc) : ''
    );
  });

  s = s.replace(/\[(?:play|video)\]([\s\S]*?)\[\/(?:play|video)\]/gi, function (m, inner) {
    const cleaned = inner.replace(/<br\s*\/?>/gi, '\n');
    const urls = [];
    const titles = [];
    cleaned.split(/\s*\n\s*/).forEach(function (line) {
      line = cleanValue(line.replace(/｜/g, '|'));
      if (!line) return;
      let title = '';
      let url = line;
      if (line.indexOf('|') !== -1) {
        const idx = line.indexOf('|');
        const left = line.slice(0, idx).trim();
        const right = line.slice(idx + 1).trim();
        if (isUrl(right)) { url = right; title = left; }
        else if (isUrl(left)) { url = left; title = right; }
      }
      if (isUrl(url)) {
        const mpd = biliMpdUrl(url);
        /* B 站视频转本站 MPD：dash.js 同时加载 1080P 画面与音轨，同步播放 */
        if (mpd) url = mpd;
        urls.push(url); titles.push(title);
      }
    });
    if (!urls.length) return m;
    const urlsAttr = urls.map(function (u) { return esc(u); }).join('&#10;');
    if (urls.length === 1) {
      return '<div class="play-player-wrapper"><div class="fc-video" data-url="' + esc(urls[0]) + '" data-urls="' + urlsAttr + '"></div></div>';
    }
    let out = '<div class="play-container"><div class="play-player-wrapper">'
      + '<div class="fc-video" data-url="' + esc(urls[0]) + '" data-urls="' + urlsAttr + '"></div></div>'
      + '<div class="video-tabs">';
    urls.forEach(function (u, i) {
      const label = titles[i] || String(i + 1);
      out += '<span class="video-tab' + (i === 0 ? ' active' : '') + '" data-url="' + esc(u) + '" title="' + esc(label) + '">' + esc(label) + '</span>';
    });
    return out + '</div></div>';
  });

  s = s.replace(/\[Video([^\]]*)\]/gi, function (m, attrs) {
    const a = parseAtts(attrs);
    let url = a.url ? cleanValue(a.url) : '';
    if (!url) return m;
    const mpd = biliMpdUrl(url);
    if (mpd) url = mpd;
    const pic = a.pic ? cleanValue(a.pic) : '';
    return '<div class="play-player-wrapper"><div class="fc-video" data-url="' + esc(url) + '"'
      + (pic ? ' data-pic="' + esc(pic) + '"' : '') + '></div></div>';
  });

  s = s.replace(/\[\/?Meting\]/gi, '');
  return s;
}

function extractDivBlock(content, marker) {
  const pos = content.indexOf(marker);
  if (pos < 0) return '';
  let depth = 0;
  let offset = pos;
  while (offset < content.length) {
    const open = content.indexOf('<div', offset);
    const close = content.indexOf('</div>', offset);
    if (close === -1) break;
    if (open !== -1 && open < close) {
      depth++;
      offset = open + 4;
    } else {
      depth--;
      offset = close + 6;
      if (depth === 0) return content.slice(pos, offset);
    }
  }
  return '';
}

function extractPlayers(content) {
  const markers = ['<div class="aplayer', '<div class="play-container', '<div class="play-player-wrapper', '<div class="fc-video'];
  let html = '';
  let clean = String(content);
  for (;;) {
    let found = '';
    for (let i = 0; i < markers.length; i++) {
      const block = extractDivBlock(clean, markers[i]);
      if (block) { found = block; break; }
    }
    if (!found) break;
    html += found + '\n';
    clean = clean.split(found).join('');
  }
  return [html, clean];
}

function linkBlank(html) {
  if (String(html).indexOf('<a') === -1) return html;
  return String(html).replace(/<a\s([^>]*)>/gi, function (m, attrs) {
    /* 站内锚点（如脚注跳转）保持当前页面 */
    if (/target=/i.test(attrs) || /\bhref\s*=\s*["']#/i.test(attrs)) return m;
    return '<a ' + attrs + ' target="_blank" rel="noopener noreferrer nofollow">';
  });
}

function momentText(html, keepBlocks) {
  let s = String(html);
  s = s.replace(/<table\b[\s\S]*?<\/table\s*>/gi, '');
  s = s.replace(/<(script|style|iframe|object|embed|video|audio)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '');
  s = s.replace(/<(script|style|iframe|object|embed|video|audio|input|button|form)\b[^>]*\/?>/gi, '');
  const blocks = keepBlocks
    ? 'p|div|h[1-6]|li|blockquote|section|article'
    : 'p|div|h[1-6]|li|blockquote|pre|section|article';
  s = s.replace(new RegExp('</(?:' + blocks + ')>', 'gi'), '<br>');
  const allowed = ['b', 'strong', 'i', 'em', 'u', 's', 'del', 'strike', 'code', 'mark', 'span', 'a', 'sub', 'sup', 'small', 'br', 'pre'];
  s = s.replace(/<\/?([a-zA-Z][a-zA-Z0-9]*)\b[^>]*>/g, function (m, tag) {
    return allowed.indexOf(tag.toLowerCase()) !== -1 ? m : '';
  });
  s = linkBlank(s.trim());
  s = s.replace(/^(?:\s*<br>\s*)+/, '').replace(/(?:\s*<br>\s*)+$/, '');
  return s;
}

function images(content, limit) {
  const out = [];
  const re = /<img[^>]*\ssrc="([^"]*)"[^>]*>/gi;
  let m;
  while ((m = re.exec(String(content))) !== null) {
    out.push(m[1]);
    if (limit && out.length >= limit) break;
  }
  return out;
}

module.exports = {
  parseAtts,
  cleanValue,
  aplayerHtml,
  isUrl,
  mediaParse,
  mediaParseSegment,
  extractDivBlock,
  extractPlayers,
  linkBlank,
  momentText,
  images
};

},
"src/meting.js": function (module, exports, require) {
'use strict';

/* Meting：把音乐平台链接 / 短标识转换为本站 Meting API 地址与 [Music] 短代码。
   本站 API 见 src/metingApi.js，不依赖第三方 Meting 服务。 */

const API_PATH = '/meting/api';

const SERVERS = {
  netease: '网易云音乐',
  tencent: 'QQ 音乐',
  kuwo: '酷我音乐',
  baidu: '百度音乐',
  xiami: '虾米音乐'
};

const TYPES = {
  song: '单曲',
  playlist: '歌单',
  album: '专辑',
  artist: '歌手'
};

const HOSTS = {
  'music.163.com': 'netease',
  'y.music.163.com': 'netease',
  'y.qq.com': 'tencent',
  'www.kuwo.cn': 'kuwo',
  'm.kuwo.cn': 'kuwo',
  'music.taihe.com': 'baidu',
  'www.xiami.com': 'xiami',
  'm.xiami.com': 'xiami'
};

function apiBase() {
  return API_PATH;
}

function buildApi(server, type, id) {
  return API_PATH + '?server=' + encodeURIComponent(server)
    + '&type=' + encodeURIComponent(type || 'song')
    + '&id=' + encodeURIComponent(String(id));
}

function shortcode(api) {
  return '[Music]' + api + '[/Music]';
}

function firstUrl(text) {
  const m = String(text || '').match(/https?:\/\/[^\s<>"'）】]+/i);
  return m ? m[0] : '';
}

function searchParams(u) {
  const params = new URLSearchParams(u.search);
  const hash = String(u.hash || '').replace(/^#/, '');
  const qi = hash.indexOf('?');
  if (qi !== -1) {
    new URLSearchParams(hash.slice(qi + 1)).forEach(function (v, k) {
      if (!params.has(k)) params.set(k, v);
    });
  }
  return params;
}

/* 同时读取 pathname 与 hash 路由：网易云分享链接常用 #/playlist?id=... 形式 */
function pathParts(u) {
  const hash = String(u.hash || '').replace(/^#/, '');
  const qi = hash.indexOf('?');
  const hashPath = qi === -1 ? hash : hash.slice(0, qi);
  return (String(u.pathname || '') + '/' + hashPath).split('/').filter(Boolean).map(function (p) {
    try { return decodeURIComponent(p); } catch (e) { return p; }
  });
}

function tailId(parts, ignore) {
  const list = parts.filter(function (p) { return !(ignore && ignore[p.toLowerCase()]); });
  return list.length ? list[list.length - 1].replace(/\.html?$/i, '') : '';
}

function pickType(params, explicit) {
  if (explicit && TYPES[explicit]) return explicit;
  if (params.get('playlistid') || params.has('playlist_id')) return 'playlist';
  if (params.get('albumid') || params.has('album_id')) return 'album';
  if (params.get('artistid') || params.has('artist_id')) return 'artist';
  return 'song';
}

/* 平台分享链接 → { server, type, id, label } */
function parsePlatformUrl(value) {
  const raw = firstUrl(value);
  if (!raw) return null;
  let u;
  try { u = new URL(raw); } catch (e) { return null; }
  const host = String(u.hostname || '').toLowerCase().replace(/^www\./, '');
  let server = HOSTS[host] || HOSTS['www.' + host];
  if (!server && /music\.163\.com$/i.test(host)) server = 'netease';
  if (!server && /\.qq\.com$/i.test(host)) server = 'tencent';
  if (!server && /\bkuwo\.cn$/i.test(host)) server = 'kuwo';
  if (!server && /music\.taihe\.com$/i.test(host)) server = 'baidu';
  if (!server && /\.xiami\.com$/i.test(host)) server = 'xiami';
  if (!server) return null;

  const params = searchParams(u);
  const parts = pathParts(u);
  let id = '';
  let type = '';

  if (server === 'netease') {
    id = params.get('id') || '';
    const word = parts.find(function (p) { return TYPES[p.toLowerCase()]; }) || '';
    type = word.toLowerCase();
    if (!id) id = tailId(parts, TYPES);
    if (!type) type = 'song';
  } else if (server === 'tencent') {
    id = params.get('songid') || params.get('playlistid') || params.get('albumid') || params.get('id') || '';
    if (!id) id = tailId(parts, { song: 1, songdetail: 1, playlist: 1, album: 1, artist: 1 });
    const word = parts.find(function (p) { return /^(song|songDetail|playlist|album|artist)$/i.test(p); });
    if (/playlist/i.test(word || '')) type = 'playlist';
    else if (/album/i.test(word || '')) type = 'album';
    else if (/artist/i.test(word || '')) type = 'artist';
    else type = 'song';
  } else if (server === 'kuwo') {
    id = params.get('id') || params.get('pid') || '';
    if (!id) id = tailId(parts, { song: 1, album: 1, singer: 1, artist: 1, playlist: 1, playlist_detail: 1 });
    if (parts.some(function (p) { return /album/i.test(p); })) type = 'album';
    else if (parts.some(function (p) { return /singer|artist/i.test(p); })) type = 'artist';
    else if (parts.some(function (p) { return /playlist/i.test(p); })) type = 'playlist';
    else type = 'song';
  } else {
    id = params.get('id') || '';
    if (!id && parts.length > 1) id = parts[parts.length - 1];
    if (parts.some(function (p) { return /album/i.test(p); })) type = 'album';
    else if (parts.some(function (p) { return /collect|playlist/i.test(p); })) type = 'playlist';
    else if (parts.some(function (p) { return /artist|singer/i.test(p); })) type = 'artist';
    else type = 'song';
  }

  id = String(id || '').trim().replace(/[^A-Za-z0-9_-]/g, '').slice(0, 200);
  if (!id) return null;
  type = TYPES[type] ? type : pickType(params, type);
  return { server: server, type: type, id: id, label: SERVERS[server] };
}

/* 紧凑写法：netease/song/123、netease:123、netease 123 */
function parseCompact(value) {
  const s = String(value || '').trim();
  let m = s.match(/^(netease|tencent|kuwo|baidu|xiami)[\/:]+(song|playlist|album|artist)[\/:]+([A-Za-z0-9_-]{1,200})$/i);
  if (!m) {
    m = s.match(/^(netease|tencent|kuwo|baidu|xiami)[\/: ]+([A-Za-z0-9_-]{1,200})$/i);
    if (m) return { server: m[1].toLowerCase(), type: 'song', id: m[2], label: SERVERS[m[1].toLowerCase()] };
    return null;
  }
  const server = m[1].toLowerCase();
  return { server: server, type: m[2].toLowerCase(), id: m[3], label: SERVERS[server] };
}

/* 本站 API 地址：/meting/api?server=...&type=...&id=... （也接受绝对地址） */
function parseApiUrl(value) {
  let s = String(value || '').trim();
  if (!s || /[<>"]/.test(s)) return null;
  try {
    if (/^https?:\/\//i.test(s)) {
      const u = new URL(s);
      s = u.pathname + u.search;
    }
    if (s.indexOf(API_PATH) !== 0) return null;
    const qi = s.indexOf('?');
    const params = new URLSearchParams(qi === -1 ? '' : s.slice(qi + 1));
    const server = String(params.get('server') || '').toLowerCase();
    const id = params.get('id') || '';
    if (!SERVERS[server] || !id) return null;
    const type = TYPES[params.get('type')] ? params.get('type') : 'song';
    const api = buildApi(server, type, id);
    return { server: server, type: type, id: id, label: SERVERS[server], api: api, shortcode: shortcode(api) };
  } catch (e) {
    return null;
  }
}

/* 统一入口：平台链接 / 紧凑标识 / 本站 Meting API */
function resolve(value) {
  const s = String(value == null ? '' : value).replace(/&amp;/g, '&').trim();
  if (!s) return null;
  const api = parseApiUrl(s);
  if (api) return api;
  const parsed = parsePlatformUrl(s) || parseCompact(s);
  if (!parsed) return null;
  const built = buildApi(parsed.server, parsed.type, parsed.id);
  return Object.assign({}, parsed, {
    api: built,
    typeName: TYPES[parsed.type],
    shortcode: shortcode(built)
  });
}

module.exports = {
  API_PATH,
  SERVERS,
  TYPES,
  apiBase,
  buildApi,
  firstUrl,
  parsePlatformUrl,
  parseCompact,
  parseApiUrl,
  resolve,
  shortcode
};

},
"src/renderCache.js": function (module, exports, require) {
'use strict';

/* 正文渲染缓存：列表页每篇文章的 markdown/media 解析较重，
   同一份正文在列表、搜索、详情间重复出现，按内容指纹缓存。 */

const crypto = require('node:crypto');

const MAX_ENTRIES = 200;
const cache = new Map();

function fingerprint(post) {
  const text = String((post && post.text) || '');
  const key = String((post && (post.updated || post.created)) || '') + ':' + text;
  return crypto.createHash('sha1').update(key).digest('hex');
}

function get(post, build) {
  if (!post) return build();
  const key = fingerprint(post);
  if (cache.has(key)) return cache.get(key);
  const value = build();
  cache.set(key, value);
  if (cache.size > MAX_ENTRIES) {
    const oldest = cache.keys().next();
    if (!oldest.done) cache.delete(oldest.value);
  }
  return value;
}

function clear() {
  cache.clear();
}

module.exports = {
  get,
  clear,
  size: function () { return cache.size; }
};

},
"src/linkPreview.js": function (module, exports, require) {
'use strict';

/* 动态链接预览：从正文提取链接生成长条卡片占位，前端再异步拉取 og 信息填充。
   出站请求统一走 urlSafety 的 SSRF 防护；结果与内存缓存结合，避免重复抓取。 */

const { fetchGuarded } = require('./urlSafety');
const { esc } = require('./utils');

/* 会被播放器/媒体短代码消费的链接，不再额外渲染成链接卡片 */
const MEDIA_SHORTCodes = /\[(?:play|video|music|meting|Video|Music|meting)[^\]]*\]|\[\/?(?:play|video|music|meting)\]/i;
const IMAGE_EXT = /\.(?:png|jpe?g|gif|webp|bmp|svg|avif)(?:[?#]|$)/i;

/* 下载文件扩展名：命中即先按文件渲染，响应头再做二次确认 */
const FILE_EXT = /\.(?:zip|rar|7z|tar|tgz|gz|bz2|xz|iso|dmg|exe|msi|apk|pdf|doc|docx|xls|xlsx|ppt|pptx|odt|ods|odp|txt|md|csv|json|xml|yaml|yml|log|torrent|mp3|wav|flac|aac|ogg|m4a|mp4|mkv|avi|mov|wmv|flv|webm|ts)(?:[?#]|$)/i;
const DOC_EXT = /\.(?:pdf|doc|docx|xls|xlsx|ppt|pptx|odt|ods|odp|txt|md|csv|json|xml|yaml|yml|log)$/i;
const ARCHIVE_EXT = /\.(?:zip|rar|7z|tar|tgz|gz|bz2|xz|iso|dmg|exe|msi|apk|torrent)$/i;
const AUDIO_EXT = /\.(?:mp3|wav|flac|aac|ogg|m4a)$/i;
const VIDEO_EXT = /\.(?:mp4|mkv|avi|mov|wmv|flv|webm|ts)$/i;

const CACHE_MAX = 300;
const CACHE_TTL = 6 * 60 * 60 * 1000;
/* 抓取失败只短暂缓存，避免一次网络抖动导致卡片持续显示"预览加载失败"数小时 */
const CACHE_TTL_FAIL = 30 * 1000;
const cache = new Map();

function normalize(raw) {
  let s = String(raw == null ? '' : raw).trim();
  /* HTML 属性里的 href 会被实体编码（如 & -> &amp;），统一解码后再规范化，
     保证从正文 <a href> 取出的 URL 能与从 markdown 原文提取的 URL 对上 */
  s = s.replace(/&amp;/gi, '&').replace(/&quot;/gi, '"').replace(/&#0?39;|&#x27;/gi, "'").replace(/&lt;/gi, '<').replace(/&gt;/gi, '>');
  /* 去掉正文里常见的包裹标点 */
  s = s.replace(/^[<（(【「"'`]+/, '').replace(/[>）)】」"'`.,，。；;！!？?]+$/, '');
  return s;
}

function validHttpUrl(raw) {
  try {
    const u = new URL(String(raw));
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
    if (!u.hostname) return '';
    return u.toString();
  } catch (e) {
    return '';
  }
}

/* 供 card.js 匹配正文与卡片使用的同一规范化键 */
function linkKey(raw) {
  return validHttpUrl(normalize(raw));
}

/* 从原始正文提取 markdown 链接 [文字](url)，返回 [{ url, label, file }]，
   按出现顺序去重。只有独占一行的 markdown 链接才生成卡片；同一行里夹带其它文字的
   链接保持原始超链接格式，不转换成卡片。裸 URL、图片 ![alt](url) 与媒体短代码
   （[play]/[Video]/[Music] 等）内的地址也不生成卡片。 */
function extractLinks(text) {
  const src = String(text == null ? '' : text);
  const out = [];
  const seen = new Set();

  /* 先移除媒体短代码整段（含配对与自闭合两种写法） */
  let clean = src.replace(/\[(?:play|video|music|meting)\][\s\S]*?\[\/(?:play|video|music|meting)\]/gi, ' ');
  clean = clean.replace(/\[(?:Video|Music|video|music|meting)[^\]]*\]/gi, ' ');

  function add(urlRaw, labelRaw) {
    const url = validHttpUrl(normalize(urlRaw));
    if (!url || seen.has(url)) return;
    if (IMAGE_EXT.test(url)) return;
    seen.add(url);
    out.push({
      url: url,
      label: normalize(labelRaw || '').slice(0, 120),
      file: FILE_EXT.test(url)
    });
  }

  /* 独占一行判断：整行去掉首尾空白后，必须恰好是一个 markdown 链接（非图片），
     行内夹带其它文字（如「看看 [x](url) 这个网站」）则保持原始格式，不生成卡片。 */
  const lineRe = /^(!?)\[([^\]\n]{0,200})\]\(\s*([^)\s]+)(?:\s+["'][^"']*["'])?\s*\)$/;
  String(clean).split(/\r?\n/).forEach(function (line) {
    const m = line.trim().match(lineRe);
    if (m && !m[1]) add(m[3], m[2]);
  });
  return out;
}

function fileKind(url, filename) {
  const name = String(filename || filenameFromUrl(url || ''));
  if (ARCHIVE_EXT.test(name)) return 'archive';
  if (VIDEO_EXT.test(name)) return 'video';
  if (AUDIO_EXT.test(name)) return 'audio';
  if (DOC_EXT.test(name)) return 'doc';
  if (FILE_EXT.test(name)) return 'file';
  return '';
}

function filenameFromUrl(url) {
  try {
    const u = new URL(url);
    const seg = decodeURIComponent(u.pathname.split('/').filter(Boolean).pop() || '');
    return seg.slice(0, 160) || u.hostname;
  } catch (e) {
    return String(url).slice(0, 160);
  }
}

function decodeEntities(s) {
  return String(s == null ? '' : s)
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;|&#x27;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&nbsp;/gi, ' ')
    .trim();
}

function metaContent(html, keys) {
  for (let i = 0; i < keys.length; i += 1) {
    const key = keys[i];
    const re = new RegExp('<meta[^>]+(?:property|name)=["\']' + key + '["\'][^>]*>', 'gi');
    let m;
    while ((m = re.exec(html)) !== null) {
      const tag = m[0];
      const c = tag.match(/content=["']([^"']*)["']/i);
      if (c && decodeEntities(c[1])) return decodeEntities(c[1]);
    }
  }
  return '';
}

function titleOf(html) {
  const og = metaContent(html, ['og:title', 'twitter:title']);
  if (og) return og;
  const m = html.match(/<title[^>]*>([\s\S]{1,300}?)<\/title>/i);
  return decodeEntities(m ? m[1] : '');
}

function descriptionOf(html) {
  const og = metaContent(html, ['og:description', 'description', 'twitter:description']);
  return og.replace(/\s+/g, ' ').slice(0, 160);
}

function iconOf(html, base) {
  const re = /<link[^>]+rel=["'][^"']*(?:apple-touch-icon|shortcut icon|icon)[^"']*["'][^>]*>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const h = m[0].match(/href=["']([^"']+)["']/i);
    if (!h) continue;
    let v = decodeEntities(h[1]);
    if (!v || /^data:/i.test(v)) continue;
    try { v = new URL(v, base).toString(); } catch (e) { continue; }
    if (/^https?:\/\//i.test(v)) return v;
  }
  try { return new URL('/favicon.ico', base).toString(); } catch (e) { return ''; }
}

function iconMime(contentType, url) {
  const ct = String(contentType || '').toLowerCase().split(';')[0].trim();
  if (/^image\//.test(ct)) return ct;
  const ext = (String(url).match(/\.(png|ico|jpe?g|gif|webp|svg)(?:[?#]|$)/i) || [])[1];
  if (!ext) return '';
  const e = ext.toLowerCase();
  if (e === 'svg') return 'image/svg+xml';
  if (e === 'ico') return 'image/x-icon';
  if (e === 'jpg' || e === 'jpeg') return 'image/jpeg';
  return 'image/' + e;
}

/* 服务端在 SSRF 防护下拉取 favicon 并转 data URI。浏览器直连目标图标常被跨域/
   防盗链/混合内容拦截，代理后可稳定显示；失败返回空串，前端隐藏图标位。 */
async function fetchIconDataUri(iconUrl) {
  if (!iconUrl || !/^https?:\/\//i.test(iconUrl)) return '';
  const controller = new AbortController();
  const timer = setTimeout(function () { controller.abort(); }, 6000);
  try {
    const resp = await fetchGuarded(iconUrl, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; FriendCircleLinkPreview/1.0)' },
      signal: controller.signal
    }, 4, '站点图标');
    if (!resp.ok) return '';
    const buf = Buffer.from(await resp.arrayBuffer());
    if (!buf.length || buf.length > 256 * 1024) return '';
    const mime = iconMime(resp.headers.get('content-type'), iconUrl);
    if (!mime) return '';
    return 'data:' + mime + ';base64,' + buf.toString('base64');
  } catch (e) {
    return '';
  } finally {
    clearTimeout(timer);
  }
}

/* 判定是否为下载文件：扩展名 + 响应头（Content-Disposition / Content-Type） */
function isDownloadResponse(resp, url) {
  const byExt = FILE_EXT.test(url);
  const cd = String(resp.headers.get('content-disposition') || '');
  if (/^\s*attachment\b/i.test(cd)) return true;
  const ct = String(resp.headers.get('content-type') || '').toLowerCase();
  if (/^(?:application\/octet-stream|application\/zip|application\/x-|application\/pdf|application\/msword|application\/vnd\.|video\/|audio\/)/.test(ct)) return true;
  if (ct && !/^(?:text\/html|application\/xhtml\+xml|text\/)/.test(ct) && byExt) return true;
  return byExt && !/^(?:text\/html|application\/xhtml\+xml)/.test(ct);
}

function cacheGet(url) {
  const hit = cache.get(url);
  if (!hit) return null;
  const ttl = hit.value && hit.value.failed ? CACHE_TTL_FAIL : CACHE_TTL;
  if (Date.now() - hit.at > ttl) { cache.delete(url); return null; }
  return hit.value;
}

function cacheSet(url, value) {
  cache.set(url, { at: Date.now(), value: value });
  if (cache.size > CACHE_MAX) {
    const first = cache.keys().next();
    if (!first.done) cache.delete(first.value);
  }
}

/* 把底层异常映射为用户可读的失败原因，便于排查是超时 / 解析失败 / 被拦截 */
function failureReason(e) {
  const msg = String(e && e.message ? e.message : e || '');
  if (/abort|timeout|超时|aborted/i.test(msg)) return '预览超时，请稍后重试';
  if (/解析|ENOTFOUND|EAI_AGAIN|lookup/i.test(msg)) return '域名解析失败';
  if (/内网|保留地址|主机|不允许|SSRF/i.test(msg)) return '该地址不允许访问';
  if (/证书|certificate|TLS|SSL/i.test(msg)) return '站点证书异常';
  return '预览加载失败';
}

/* 抓取单个 URL 的预览信息；失败时返回降级结果，不抛异常给调用方 */
async function fetchLinkMeta(rawUrl) {
  const url = validHttpUrl(normalize(rawUrl));
  if (!url) return { ok: false, error: '链接格式不正确' };
  const cached = cacheGet(url);
  if (cached) return cached;

  const base = { ok: true, url: url, kind: 'web', title: '', description: '', icon: '', name: '' };
  const fallbackName = filenameFromUrl(url);
  try {
    const controller = new AbortController();
    const timer = setTimeout(function () { controller.abort(); }, 8000);
    let resp;
    try {
      resp = await fetchGuarded(url, { method: 'GET', headers: { 'Accept': 'text/html,application/xhtml+xml,*/*' }, signal: controller.signal }, 4);
    } finally {
      clearTimeout(timer);
    }
    const finalUrl = resp.url || url;
    if (isDownloadResponse(resp, url)) {
      const name = String(resp.headers.get('content-disposition') || '').match(/filename\*?=(?:UTF-8''|"?)([^";]+)/i);
      let decodedName = '';
      if (name) { try { decodedName = decodeURIComponent(name[1]); } catch (e) { decodedName = name[1]; } }
      const value = Object.assign({}, base, {
        kind: 'file',
        name: decodedName || fallbackName,
        fileKind: fileKind(url, fallbackName) || 'file'
      });
      cacheSet(url, value);
      return value;
    }
    const html = (await resp.text()).slice(0, 600000);
    let icon = '';
    try { icon = await fetchIconDataUri(iconOf(html, finalUrl)); } catch (e) { icon = ''; }
    const value = Object.assign({}, base, {
      title: titleOf(html) || filenameFromUrl(finalUrl),
      description: descriptionOf(html),
      icon: icon
    });
    cacheSet(url, value);
    return value;
  } catch (e) {
    const value = Object.assign({}, base, {
      title: fallbackName,
      description: failureReason(e),
      error: e && e.message ? e.message : '抓取失败',
      failed: true
    });
    cacheSet(url, value);
    return value;
  }
}

/* 生成单个长条卡片占位 HTML；网页卡片由前端异步填充，文件卡片直接渲染 */
function linkCardHtml(item) {
  const url = item.url;
  if (item.file) {
    const name = filenameFromUrl(url);
    const kind = fileKind(url, name) || 'file';
    return '<a class="fc-link-card fc-link-file" href="' + esc(url) + '" target="_blank" rel="noopener noreferrer nofollow" data-file-kind="' + kind + '" title="' + esc(name) + '">'
      + '<span class="fc-link-card-icon fc-link-file-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><polyline points="14 2 14 8 20 8" /></svg></span>'
      + '<span class="fc-link-card-main"><span class="fc-link-card-title">' + esc(name) + '</span><span class="fc-link-card-desc">文件下载</span></span>'
      + '<span class="fc-link-card-action"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" /></svg></span>'
      + '</a>';
  }
  const label = item.label || filenameFromUrl(url);
  return '<a class="fc-link-card fc-link-web" href="' + esc(url) + '" target="_blank" rel="noopener noreferrer nofollow" data-preview="' + esc(url) + '" title="' + esc(label) + '">'
    + '<span class="fc-link-card-icon fc-link-web-icon"><img alt="" loading="lazy" hidden></span>'
    + '<span class="fc-link-card-main"><span class="fc-link-card-title">' + esc(label) + '</span><span class="fc-link-card-desc"></span></span>'
    + '<span class="fc-link-card-action"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" /><polyline points="15 3 21 3 21 9" /><line x1="10" y1="14" x2="21" y2="3" /></svg></span>'
    + '</a>';
}

/* 生成长条卡片占位 HTML；网页卡片由前端异步填充，文件卡片直接渲染 */
function linkCardsHtml(links) {
  if (!Array.isArray(links) || !links.length) return '';
  return '<div class="fc-link-cards">' + links.map(linkCardHtml).join('') + '</div>';
}

function clearCache() {
  cache.clear();
}

module.exports = {
  extractLinks,
  linkCardHtml,
  linkCardsHtml,
  fetchLinkMeta,
  fileKind,
  filenameFromUrl,
  isDownloadResponse,
  iconMime,
  linkKey,
  clearCache
};

},
"src/postAccess.js": function (module, exports, require) {
'use strict';

/* 动态访问控制：隐藏（仅登录可见）与加密访问（密码 + 7 天解锁 Cookie）。
   零依赖、随 build.js 打包，供路由与视图共用。 */

const crypto = require('node:crypto');
const { state } = require('./state');
const { safeEqual } = require('./utils');

const UNLOCK_PREFIX = 'fc_unlock_';
const UNLOCK_DAYS = 7;
const UNLOCK_TTL = UNLOCK_DAYS * 24 * 60 * 60;

function secret() {
  return String(state.secret || '');
}

/* 密码既不明文存储也不进 Cookie：库里存 scrypt 哈希，Cookie 存带签名的 cid+过期时间 */
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(password || ''), salt, 64).toString('hex');
  return { salt: salt, hash: hash };
}

function verifyPassword(post, password) {
  if (!post || !post.encSalt || !post.encHash) return false;
  const hash = crypto.scryptSync(String(password || ''), String(post.encSalt), 64).toString('hex');
  return safeEqual(hash, String(post.encHash));
}

function isHidden(post) {
  return !!(post && post.hidden);
}

function isEncrypted(post) {
  return !!(post && post.encSalt && post.encHash);
}

/* 登录用户（任意账号）可绕过隐藏；加密仍需密码，只有可管理该动态者（作者/超管）直通 */
function canBypassHidden(user) {
  return !!user;
}

function canBypassLock(user, post) {
  if (!user || !post) return false;
  return !!(user.role === 'admin' || Number(post.uid) === Number(user.uid));
}

function sign(cid, expires) {
  return crypto.createHmac('sha256', secret())
    .update(String(cid) + '|' + String(expires))
    .digest('hex');
}

function unlockToken(cid) {
  const expires = Math.floor(Date.now() / 1000) + UNLOCK_TTL;
  return String(expires) + '.' + sign(cid, expires);
}

function unlockCookie(cid) {
  const name = UNLOCK_PREFIX + Number(cid);
  return name + '=' + encodeURIComponent(unlockToken(cid))
    + '; Path=/; Max-Age=' + UNLOCK_TTL + '; HttpOnly; SameSite=Lax';
}

function isUnlocked(cookies, cid) {
  const raw = cookies && cookies[UNLOCK_PREFIX + Number(cid)];
  if (!raw) return false;
  const parts = String(raw).split('.');
  if (parts.length !== 2) return false;
  const expires = Number(parts[0]);
  if (!expires || Date.now() / 1000 > expires) return false;
  return safeEqual(parts[1], sign(cid, expires));
}

/* 某个访客能否读取动态正文（隐藏对登录放行；加密需解锁或作者/超管） */
function canReadBody(user, cookies, post) {
  if (!post) return false;
  if (isHidden(post) && !canBypassHidden(user)) return false;
  if (isEncrypted(post) && !canBypassLock(user, post) && !isUnlocked(cookies, post.cid)) return false;
  return true;
}

/* 列表层：过滤掉对当前访客不可见的动态 */
function visiblePosts(posts, user) {
  return (posts || []).filter(function (p) { return canBypassHidden(user) || !isHidden(p); });
}

/* 解锁后的回跳地址：仅允许站内相对路径，防止开放跳转 */
function safeBack(value, fallback) {
  const v = String(value || '');
  if (v.charAt(0) !== '/' || v.charAt(1) === '/' || v.charAt(1) === '\\') return fallback;
  if (/[\r\n\\\u0000-\u001f]/.test(v) || v.indexOf('://') !== -1) return fallback;
  return v;
}

module.exports = {
  UNLOCK_PREFIX,
  UNLOCK_DAYS,
  UNLOCK_TTL,
  hashPassword,
  verifyPassword,
  isHidden,
  isEncrypted,
  canBypassHidden,
  canBypassLock,
  canReadBody,
  unlockToken,
  unlockCookie,
  isUnlocked,
  visiblePosts,
  safeBack
};

},
"src/libCdn.js": function (module, exports, require) {
'use strict';

/* 前端静态库来源：统一 CDN（jsDelivr / cdnjs）、本地文件或自定义 CDN */
const { opt } = require('./site');

const CDN_DEFAULTS = {
  jsdelivr: 'https://cdn.jsdelivr.net/npm',
  cdnjs: 'https://cdnjs.cloudflare.com/ajax/libs'
};
const FLAVORS = ['jsdelivr', 'cdnjs'];
const SOURCES = ['jsdelivr', 'cdnjs', 'local', 'custom'];
const LOCAL_BASE = '/assets/lib';

/* 每种 CDN 只需一个根地址；路径按各自的包目录格式书写 */
const LIBS = {
  aplayerCss: {
    jsdelivr: '/aplayer@1.10.1/dist/APlayer.min.css',
    cdnjs: '/aplayer/1.10.1/APlayer.min.css',
    local: '/aplayer.min.css'
  },
  aplayerJs: {
    jsdelivr: '/aplayer@1.10.1/dist/APlayer.min.js',
    cdnjs: '/aplayer/1.10.1/APlayer.min.js',
    local: '/aplayer.min.js'
  },
  artplayer: {
    jsdelivr: '/artplayer@5.2.3/dist/artplayer.js',
    cdnjs: '/artplayer/5.2.3/artplayer.js',
    local: '/artplayer.min.js'
  },
  md5: {
    jsdelivr: '/blueimp-md5@2.19.0/js/md5.min.js',
    cdnjs: '/blueimp-md5/2.19.0/js/md5.min.js',
    local: '/md5.min.js'
  },
  prismCss: {
    jsdelivr: '/prismjs@1.29.0/plugins/line-numbers/prism-line-numbers.min.css',
    cdnjs: '/prism/1.29.0/plugins/line-numbers/prism-line-numbers.min.css',
    local: '/prism/plugins/line-numbers/prism-line-numbers.min.css'
  },
  prismCore: {
    jsdelivr: '/prismjs@1.29.0/components/prism-core.min.js',
    cdnjs: '/prism/1.29.0/components/prism-core.min.js',
    local: '/prism/components/prism-core.min.js'
  },
  prismAutoloader: {
    jsdelivr: '/prismjs@1.29.0/plugins/autoloader/prism-autoloader.min.js',
    cdnjs: '/prism/1.29.0/plugins/autoloader/prism-autoloader.min.js',
    local: '/prism/plugins/autoloader/prism-autoloader.min.js'
  },
  prismLanguages: {
    jsdelivr: '/prismjs@1.29.0/components/',
    cdnjs: '/prism/1.29.0/components/',
    local: '/prism/components/'
  },
  prismLineNumbers: {
    jsdelivr: '/prismjs@1.29.0/plugins/line-numbers/prism-line-numbers.min.js',
    cdnjs: '/prism/1.29.0/plugins/line-numbers/prism-line-numbers.min.js',
    local: '/prism/plugins/line-numbers/prism-line-numbers.min.js'
  },
  prismToolbar: {
    jsdelivr: '/prismjs@1.29.0/plugins/toolbar/prism-toolbar.min.js',
    cdnjs: '/prism/1.29.0/plugins/toolbar/prism-toolbar.min.js',
    local: '/prism/plugins/toolbar/prism-toolbar.min.js'
  },
  prismCopy: {
    jsdelivr: '/prismjs@1.29.0/plugins/copy-to-clipboard/prism-copy-to-clipboard.min.js',
    cdnjs: '/prism/1.29.0/plugins/copy-to-clipboard/prism-copy-to-clipboard.min.js',
    local: '/prism/plugins/copy-to-clipboard/prism-copy-to-clipboard.min.js'
  },
  hls: {
    jsdelivr: '/hls.js@1.6.15/dist/hls.min.js',
    cdnjs: '/hls.js/1.6.15/hls.min.js',
    local: '/hls.min.js'
  },
  dash: {
    jsdelivr: '/dashjs@4.7.4/dist/dash.all.min.js',
    cdnjs: '/dashjs/4.7.4/dash.all.min.js',
    local: '/dash.all.min.js'
  }
};

/* 只接受 http(s) 绝对地址或同源相对路径，避免把恶意内容拼进页面脚本 */
function normalizeBase(value, fallback) {
  let s = String(value == null ? '' : value).trim();
  if (!s) return fallback;
  if (!/^(https?:\/\/[^\s"'<>\\]+|\/[^\s"'<>\\]*)$/i.test(s)) return fallback;
  return s.replace(/\/+$/, '');
}

function normalizeSource(value) {
  const v = String(value == null ? '' : value).trim();
  /* 兼容旧配置：原 cdn（npmmirror + BootCDN）迁移到统一的 jsDelivr */
  if (v === 'cdn') return 'jsdelivr';
  return SOURCES.indexOf(v) !== -1 ? v : 'jsdelivr';
}

function normalizeFlavor(value) {
  const v = String(value == null ? '' : value).trim();
  return FLAVORS.indexOf(v) !== -1 ? v : 'jsdelivr';
}

function libUrl(key) {
  const item = LIBS[key];
  if (!item) return '';
  const source = normalizeSource(opt('libSource', 'jsdelivr'));
  if (source === 'local') return LOCAL_BASE + item.local;
  const flavor = source === 'cdnjs' ? 'cdnjs' : (source === 'custom' ? normalizeFlavor(opt('libCdnFlavor', 'jsdelivr')) : 'jsdelivr');
  const root = source === 'custom'
    ? normalizeBase(opt('libCdnBase', ''), CDN_DEFAULTS[flavor])
    : CDN_DEFAULTS[flavor];
  return root + item[flavor];
}

/* 供 app.js 按需加载 hls.js / dash.js 使用 */
function libUrls() {
  return { hls: libUrl('hls'), dash: libUrl('dash') };
}

module.exports = {
  CDN_DEFAULTS,
  FLAVORS,
  LOCAL_BASE,
  SOURCES,
  LIBS,
  normalizeBase,
  normalizeSource,
  normalizeFlavor,
  libUrl,
  libUrls
};

},
"src/mail.js": function (module, exports, require) {
'use strict';

const crypto = require('node:crypto');
const net = require('node:net');
const tls = require('node:tls');
const os = require('node:os');
const { findUser } = require('./auth');
const { opt } = require('./site');
const { state } = require('./state');
const { esc, safeEqual } = require('./utils');

const mailCodes = new Map();

function mailConfigured() {
  return opt('mailEnabled', '0') === '1' && !!String(opt('smtpHost', '') || '').trim()
    && !!(String(opt('smtpFrom', '') || '').trim() || String(opt('smtpUser', '') || '').trim());
}

function smtpFromAddress() {
  return String(opt('smtpFrom', '') || opt('smtpUser', '') || '').trim();
}

function b64(s) {
  return Buffer.from(String(s == null ? '' : s), 'utf8').toString('base64');
}

/* 邮件头中的中文按 RFC2047 编码，避免被邮件客户端识别为乱码 */
function mailHeaderText(s) {
  const v = String(s == null ? '' : s);
  return /^[\x20-\x7E]*$/.test(v) ? v : '=?UTF-8?B?' + b64(v) + '?=';
}

/* 极简 SMTP 会话：按行解析响应，支持多行响应与 STARTTLS 升级 */
function SmtpConn(sock, host) {
  this.host = host;
  this.buf = '';
  this.acc = [];
  this.waiters = [];
  this.ready = [];
  this.error = null;
  this.attach(sock);
}

SmtpConn.prototype.attach = function (sock) {
  const self = this;
  if (this.sock) {
    this.sock.removeAllListeners('data');
    this.sock.removeAllListeners('error');
    this.sock.removeAllListeners('close');
    this.sock.removeAllListeners('timeout');
  }
  this.sock = sock;
  sock.setEncoding('utf8');
  sock.setTimeout(20000);
  sock.on('data', function (chunk) { self.onData(chunk); });
  sock.on('error', function (e) { self.fail(e); });
  sock.on('close', function () { self.fail(new Error('SMTP 连接已关闭')); });
  sock.on('timeout', function () { self.fail(new Error('SMTP 连接超时')); });
};

SmtpConn.prototype.onData = function (chunk) {
  this.buf += chunk;
  let i;
  while ((i = this.buf.indexOf('\n')) >= 0) {
    const line = this.buf.slice(0, i).replace(/\r$/, '');
    this.buf = this.buf.slice(i + 1);
    this.acc.push(line);
    /* 以 "250 " 或 "250" 结尾表示一行响应结束，"250-" 仍属多行响应 */
    if (/^\d{3}(?:\s|$)/.test(line)) {
      const response = this.acc.join('\n');
      this.acc = [];
      const w = this.waiters.shift();
      if (w) w.resolve(response);
      else this.ready.push(response);
    }
  }
};

SmtpConn.prototype.fail = function (e) {
  if (this.error) return;
  this.error = e;
  while (this.waiters.length) this.waiters.shift().reject(e);
};

SmtpConn.prototype.read = function () {
  if (this.ready.length) return Promise.resolve(this.ready.shift());
  if (this.error) return Promise.reject(this.error);
  const self = this;
  return new Promise(function (resolve, reject) { self.waiters.push({ resolve: resolve, reject: reject }); });
};

SmtpConn.prototype.write = function (data) {
  const self = this;
  return new Promise(function (resolve, reject) {
    if (self.error) { reject(self.error); return; }
    self.sock.write(data, function (err) { if (err) reject(err); else resolve(); });
  });
};

SmtpConn.prototype.cmd = function (line) {
  return this.write(line + '\r\n').then(this.read.bind(this));
};

SmtpConn.prototype.close = function () {
  try { this.sock.destroy(); } catch (e) {}
};

function smtpConnect(host, port, secure) {
  return new Promise(function (resolve, reject) {
    let sock;
    function ok() {
      sock.removeListener('error', reject);
      resolve(sock);
    }
    if (secure === 'ssl') sock = tls.connect({ host: host, port: port, servername: host }, ok);
    else sock = net.connect({ host: host, port: port }, ok);
    sock.once('error', reject);
    sock.setTimeout(20000, function () { sock.destroy(new Error('SMTP 连接超时')); });
  });
}

function buildMailData(to, subject, html) {
  const from = smtpFromAddress();
  const name = String(opt('smtpFromName', '') || opt('title', '') || '').trim();
  const domain = (from.split('@')[1] || 'localhost').replace(/[^A-Za-z0-9.-]/g, '') || 'localhost';
  const lines = [
    'From: ' + (name ? mailHeaderText(name) + ' <' + from + '>' : from),
    'To: <' + to + '>',
    'Subject: ' + mailHeaderText(subject),
    'Date: ' + new Date().toUTCString(),
    'Message-ID: <' + crypto.randomBytes(8).toString('hex') + '@' + domain + '>',
    'MIME-Version: 1.0',
    'Content-Type: text/html; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    b64(html).replace(/(.{76})/g, '$1\r\n')
  ];
  return lines.join('\r\n');
}

async function sendMail(to, subject, html) {
  const host = String(opt('smtpHost', '') || '').trim();
  const port = Number(opt('smtpPort', 465)) || 465;
  const secureOpt = String(opt('smtpSecure', 'ssl'));
  const secure = ['ssl', 'starttls', 'none'].indexOf(secureOpt) !== -1 ? secureOpt : 'ssl';
  const user = String(opt('smtpUser', '') || '').trim();
  const pass = String(opt('smtpPass', '') || '');
  const from = smtpFromAddress();
  if (!host) throw new Error('未配置 SMTP 服务器');
  if (!from) throw new Error('未配置发件人邮箱');
  const sock = await smtpConnect(host, port, secure);
  const conn = new SmtpConn(sock, host);
  try {
    let r = await conn.read();
    if (!/^220/.test(r)) throw new Error('SMTP 连接失败：' + r);
    r = await conn.cmd('EHLO ' + (os.hostname() || 'friendcircle'));
    if (!/^2/.test(r)) throw new Error('SMTP 握手失败：' + r);
    if (secure === 'starttls') {
      r = await conn.cmd('STARTTLS');
      if (!/^220/.test(r)) throw new Error('STARTTLS 失败：' + r);
      const secureSock = await new Promise(function (resolve, reject) {
        const s = tls.connect({ socket: conn.sock, servername: host }, function () { resolve(s); });
        s.once('error', reject);
      });
      conn.attach(secureSock);
      r = await conn.cmd('EHLO ' + (os.hostname() || 'friendcircle'));
      if (!/^2/.test(r)) throw new Error('SMTP 握手失败：' + r);
    }
    if (user) {
      r = await conn.cmd('AUTH LOGIN');
      if (!/^334/.test(r)) throw new Error('SMTP 服务器不支持 AUTH LOGIN');
      r = await conn.cmd(b64(user));
      if (!/^334/.test(r)) throw new Error('SMTP 认证失败：' + r);
      r = await conn.cmd(b64(pass));
      if (!/^235/.test(r)) throw new Error('SMTP 登录失败，请检查账号与密码/授权码：' + r);
    }
    r = await conn.cmd('MAIL FROM:<' + from + '>');
    if (!/^250/.test(r)) throw new Error('发件人被拒绝：' + r);
    r = await conn.cmd('RCPT TO:<' + to + '>');
    if (!/^(250|251)/.test(r)) throw new Error('收件人被拒绝：' + r);
    r = await conn.cmd('DATA');
    if (!/^354/.test(r)) throw new Error('SMTP 拒绝发送邮件：' + r);
    await conn.write(buildMailData(to, subject, html) + '\r\n.\r\n');
    r = await conn.read();
    if (!/^250/.test(r)) throw new Error('邮件发送失败：' + r);
    try { await conn.cmd('QUIT'); } catch (e) {}
  } finally {
    conn.close();
  }
}

/* 异步发送，不阻塞评论/注册请求；失败只记录日志 */
function queueMail(to, subject, html) {
  sendMail(to, subject, html).catch(function (e) {
    console.error('邮件发送失败（' + to + '）：' + (e && e.message ? e.message : e));
  });
}

function issueMailCode(scene, mail) {
  const now = Date.now();
  const key = scene + ':' + String(mail).trim().toLowerCase();
  const prev = mailCodes.get(key);
  if (prev && now - prev.sentAt < 60000) return { error: '验证码发送过于频繁，请 1 分钟后再试' };
  mailCodes.forEach(function (v, k) { if (now > v.expires + 3600000) mailCodes.delete(k); });
  const code = String(crypto.randomInt(100000, 1000000));
  mailCodes.set(key, { code: code, expires: now + 10 * 60000, sentAt: now, tries: 0 });
  return { code: code };
}

function dropMailCode(scene, mail) {
  mailCodes.delete(scene + ':' + String(mail).trim().toLowerCase());
}

function checkMailCode(scene, mail, code) {
  const key = scene + ':' + String(mail).trim().toLowerCase();
  const rec = mailCodes.get(key);
  if (!rec) return '请先获取邮箱验证码';
  if (Date.now() > rec.expires) { mailCodes.delete(key); return '验证码已过期，请重新获取'; }
  rec.tries++;
  if (rec.tries > 6) { mailCodes.delete(key); return '验证码错误次数过多，请重新获取'; }
  if (!safeEqual(String(code || '').trim(), rec.code)) return '邮箱验证码不正确';
  mailCodes.delete(key);
  return '';
}

function mailHtmlWrap(inner) {
  return '<div style="max-width:560px;margin:0 auto;padding:26px 24px;border-radius:16px;background:#f5f7fb;'
    + "font:14px/1.7 -apple-system,BlinkMacSystemFont,Segoe UI,Roboto,PingFang SC,Microsoft YaHei,sans-serif;color:#111827\">"
    + inner + '</div>';
}

function codeMailHtml(code, scene) {
  const action = scene === 'reset' ? '重置密码' : '注册账号';
  return mailHtmlWrap(
    '<h2 style="margin:0 0 12px;font-size:18px">邮箱验证码</h2>'
    + '<p style="margin:0 0 10px">你正在' + action + '，本次验证码为：</p>'
    + '<p style="margin:16px 0;font-size:30px;font-weight:700;letter-spacing:8px;color:#4f6ef7">' + code + '</p>'
    + '<p style="margin:0;color:#6b7280;font-size:13px">验证码 10 分钟内有效，请勿泄露给他人。若非本人操作，请忽略本邮件。</p>'
  );
}

function commentMailHtml(kind, post, comment, origin) {
  const site = opt('title', 'FriendCircle');
  const link = origin + '/post/' + post.cid + '/';
  const action = kind === 'reply' ? '回复了你的评论' : '发表了新评论';
  const text = esc(String(comment.text || '').slice(0, 500)).replace(/\n/g, '<br>');
  return mailHtmlWrap(
    '<h2 style="margin:0 0 12px;font-size:18px">' + (kind === 'reply' ? '收到一条新回复' : '收到一条新评论') + '</h2>'
    + '<p style="margin:0 0 10px"><strong>' + esc(comment.author) + '</strong> 在《' + esc(post.title || '无标题动态') + '》下' + action + '：</p>'
    + '<div style="margin:12px 0;padding:12px 14px;border-left:3px solid #4f6ef7;background:#fff;border-radius:8px;color:#374151">' + text + '</div>'
    + '<p style="margin:16px 0 0"><a href="' + esc(link) + '" style="color:#4f6ef7">前往 ' + esc(site) + ' 查看</a></p>'
  );
}

/* 评论/回复邮件提醒：回复优先通知被回复者，否则通知动态作者 */
function notifyCommentMail(post, comment, parentId, origin) {
  if (!mailConfigured()) return;
  const commenterMail = String(comment.mail || '').trim().toLowerCase();
  if (parentId) {
    if (opt('notifyReply', '1') !== '1') return;
    const parent = state.comments.find(function (c) { return c.coid === Number(parentId) && c.cid === post.cid; });
    if (!parent) return;
    const to = String(parent.mail || '').trim();
    if (!to || to.toLowerCase() === commenterMail) return;
    queueMail(to, '【' + opt('title', 'FriendCircle') + '】有人回复了你的评论', commentMailHtml('reply', post, comment, origin));
    return;
  }
  if (opt('notifyComment', '1') !== '1') return;
  const owner = findUser(post.uid) || state.users.find(function (u) { return u.role === 'admin'; });
  const to = owner && owner.mail ? String(owner.mail).trim() : '';
  if (!to || to.toLowerCase() === commenterMail) return;
  queueMail(to, '【' + opt('title', 'FriendCircle') + '】收到一条新评论', commentMailHtml('comment', post, comment, origin));
}

module.exports = {
  mailCodes,
  mailConfigured,
  smtpFromAddress,
  b64,
  mailHeaderText,
  SmtpConn,
  smtpConnect,
  buildMailData,
  sendMail,
  queueMail,
  issueMailCode,
  dropMailCode,
  checkMailCode,
  mailHtmlWrap,
  codeMailHtml,
  commentMailHtml,
  notifyCommentMail
};

},
"src/nickname.js": function (module, exports, require) {
'use strict';

/* 用户改昵称/邮箱时同步其动态与评论的作者快照。
   历史安装生成的评论可能没有 uid 字段，此时按邮箱匹配并补写 uid。 */

function sameMail(a, b) {
  const x = String(a || '').trim().toLowerCase();
  const y = String(b || '').trim().toLowerCase();
  return !!x && x === y;
}

function ownsLegacyComment(comment, user, extraMails) {
  if (!comment || !user) return false;
  /* 仅对确实缺失 uid 的历史评论兜底；uid=0 的游客评论不参与 */
  if (comment.uid !== undefined && comment.uid !== null && comment.uid !== '') return false;
  const mails = [user.mail].concat(extraMails || []).filter(Boolean);
  return mails.some(function (m) { return sameMail(comment.mail, m); });
}

function syncUserContent(state, user, nickname, mail, extraMails) {
  if (!user || !state) return;
  const uid = Number(user.uid);
  (state.posts || []).forEach(function (p) {
    if (Number(p.uid) === uid) {
      p.author = nickname;
      if (mail !== undefined) p.mail = mail;
    }
  });
  (state.comments || []).forEach(function (c) {
    const byUid = c.uid !== undefined && c.uid !== null && c.uid !== '' && Number(c.uid) === uid;
    const legacy = !byUid && ownsLegacyComment(c, user, extraMails);
    if (byUid || legacy) {
      c.author = nickname;
      if (mail !== undefined) c.mail = mail;
      if (legacy) c.uid = uid;
    }
  });
}

module.exports = {
  sameMail,
  ownsLegacyComment,
  syncUserContent
};

},
"src/metingApi.js": function (module, exports, require) {
'use strict';

/* 本站自建 Meting API：按 server 分发到固定上游（网易云 / QQ 音乐 / 酷我），
   输出 APlayer data-api 可直接消费的 JSON。上游地址全部由代码构造，不接受用户传入的任意 URL。 */

const { jsonSend, send } = require('./http');
const { publicOrigin } = require('./parse');
const { assertPublicUrl, fetchGuarded } = require('./urlSafety');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36';
const CORS = { 'Access-Control-Allow-Origin': '*' };
const CACHE = Object.assign({}, CORS, { 'Cache-Control': 'public, max-age=300' });
const NO_STORE = Object.assign({}, CORS, { 'Cache-Control': 'no-store' });

const SERVERS = {
  netease: '网易云音乐',
  tencent: 'QQ 音乐',
  kuwo: '酷我音乐',
  baidu: '百度音乐',
  xiami: '虾米音乐'
};

const HEADERS = {
  netease: {
    'User-Agent': 'Mozilla/5.0 (Linux; Android 11; M2007J3SC) AppleWebKit/537.36 Chrome/77 Mobile Safari/537.36 NeteaseMusic/8.7.01',
    'Referer': 'https://music.163.com/',
    'Accept': '*/*'
  },
  tencent: {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36',
    'Referer': 'http://y.qq.com',
    'Cookie': 'pgv_pvi=22038528; pgv_pvid=5535248600; yplayer_open=1; qqmusic_fromtag=66; player_exist=1',
    'Accept': '*/*'
  },
  kuwo: {
    'User-Agent': UA,
    'Referer': 'http://www.kuwo.cn/',
    'Cookie': 'kw_token=3E7JFQ7MRPL',
    'csrf': '3E7JFQ7MRPL'
  },
  /* wapi 域名不需要 kw_token/csrf，歌单/专辑/歌手列表走这里，避免 www 接口风控 */
  kuwoWapi: {
    'User-Agent': UA,
    'Referer': 'https://www.kuwo.cn/',
    'Accept': 'application/json, text/plain, */*'
  }
};

function upstream(url, server) {
  return fetchGuarded(url, {
    headers: HEADERS[server] || { 'User-Agent': UA },
    signal: AbortSignal.timeout(12000)
  }, 3, 'Meting 上游');
}

async function getJson(url, server) {
  const r = await upstream(url, server);
  if (!r.ok) throw new Error('上游返回 HTTP ' + r.status);
  return r.json();
}

async function getText(url, server) {
  const r = await upstream(url, server);
  if (!r.ok) throw new Error('上游返回 HTTP ' + r.status);
  return r.text();
}

function validId(server, id) {
  const s = String(id || '');
  if (server === 'netease' || server === 'kuwo') return /^\d{1,20}$/.test(s);
  if (server === 'tencent') return /^[A-Za-z0-9_-]{8,200}$/.test(s);
  return false;
}

function validServer(server) {
  return server === 'netease' || server === 'tencent' || server === 'kuwo';
}

function artistsOf(song) {
  const list = song.artists || song.ar || [];
  return list.map(function (a) { return a && a.name ? a.name : ''; }).filter(Boolean).join(' / ');
}

function coverOf(song) {
  const album = song.album || song.al || {};
  return String(album.picUrl || album.blurPicUrl || song.picUrl || '').trim();
}

function jsonpObject(text) {
  const s = String(text || '').trim();
  const m = /^[A-Za-z_$][\w$]*\(([\s\S]*)\);?$/.exec(s);
  const raw = m ? m[1] : s;
  try { return JSON.parse(raw); } catch (e) { return {}; }
}

function b64Text(value) {
  if (!value) return '';
  try { return Buffer.from(String(value), 'base64').toString('utf8'); } catch (e) { return ''; }
}

/* 对外返回的 URL 统一补全站点域名；已是绝对地址则原样保留，协议相对地址补 https */
function withOrigin(value, origin) {
  const s = String(value || '').trim();
  if (!s) return s;
  if (/^https?:\/\//i.test(s)) return s;
  if (/^\/\//.test(s)) return 'https:' + s;
  if (s.charAt(0) === '/') return String(origin || '') + s;
  return s;
}

/* 单曲映射：直链与歌词都指向本站 API，避免时效签名固化进正文 */
function mapSong(song, server, origin) {
  server = validServer(server) ? server : 'netease';
  if (!song) return null;
  let id = song.id != null ? song.id : (song.hash || song.mid || '');
  let name = song.name || '';
  let artist = '';
  let pic = '';

  if (server === 'netease') {
    artist = artistsOf(song);
    pic = coverOf(song);
  } else if (server === 'tencent') {
    id = song.songmid || song.mid || id;
    name = song.name || song.songname || '';
    artist = (song.singer || song.artists || []).filter(function (a) { return a && a.name; })
      .map(function (a) { return a.name; }).join(' / ');
    const albumMid = song.album && song.album.mid ? song.album.mid : (song.albummid || '');
    pic = albumMid ? 'https://y.gtimg.cn/music/photo_new/T002R500x500M000' + encodeURIComponent(albumMid) + '.jpg?max_age=2592000' : '';
  } else if (server === 'kuwo') {
    id = song.rid || song.id || String(song.MUSICRID || '').replace(/^MUSIC_/, '');
    name = song.name || song.NAME || '';
    artist = String(song.artist || song.ARTIST || '').split(/\s*[&、,]\s*/).filter(Boolean).join(' / ');
    pic = song.pic || song.albumpic || '';
  }

  id = String(id || '');
  if (!id) return null;
  const q = encodeURIComponent(id);
  return {
    id: id,
    name: String(name || '未命名曲目'),
    artist: artist,
    url: withOrigin('/meting/api?server=' + server + '&type=url&id=' + q, origin),
    pic: withOrigin(pic, origin),
    lrc: withOrigin('/meting/api?server=' + server + '&type=lrc&id=' + q, origin)
  };
}

function mapTracks(tracks, server, origin) {
  return (Array.isArray(tracks) ? tracks : []).slice(0, 1000)
    .map(function (s) { return mapSong(s, server, origin); }).filter(Boolean);
}

function redirectTo(res, url, maxAge) {
  return assertPublicUrl(url, 'Meting 资源地址').then(function (target) {
    send(res, 302, '', Object.assign({}, NO_STORE, {
      'Location': target.toString(),
      'Cache-Control': maxAge ? 'public, max-age=' + maxAge : 'no-store'
    }));
  });
}

function fail(res, status, message) {
  jsonSend(res, status, { error: message }, CORS);
}

/* ---------- 网易云音乐 ---------- */

async function neteaseDetail(id) {
  const data = await getJson('https://music.163.com/api/song/detail?ids=%5B' + encodeURIComponent(id) + '%5D', 'netease');
  return data && data.songs && data.songs[0];
}

/* ---------- QQ 音乐 ---------- */

function qqSong(id) {
  return getJson('https://c.y.qq.com/v8/fcg-bin/fcg_play_single_song.fcg?songmid='
    + encodeURIComponent(id) + '&platform=yqq&format=json', 'tencent')
    .then(function (d) { return d && Array.isArray(d.data) ? d.data[0] : null; });
}

async function qqUrl(id) {
  const song = await qqSong(id);
  const file = song && song.file;
  if (!song || !song.mid || !file || !file.media_mid) throw new Error('未找到该 QQ 音乐歌曲');
  const tiers = [
    ['size_flac', 'F000', 'flac'],
    ['size_320mp3', 'M800', 'mp3'],
    ['size_192aac', 'C600', 'm4a'],
    ['size_128mp3', 'M500', 'mp3'],
    ['size_96aac', 'C400', 'm4a'],
    ['size_48aac', 'C200', 'm4a']
  ];
  const available = tiers.filter(function (t) { return Number(file[t[0]]) > 0; });
  if (!available.length) throw new Error('该歌曲暂不可播放（可能受版权或会员限制）');
  const payload = {
    req_0: {
      module: 'vkey.GetVkeyServer',
      method: 'CgiGetVkey',
      param: {
        guid: String(Math.floor(Math.random() * 1e10)),
        songmid: available.map(function () { return song.mid; }),
        filename: available.map(function (t) { return t[1] + file.media_mid + '.' + t[2]; }),
        /* 必须是数字：传字符串会让 vkey 接口返回 code 10006 */
        songtype: available.map(function () { return Number(song.type || 0); }),
        uin: '0', loginflag: 1, platform: '20'
      }
    },
    comm: { uin: 0, format: 'json', ct: 24, cv: 4747474, platform: 'yqq.json' }
  };
  const data = await getJson('https://u.y.qq.com/cgi-bin/musicu.fcg?format=json&platform=yqq.json&needNewCode=0'
    + '&g_tk=5381&loginUin=0&hostUin=0&data=' + encodeURIComponent(JSON.stringify(payload)), 'tencent');
  const req = data && data.req_0;
  if (req && req.code && req.code !== 0) throw new Error('QQ 音乐播放地址接口异常（code ' + req.code + '）');
  const info = req && req.data;
  const sip = info && info.sip && info.sip[0];
  const list = info && info.midurlinfo;
  if (!sip || !Array.isArray(list)) throw new Error('QQ 音乐播放地址不可用（可能需要登录或当前地区受限）');
  for (let i = 0; i < list.length; i += 1) {
    if (list[i].vkey && list[i].purl) return sip + list[i].purl;
  }
  throw new Error('该歌曲暂不可播放（可能受版权或会员限制）');
}

async function qqLrc(id) {
  const text = await getText('https://c.y.qq.com/lyric/fcgi-bin/fcg_query_lyric_new.fcg?songmid='
    + encodeURIComponent(id) + '&g_tk=5381', 'tencent');
  const data = jsonpObject(text);
  if (data.retcode && Number(data.retcode) !== 0) throw new Error('未找到该歌曲歌词');
  return b64Text(data.lyric) + (data.trans ? '\n' + b64Text(data.trans) : '');
}

/* ---------- 酷我音乐 ---------- */

async function kuwoSong(id) {
  const data = await getJson('https://datacenter.kuwo.cn/d.c?ids=' + encodeURIComponent(id)
    + '&fpay=1&isdownload=1&nation=1&cmkey=plist_pl2012&resenc=utf8&force=no&ft=music&cmd=query', 'kuwo');
  return Array.isArray(data) ? data[0] : null;
}

/* wapi.kuwo.cn 的列表接口不校验 kw_token/csrf，作为 www 接口的稳定替代 */
async function kuwoWapi(path, params) {
  const query = new URLSearchParams(Object.assign({ httpsStatus: 1 }, params || {}));
  const data = await getJson('https://wapi.kuwo.cn/api/www/' + path + '?' + query.toString(), 'kuwoWapi');
  if (!data || (data.code !== 200 && data.success !== true)) {
    throw new Error('酷我接口未返回数据' + (data && data.msg ? '：' + data.msg : ''));
  }
  return data.data || {};
}

/* 歌单/歌手按每页 100 首翻页，避免 rn 上限导致只取到部分歌曲 */
async function kuwoPaged(path, key, id, listKey) {
  const all = [];
  let total = 0;
  for (let pn = 1; pn <= 100; pn += 1) {
    const params = {};
    params[key] = id;
    params.pn = pn;
    params.rn = 100;
    const data = await kuwoWapi(path, params);
    const list = Array.isArray(data[listKey]) ? data[listKey] : [];
    if (!total) total = Number(data.total) || 0;
    all.push.apply(all, list);
    if (!list.length || (total && all.length >= total)) break;
  }
  return all;
}

/* antiserver 对付费/版权歌曲会返回固定的 181KB 提示音频（"仅在酷我音乐手机端最新版可播放"），
   不能当作真实播放地址。wapi playUrl 能明确区分付费/下线，优先使用；只有网络/风控失败才回退。 */
const KUWO_TRIAL_AUDIO = /\/nf\/resource\/.*\/\d+\.mp3(?:\?|$)/i;

function isKuwoTrialAudio(url) {
  const s = String(url || '');
  return s.indexOf('588957081.mp3') !== -1 || KUWO_TRIAL_AUDIO.test(s);
}

function kuwoPlayFromWapiResponse(data) {
  if (data && data.code === 200 && data.data && data.data.url) return data.data.url;
  const msg = String((data && (data.msg || data.message)) || '');
  if (/付费|下线|版权|会员|无权限|没有权限/.test(msg)) throw new Error('酷我：' + msg);
  return null;
}

async function kuwoPlayUrl(id) {
  let url = null;
  try {
    const data = await getJson('https://wapi.kuwo.cn/api/v1/www/music/playUrl?mid='
      + encodeURIComponent(id) + '&type=music&httpsStatus=1', 'kuwoWapi');
    /* 付费/下线时 kuwoPlayFromWapiResponse 直接抛错，避免回退到提示音频 */
    url = kuwoPlayFromWapiResponse(data);
  } catch (e) {
    if (String(e && e.message).indexOf('酷我：') === 0) throw e;
    /* 网络异常或上游风控时才尝试 antiserver */
  }
  if (!url) {
    const data = await getText('https://antiserver.kuwo.cn/anti.s?format=mp3&rid='
      + encodeURIComponent(id) + '&response=url&type=convert_url3', 'kuwo');
    const parsed = jsonpObject(data);
    url = (parsed.code === 200 && parsed.url) || (/^https?:\/\//i.test(data.trim()) ? data.trim() : '');
  }
  if (isKuwoTrialAudio(url)) throw new Error('该歌曲为付费内容或仅支持酷我客户端播放');
  if (!url) throw new Error('该歌曲暂不可播放（可能受版权或会员限制）');
  return url;
}

/* ---------- 分发 ---------- */

async function trackList(server, type, id) {
  if (server === 'netease') {
    if (type === 'playlist') {
      /* 歌单详情接口只返回前 10 首，完整曲目在 playlist.trackIds 中，需分批取回详情 */
      const d = await getJson('https://music.163.com/api/v6/playlist/detail?id='
        + encodeURIComponent(id) + '&n=1000', 'netease');
      const list = d && d.playlist;
      const ids = list && Array.isArray(list.trackIds)
        ? list.trackIds.map(function (x) { return x && x.id; }).filter(Boolean).slice(0, 1000) : [];
      if (!ids.length) return list && list.tracks;
      const songs = [];
      for (let i = 0; i < ids.length; i += 100) {
        const batch = ids.slice(i, i + 100);
        const detail = await getJson('https://music.163.com/api/song/detail?ids='
          + encodeURIComponent('[' + batch.join(',') + ']'), 'netease');
        if (detail && Array.isArray(detail.songs)) songs.push.apply(songs, detail.songs);
      }
      return songs;
    }
    if (type === 'album') {
      const d = await getJson('https://music.163.com/api/album/' + encodeURIComponent(id), 'netease');
      return d && d.album ? d.album.songs : [];
    }
    if (type === 'artist') {
      const d = await getJson('https://music.163.com/api/artist/' + encodeURIComponent(id), 'netease');
      return d && d.hotSongs;
    }
    return [await neteaseDetail(id)];
  }

  if (server === 'tencent') {
    if (type === 'playlist') {
      const d = await getJson('https://c.y.qq.com/v8/fcg-bin/fcg_v8_playlist_cp.fcg?id='
        + encodeURIComponent(id) + '&format=json&newsong=1&platform=jqspaframe.json', 'tencent');
      const list = d && d.data && d.data.cdlist && d.data.cdlist[0];
      return list && list.songlist;
    }
    if (type === 'album') {
      const d = await getJson('https://c.y.qq.com/v8/fcg-bin/fcg_v8_album_detail_cp.fcg?albummid='
        + encodeURIComponent(id) + '&platform=mac&format=json&newsong=1', 'tencent');
      return d && d.data ? d.data.getSongInfo : [];
    }
    if (type === 'artist') {
      const req = {
        req_0: {
          module: 'musichall.song_list_server', method: 'GetSingerSongList',
          param: { singerMid: id, begin: 0, num: 100, order: 1 }
        }
      };
      const d = await getJson('https://u.y.qq.com/cgi-bin/musicu.fcg?format=json&data='
        + encodeURIComponent(JSON.stringify(req)), 'tencent');
      const list = d && d.req_0 && d.req_0.data && d.req_0.data.songList;
      return (list || []).map(function (x) { return x && x.songInfo; });
    }
    return [await qqSong(id)];
  }

  /* 酷我：歌单/专辑/歌手走 wapi 域名，不依赖 www 的 kw_token，避免服务器 IP 风控 */
  if (type === 'playlist') return kuwoPaged('playlist/playListInfo', 'pid', id, 'musicList');
  if (type === 'artist') return kuwoPaged('artist/artistMusic', 'artistid', id, 'list');
  if (type === 'album') {
    const data = await kuwoWapi('album/albumInfo', { albumId: id });
    return data.musicList || [];
  }
  return [await kuwoSong(id)];
}

async function resourceUrl(server, type, id) {
  if (type === 'url') {
    if (server === 'netease') {
      const data = await getJson('https://music.163.com/api/song/enhance/player/url?ids=%5B'
        + encodeURIComponent(id) + '%5D&br=999000', 'netease');
      const song = data && Array.isArray(data.data) && data.data[0];
      if (!song || song.code !== 200 || !song.url) throw new Error('该歌曲暂不可播放（可能受版权或会员限制）');
      return song.url;
    }
    if (server === 'tencent') return qqUrl(id);
    if (server === 'kuwo') return kuwoPlayUrl(id);
    throw new Error('暂不支持的音频平台');
  }

  if (type === 'pic') {
    if (server === 'netease') {
      const song = await neteaseDetail(id);
      const pic = song && coverOf(song);
      if (!pic) throw new Error('未找到封面');
      return pic;
    }
    if (server === 'tencent') {
      const song = await qqSong(id);
      const map = song && mapSong(song, 'tencent');
      if (!map || !map.pic) throw new Error('未找到封面');
      return map.pic;
    }
    const song = await kuwoSong(id);
    const pic = song && (song.pic || song.albumpic);
    if (!pic) throw new Error('未找到封面');
    return pic;
  }

  if (server === 'netease') {
    const data = await getJson('https://music.163.com/api/song/lyric?id='
      + encodeURIComponent(id) + '&lv=1&kv=1&tv=-1', 'netease');
    return data && data.lrc && data.lrc.lyric ? data.lrc.lyric : '';
  }
  if (server === 'tencent') return qqLrc(id);
  const data = await getText('https://m.kuwo.cn/newh5/singles/songinfoandlrc?musicId='
    + encodeURIComponent(id) + '&httpsStatus=1', 'kuwo');
  const parsed = jsonpObject(data);
  const lines = parsed && parsed.data && parsed.data.lrclist;
  return Array.isArray(lines) ? lines.map(function (x) { return x.lineLyric || ''; }).join('\n') : '';
}

async function handleMetingApi(req, res, u) {
  if (req.method === 'OPTIONS') {
    send(res, 204, '', Object.assign({}, CORS, {
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type'
    }));
    return;
  }
  if (req.method !== 'GET') { fail(res, 405, '仅支持 GET'); return; }

  const server = String(u.searchParams.get('server') || 'netease').toLowerCase();
  const type = String(u.searchParams.get('type') || 'song').toLowerCase();
  const id = String(u.searchParams.get('id') || '').trim();

  if (!validServer(server)) {
    fail(res, 400, '暂不支持该音乐平台（支持 netease / tencent / kuwo）');
    return;
  }
  if (!['song', 'playlist', 'album', 'artist', 'url', 'pic', 'lrc'].includes(type)) {
    fail(res, 400, '不支持的 Meting 类型：' + type);
    return;
  }
  if (!validId(server, id)) {
    fail(res, 400, '音乐 ID 无效（' + SERVERS[server] + '）');
    return;
  }

  try {
    if (type === 'url' || type === 'pic') {
      const target = await resourceUrl(server, type, id);
      await redirectTo(res, target, type === 'pic' ? 86400 : 0);
      return;
    }
    if (type === 'lrc') {
      const lrc = await resourceUrl(server, type, id);
      send(res, 200, lrc, Object.assign({}, CACHE, { 'Content-Type': 'text/plain; charset=utf-8' }));
      return;
    }
    const tracks = await trackList(server, type, id);
    /* 对外返回值统一补全当前站点域名，方便 APlayer 与外部调用方直接使用 */
    const mapped = mapTracks(tracks, server, publicOrigin(req));
    if (!mapped.length) { fail(res, 404, '未找到歌曲或歌单为空'); return; }
    jsonSend(res, 200, mapped, CACHE);
  } catch (e) {
    fail(res, 502, 'Meting 解析失败：' + (e && e.message ? e.message : '网络错误'));
  }
}

module.exports = {
  handleMetingApi,
  kuwoWapi,
  kuwoPaged,
  kuwoPlayUrl,
  kuwoPlayFromWapiResponse,
  isKuwoTrialAudio,
  withOrigin,
  mapSong,
  mapTracks,
  SERVERS,
  validServer,
  validId
};

},
"src/rateLimit.js": function (module, exports, require) {
'use strict';

const { clientIp: trustedClientIp } = require('./stats');

/* 轻量接口限流：按 IP + 作用域固定窗口计数，零依赖，随 build.js 打包。
   计数随 state 持久化（重启后不清零），写入按 1s 防抖，避免高频请求反复写盘。 */

const LIMITS = {
  login: { max: 10, windowMs: 60 * 1000 },
  loginFail: { max: 5, windowMs: 15 * 60 * 1000 },
  register: { max: 5, windowMs: 60 * 60 * 1000 },
  mailCode: { max: 10, windowMs: 60 * 60 * 1000 },
  reset: { max: 10, windowMs: 60 * 60 * 1000 },
  captcha: { max: 60, windowMs: 60 * 1000 },
  comment: { max: 10, windowMs: 60 * 1000 },
  unlock: { max: 8, windowMs: 5 * 60 * 1000 },
  like: { max: 60, windowMs: 60 * 1000 },
  linkPreview: { max: 40, windowMs: 60 * 1000 },
  install: { max: 10, windowMs: 60 * 60 * 1000 }
};

const SAVE_DELAY = 1000;
let saveTimer = null;

/* 延迟 require：stats → state → session → http 链路上保持加载顺序稳定 */
function db() {
  const s = require('./state');
  if (!s.state.rateBuckets) s.state.rateBuckets = {};
  return s;
}

function scheduleSave() {
  if (saveTimer) return;
  saveTimer = setTimeout(function () {
    saveTimer = null;
    db().saveState();
  }, SAVE_DELAY);
  if (saveTimer.unref) saveTimer.unref();
}

/* 立即落盘（用于测试或优雅退出） */
function flush() {
  if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
  db().saveState();
}

function clientIp(req) {
  /* 与统计一致：仅在可信代理场景下采信 XFF，避免伪造绕过限流 */
  return trustedClientIp(req) || 'unknown';
}

function keyOf(req, scope, extra) {
  return scope + '|' + clientIp(req) + (extra ? '|' + String(extra) : '');
}

function sweep(now, buckets) {
  const keys = Object.keys(buckets);
  if (keys.length <= 2000) return;
  keys.forEach(function (k) { if (now >= buckets[k].resetAt) delete buckets[k]; });
}

/* 消耗一次配额。返回 { ok, retryAfter }；超过阈值时 ok=false */
function consume(req, scope, extra, limit) {
  const cfg = limit || LIMITS[scope] || { max: 30, windowMs: 60 * 1000 };
  const key = keyOf(req, scope, extra);
  const now = Date.now();
  const buckets = db().state.rateBuckets;
  let b = buckets[key];
  if (!b || now >= b.resetAt) {
    b = { count: 0, resetAt: now + cfg.windowMs };
    buckets[key] = b;
  }
  b.count += 1;
  sweep(now, buckets);
  scheduleSave();
  if (b.count > cfg.max) {
    return { ok: false, retryAfter: Math.max(1, Math.ceil((b.resetAt - now) / 1000)) };
  }
  return { ok: true, retryAfter: 0 };
}

/* 只检查是否已被限制，不消耗配额 */
function blocked(req, scope, extra, limit) {
  const cfg = limit || LIMITS[scope] || { max: 30, windowMs: 60 * 1000 };
  const buckets = db().state.rateBuckets;
  const b = buckets[keyOf(req, scope, extra)];
  const now = Date.now();
  if (!b || now >= b.resetAt) return { ok: true, retryAfter: 0 };
  if (b.count <= cfg.max) return { ok: true, retryAfter: 0 };
  return { ok: false, retryAfter: Math.max(1, Math.ceil((b.resetAt - now) / 1000)) };
}

function clear(req, scope, extra) {
  const buckets = db().state.rateBuckets;
  delete buckets[keyOf(req, scope, extra)];
  scheduleSave();
}

module.exports = {
  LIMITS,
  consume,
  blocked,
  clear,
  clientIp,
  flush
};

},
"src/stats.js": function (module, exports, require) {
'use strict';

const crypto = require('node:crypto');
const { saveState, state } = require('./state');
const { bjDateKey } = require('./utils');

/* 默认不信任 x-forwarded-for：客户端可随意伪造该头刷访问量。
   仅当请求来自 FC_TRUST_PROXY 指定的可信代理（逗号分隔 IP/CIDR）时才采信。 */
const TRUST_PROXY = String(process.env.FC_TRUST_PROXY || '')
  .split(',').map(function (s) { return s.trim(); }).filter(Boolean);

function ipv4ToInt(ip) {
  const parts = String(ip).split('.');
  if (parts.length !== 4) return -1;
  let n = 0;
  for (let i = 0; i < 4; i += 1) {
    const p = Number(parts[i]);
    if (!Number.isInteger(p) || p < 0 || p > 255) return -1;
    n = n * 256 + p;
  }
  return n;
}

function ipAllowed(ip) {
  const value = ipv4ToInt(ip);
  if (value < 0) return false;
  return TRUST_PROXY.some(function (rule) {
    if (rule.indexOf('/') === -1) return ipv4ToInt(rule) === value;
    const parts = rule.split('/');
    const base = ipv4ToInt(parts[0]);
    const bits = Number(parts[1]);
    if (base < 0 || !Number.isInteger(bits) || bits < 0 || bits > 32) return false;
    const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
    return ((value & mask) >>> 0) === ((base & mask) >>> 0);
  });
}

function clientIp(req) {
  const direct = String((req && req.socket && req.socket.remoteAddress) || '').replace(/^::ffff:/, '');
  if (TRUST_PROXY.length && ipAllowed(direct)) {
    const forwarded = String((req && req.headers && req.headers['x-forwarded-for']) || '')
      .split(',')[0].trim().replace(/^::ffff:/, '');
    if (forwarded && ipv4ToInt(forwarded) >= 0) return forwarded;
  }
  return direct;
}

function counterStats() {
  const today = bjDateKey(0);
  const yesterday = bjDateKey(1);
  const sumDays = function (n) {
    let t = 0;
    for (let i = 0; i < n; i++) {
      const day = bjDateKey(i);
      const bucket = state.visits[day];
      if (bucket) t += Object.keys(bucket).length;
    }
    return t;
  };
  return {
    today: Object.keys(state.visits[today] || {}).length,
    yesterday: Object.keys(state.visits[yesterday] || {}).length,
    week: sumDays(7),
    month: sumDays(30),
    total: Number(state.counterTotal || 0)
  };
}

function recordVisit(req) {
  const ua = String(req.headers['user-agent'] || '');
  if (/bot|spider|crawler|slurp|bingpreview|headless/i.test(ua)) return;
  const ip = clientIp(req);
  const fp = crypto.createHash('sha1').update(ip + '|' + ua).digest('hex');
  const day = bjDateKey(0);
  if (!state.visits[day]) state.visits[day] = {};
  if (!state.visits[day][fp]) {
    state.visits[day][fp] = Math.floor(Date.now() / 1000);
    state.counterTotal = Number(state.counterTotal || 0) + 1;
    saveState();
  }
  const cutoff = bjDateKey(90);
  Object.keys(state.visits).forEach(function (d) { if (d < cutoff) delete state.visits[d]; });
}

module.exports = {
  counterStats,
  recordVisit,
  clientIp
};

},
"src/routes/install.js": function (module, exports, require) {
'use strict';

const crypto = require('node:crypto');
const { csrf, validUsername } = require('../auth');
const { ENV_PASSWORD } = require('../config');
const { htmlSend, readBody, redirect } = require('../http');
const { makeAdmin, state } = require('../state');
const { STORAGE_TYPES, cleanStorage, storageFromEnv, storageTest, relRemoteLoad, installStorage } = require('../storage/index');
const { safeEqual } = require('../utils');
const { installPage } = require('../views/admin/auth');

/* 从安装表单读取存储配置；返回 { cfg } 或 { error } */
function readStorageForm(body) {
  const type = String(body.get('storageType') || 'sqlite').toLowerCase();
  if (type === 'env') {
    const cfg = storageFromEnv();
    if (!cfg) return { error: '未检测到可用的环境变量存储配置' };
    return { cfg: cfg };
  }
  if (STORAGE_TYPES.indexOf(type) === -1) return { error: '未知的存储类型' };
  if (type === 'sqlite') return { cfg: { type: 'sqlite' } };
  if (type === 'supabase') {
    const raw = { type: type, url: body.get('stUrl'), token: body.get('stToken') };
    if (!String(raw.url || '').trim()) return { error: '请填写 Supabase 项目 URL' };
    if (!String(raw.token || '').trim()) return { error: '请填写 Supabase service_role Key' };
    if (!/^https?:\/\//i.test(String(raw.url).trim())) return { error: 'Supabase 项目 URL 需以 https:// 开头' };
    const cfg = cleanStorage(raw);
    if (!cfg) return { error: '存储配置不完整' };
    return { cfg: cfg };
  }
  const raw = {
    type: type,
    host: body.get('stHost'),
    port: body.get('stPort'),
    user: body.get('stUser'),
    password: body.get('stPassword') || '',
    database: body.get('stDatabase'),
    ssl: !!body.get('stSsl')
  };
  if (!String(raw.host || '').trim()) return { error: '请填写数据库主机地址' };
  if (!String(raw.database || '').trim()) return { error: '请填写数据库名' };
  const cfg = cleanStorage(raw);
  if (!cfg) return { error: '存储配置不完整' };
  return { cfg: cfg };
}

function handleInstall(req, res) {
  readBody(req).then(async function (body) {
    if (!safeEqual(body.get('csrf') || '', csrf())) {
      htmlSend(res, installPage('页面已过期，请刷新后重试'));
      return;
    }
    const title = (body.get('title') || '').trim();
    const username = (body.get('username') || '').trim();
    const nickname = (body.get('nickname') || '').trim();
    const mail = (body.get('mail') || '').trim();
    const password = body.get('password') || '';
    const confirm = body.get('password2') || '';
    if (!title) { htmlSend(res, installPage('请填写站点名称')); return; }
    if (!validUsername(username)) { htmlSend(res, installPage('账号需为 2-20 位字母、数字、下划线或中文')); return; }
    if (!nickname) { htmlSend(res, installPage('请填写博主昵称')); return; }
    if (!mail) { htmlSend(res, installPage('请填写博主邮箱')); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) { htmlSend(res, installPage('邮箱格式不正确')); return; }
    if (!password) { htmlSend(res, installPage('请填写管理密码')); return; }
    if (password.length < 8) { htmlSend(res, installPage('管理密码至少 8 位')); return; }
    if (password !== confirm) { htmlSend(res, installPage('两次输入的密码不一致')); return; }

    const read = readStorageForm(body);
    if (read.error) { htmlSend(res, installPage(read.error)); return; }
    const cfg = read.cfg;
    if (cfg.type !== 'sqlite') {
      const test = await storageTest(cfg);
      if (!test.ok) { htmlSend(res, installPage('存储连接失败：' + test.message)); return; }
      try {
        const remote = await relRemoteLoad(cfg);
        if (remote && remote.installed) {
          htmlSend(res, installPage('该存储中已有站点数据，请更换存储'));
          return;
        }
      } catch (e) {
        htmlSend(res, installPage('存储读取失败：' + e.message));
        return;
      }
    }

    state.site.title = title;
    state.site.mail = mail;
    state.site.signature = (body.get('signature') || '').trim() || '这家伙很懒，什么都没有留下。';
    state.site.description = state.site.signature;
    const adminUser = {
      uid: 1,
      username: username,
      nickname: nickname,
      mail: mail,
      role: 'admin',
      created: Math.floor(Date.now() / 1000)
    };
    const adminPwd = makeAdmin(password);
    adminUser.salt = adminPwd.salt;
    adminUser.hash = adminPwd.hash;
    state.users = [adminUser];
    state.nextUid = 2;
    state.adminEnvHash = ENV_PASSWORD ? crypto.createHash('sha256').update(ENV_PASSWORD).digest('hex') : '';
    state.storage = cfg;
    /* 初始化一条欢迎动态与博主评论，便于装完立即看到效果 */
    const now = Math.floor(Date.now() / 1000);
    state.posts = [{
      cid: 1,
      uid: 1,
      title: '欢迎来到' + title,
      slug: 'post-1',
      location: '',
      created: now - 60,
      author: nickname,
      mail: mail,
      commentsOpen: true,
      text: '如果你看到这条动态，即表示你的朋友圈已成功安装。{:jodicmhjclep:}'
    }];
    state.comments = [{
      coid: 1,
      cid: 1,
      uid: adminUser.uid,
      author: nickname,
      mail: mail,
      url: '',
      text: '恭喜你已成功安装了朋友圈，尽情享受你孤独的朋友圈吧{:fadkmoefikdo:}',
      created: now,
      parent: 0,
      status: 'approved'
    }];
    state.likes = {};
    state.installed = true;
    try {
      await installStorage(cfg, state);
    } catch (e) {
      htmlSend(res, installPage('存储连接成功但写入失败：' + (e && e.message ? e.message : '请检查账号权限')));
      return;
    }
    redirect(res, '/admin/login');
  });
}

module.exports = {
  readStorageForm,
  handleInstall
};

},
"src/views/admin/auth.js": function (module, exports, require) {
'use strict';

const { csrfInput } = require('../../auth');
const { mailConfigured } = require('../../mail');
const { opt, siteLogo } = require('../../site');
const { storageFromEnv } = require('../../storage/index');
const { esc } = require('../../utils');
const { adminShell, mailCodeScript } = require('./shell');

function loginPage(error, mode, ok) {
  const canReg = opt('registerEnabled', '0') === '1';
  const mailOn = mailConfigured();
  const reg = canReg && mode === 'register';
  const bg = String(opt('loginBg', '') || '').trim();
  const bgUrl = bg ? encodeURI(bg).replace(/'/g, '%27').replace(/"/g, '%22') : '';
  const codeRow = '<div style="display:flex;gap:8px;margin-top:6px">'
    + '<input type="text" name="code" inputmode="numeric" placeholder="6 位邮箱验证码" style="margin-top:0;flex:1" required>'
    + '<button type="button" class="btn gray" data-send-code="register" style="white-space:nowrap;padding:9px 14px">获取验证码</button></div>'
    + (opt('captchaEnabled', '0') === '1'
      ? '<div style="display:flex;gap:8px;align-items:center;margin-top:8px">'
        + '<span data-captcha-img style="display:inline-flex;border-radius:8px;overflow:hidden;line-height:0;min-height:40px;min-width:120px"></span>'
        + '<button type="button" class="btn gray" data-captcha-refresh style="padding:6px 10px;font-size:12px">换一张</button></div>'
        + '<input type="text" name="captcha" placeholder="请输入图中 4 位字符" autocomplete="off" maxlength="8" style="margin-top:8px">'
      : '')
    + '<span class="muted" data-code-msg></span>';
  return adminShell('登录', '<div class="card login">'
    + '<div class="login-brand"><img class="login-logo" src="' + esc(siteLogo()) + '" alt="Logo">'
    + '<h2>' + esc(opt('title', '朋友圈')) + '</h2></div>'
    + (error ? '<div class="msg err">' + esc(error) + '</div>' : '')
    + (ok ? '<div class="msg ok">' + esc(ok) + '</div>' : '')
    + (canReg
      ? '<div class="login-tabs"><button type="button" data-tab="login" class="' + (reg ? '' : 'active') + '">登录</button>'
        + '<button type="button" data-tab="register" class="' + (reg ? 'active' : '') + '">注册</button></div>'
      : '')
    + '<form method="post" action="/admin/login" id="fcLoginForm"' + (reg ? ' hidden' : '') + '>'
    + csrfInput()
    + '<label>账号<input type="text" name="username" placeholder="账号或邮箱" autocomplete="username" autofocus required></label>'
    + '<label>密码<input type="password" name="password" autocomplete="current-password" required></label>'
    + '<button class="btn block" type="submit">登录</button>'
    + (mailOn ? '<p class="muted" style="text-align:center;margin:10px 0 0"><a href="/admin/forgot">忘记密码？</a></p>' : '')
    + '</form>'
    + (canReg
      ? '<form method="post" action="/admin/register" id="fcRegisterForm"' + (reg ? '' : ' hidden') + '>'
        + csrfInput()
        + '<label>账号<input type="text" name="username" placeholder="2-20 位字母、数字、下划线或中文" autocomplete="username" required></label>'
        + '<label>昵称<input type="text" name="nickname" placeholder="显示在动态卡片上，留空则同账号"></label>'
        + '<label>邮箱<input type="email" name="mail" placeholder="' + (mailOn ? '用于接收验证码与评论提醒' : '选填，用于 Gravatar 头像') + '"' + (mailOn ? ' required' : '') + '></label>'
        + (mailOn ? '<label>邮箱验证码' + codeRow + '</label>' : '')
        + '<label>密码<input type="password" name="password" placeholder="至少 8 位" autocomplete="new-password" required></label>'
        + '<label>确认密码<input type="password" name="password2" autocomplete="new-password" required></label>'
        + '<button class="btn block" type="submit">注册并登录</button>'
        + '</form>'
      : '')
    + '</div>'
    + (canReg
      ? '<script>(function(){var tabs=document.querySelectorAll(".login-tabs button"),lf=document.getElementById("fcLoginForm"),rf=document.getElementById("fcRegisterForm");if(!tabs.length)return;'
        + 'function show(k){tabs.forEach(function(b){b.classList.toggle("active",b.getAttribute("data-tab")===k);});lf.hidden=k!=="login";rf.hidden=k!=="register";var f=k==="login"?lf:rf;var i=f.querySelector("input[name=username]");if(i)i.focus();}'
        + 'tabs.forEach(function(b){b.addEventListener("click",function(){show(b.getAttribute("data-tab"));});});})();</script>'
        + (mailOn ? mailCodeScript('fcRegisterForm', 'register') : '')
      : ''), false, 'login-page' + (bgUrl ? ' has-bg' : ''), bgUrl ? "--fc-login-bg:url('" + bgUrl + "')" : '');
}

/* 找回密码：邮箱验证码重置密码 */
function forgotPage(error) {
  const mailOn = mailConfigured();
  const bg = String(opt('loginBg', '') || '').trim();
  const bgUrl = bg ? encodeURI(bg).replace(/'/g, '%27').replace(/"/g, '%22') : '';
  return adminShell('找回密码', '<div class="card login">'
    + '<div class="login-brand"><img class="login-logo" src="' + esc(siteLogo()) + '" alt="Logo">'
    + '<h2>找回密码</h2></div>'
    + (error ? '<div class="msg err">' + esc(error) + '</div>' : '')
    + (mailOn
      ? '<p class="muted" style="margin:0 0 14px">输入注册邮箱，获取验证码后即可设置新密码。</p>'
        + '<form method="post" action="/admin/reset" id="fcResetForm">'
        + csrfInput()
        + '<label>注册邮箱<input type="email" name="mail" placeholder="账号绑定的邮箱" autofocus required></label>'
        + '<label>邮箱验证码<div style="display:flex;gap:8px;margin-top:6px">'
        + '<input type="text" name="code" inputmode="numeric" placeholder="6 位邮箱验证码" style="margin-top:0;flex:1" required>'
        + '<button type="button" class="btn gray" data-send-code="reset" style="white-space:nowrap;padding:9px 14px">获取验证码</button></div>'
        + (opt('captchaEnabled', '0') === '1'
          ? '<div style="display:flex;gap:8px;align-items:center;margin-top:8px">'
            + '<span data-captcha-img style="display:inline-flex;border-radius:8px;overflow:hidden;line-height:0;min-height:40px;min-width:120px"></span>'
            + '<button type="button" class="btn gray" data-captcha-refresh style="padding:6px 10px;font-size:12px">换一张</button></div>'
            + '<input type="text" name="captcha" placeholder="请输入图中 4 位字符" autocomplete="off" maxlength="8" style="margin-top:8px">'
          : '')
        + '<span class="muted" data-code-msg></span></label>'
        + '<label>新密码<input type="password" name="password" placeholder="至少 8 位" autocomplete="new-password" required></label>'
        + '<label>确认新密码<input type="password" name="password2" autocomplete="new-password" required></label>'
        + '<button class="btn block" type="submit">重置密码</button></form>'
        + mailCodeScript('fcResetForm', 'reset')
      : '<div class="msg err">站点尚未开启邮件功能，暂时无法通过邮箱找回密码，请联系管理员。</div>')
    + '<p class="muted" style="text-align:center;margin:14px 0 0"><a href="/admin/login">返回登录</a></p>'
    + '</div>', false, 'login-page' + (bgUrl ? ' has-bg' : ''), bgUrl ? "--fc-login-bg:url('" + bgUrl + "')" : '');
}

function installPage(error) {
  const envCfg = storageFromEnv();
  const envNames = { mysql: 'MySQL', postgres: 'PostgreSQL', supabase: 'Supabase' };
  const envLabel = envCfg ? (envNames[envCfg.type] || envCfg.type) : '';
  return adminShell('安装', '<div class="card login"><h2>初始化安装</h2>'
    + (error ? '<div class="msg err">' + esc(error) + '</div>' : '')
    + '<p class="muted" style="margin:0 0 14px">安装时创建的第一个账号为管理员，可管理全部动态与评论；其他账号只能管理自己的内容。</p>'
    + '<form method="post" action="/install" id="fcInstallForm">'
    + csrfInput()
    + '<label>站点名称<input type="text" name="title" placeholder="例如：大叔的日常" required autofocus></label>'
    + '<label>管理员账号<input type="text" name="username" placeholder="2-20 位字母、数字、下划线或中文" required></label>'
    + '<label>博主昵称<input type="text" name="nickname" placeholder="显示在动态卡片上的名字" required></label>'
    + '<label>博主邮箱<input type="email" name="mail" placeholder="用于默认显示 Gravatar 头像" required></label>'
    + '<label>站点签名<input type="text" name="signature" placeholder="选填，一句话介绍"></label>'
    + '<label>管理密码<input type="password" name="password" placeholder="至少 8 位" required></label>'
    + '<label>确认密码<input type="password" name="password2" required></label>'
    + '<h3 style="margin:20px 0 8px">存储配置</h3>'
    + '<p class="muted" style="margin:0 0 10px">使用关系型分表存储：本地 SQLite（data/data.db）、MySQL、PostgreSQL 或 Supabase。安装时会先测试连接。</p>'
    + (envCfg ? '<p class="muted" style="margin:0 0 10px">已检测到环境变量中的存储配置（' + esc(envLabel) + '），默认使用它；重新部署后会自动从远端恢复数据。</p>' : '')
    + '<label>存储类型<select name="storageType" id="fcStorageType">'
    + (envCfg ? '<option value="env" selected>使用环境变量中的存储（' + esc(envLabel) + '）</option>' : '')
    + '<option value="sqlite">本地 SQLite 数据库' + (envCfg ? '' : '（默认）') + '</option>'
    + '<option value="mysql">MySQL / MariaDB</option>'
    + '<option value="postgres">PostgreSQL</option>'
    + '<option value="supabase">Supabase (REST)</option>'
    + '</select></label>'
    + '<div data-storage="mysql postgres">'
    + '<div class="row"><label>主机<input type="text" name="stHost" placeholder="127.0.0.1"></label>'
    + '<label>端口<input type="text" name="stPort" placeholder="MySQL 3306 / PostgreSQL 5432"></label></div>'
    + '<div class="row"><label>用户名<input type="text" name="stUser"></label>'
    + '<label>密码<input type="password" name="stPassword"></label></div>'
    + '<label>数据库名<input type="text" name="stDatabase"></label>'
    + '<label style="display:flex;align-items:center;gap:6px;margin-top:2px">'
    + '<input type="checkbox" name="stSsl" value="1" style="width:auto;margin:0">'
    + '<span>启用 TLS（数据库强制加密连接时勾选）</span></label>'
    + '<p class="muted" style="margin:0">首次连接会自动创建 fc_* 数据表。</p>'
    + '</div>'
    + '<div data-storage="supabase">'
    + '<label>项目 URL<input type="text" name="stUrl" placeholder="https://xxxx.supabase.co"></label>'
    + '<label>service_role Key<input type="password" name="stToken" placeholder="eyJhbGciOiJIUzI1NiIs..."></label>'
    + '<p class="muted" style="margin:12px 0 6px">首次使用请先在 Supabase → SQL Editor 执行项目根目录的 supabase-schema.sql 建表。</p>'
    + '</div>'
    + '<button class="btn" type="submit">开始安装</button>'
    + '</form></div>'
    + '<script>(function(){var s=document.getElementById("fcStorageType");function sync(){var v=s.value;var els=document.querySelectorAll("[data-storage]");for(var i=0;i<els.length;i++){var on=els[i].getAttribute("data-storage").split(" ").indexOf(v)!==-1;els[i].style.display=on?"":"none";var f=els[i].querySelectorAll("input,select,textarea");for(var j=0;j<f.length;j++){f[j].disabled=!on;}}}s.addEventListener("change",sync);sync();})();</script>');
}

module.exports = {
  loginPage,
  forgotPage,
  installPage
};

},
"src/views/admin/shell.js": function (module, exports, require) {
'use strict';

const { csrf } = require('../../auth');
const { send } = require('../../http');
const { opt, siteLogo } = require('../../site');
const { esc } = require('../../utils');

function adminShell(title, inner, plain, bodyClass, bodyStyle) {
  return '<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8">'
    + '<meta name="viewport" content="width=device-width, initial-scale=1.0">'
    + '<title>' + esc(title) + (plain ? '' : (title === '登录' ? ' - ' + esc(opt('title', '朋友圈')) : ' - 后台')) + '</title>'
    + '<link rel="icon" href="' + esc(siteLogo()) + '">'
    + '<script>(function(){try{var t=localStorage.getItem("fc_admin_theme");if(t!=="light"&&t!=="dark"){t=window.matchMedia&&window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";}document.documentElement.setAttribute("data-theme",t);}catch(e){}})();</script><style>'
    + '*{box-sizing:border-box}[hidden]{display:none!important}'
    + 'body{margin:0;min-height:100vh;overflow-x:hidden;color:#111827;font:14px/1.65 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Helvetica Neue","PingFang SC","Microsoft YaHei",sans-serif;background:#f5f7fb;background-image:radial-gradient(900px 420px at 8% -8%,#e7edff 0,transparent 60%),radial-gradient(760px 380px at 100% 0,#f3e9ff 0,transparent 55%)}'
    + 'body.login-page{background-attachment:fixed;background-size:cover;background-position:center;background-repeat:no-repeat}'
    + 'body.login-page.has-bg{background-image:linear-gradient(rgba(245,247,251,.7),rgba(245,247,251,.82)),var(--fc-login-bg)}'
    + 'html[data-theme=dark] body.login-page.has-bg{background-image:linear-gradient(rgba(8,12,18,.78),rgba(8,12,18,.87)),var(--fc-login-bg)}'
    + 'a{color:#4f6ef7;text-decoration:none;transition:color .18s}a:hover{color:#3352e0;text-decoration:none}'
    + '.wrap{max-width:1040px;margin:0 auto;padding:26px 18px 72px}'
    + '.top{position:sticky;top:12px;z-index:30;display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap;margin-bottom:22px;padding:12px 18px;background:rgba(255,255,255,.86);backdrop-filter:blur(14px);border:1px solid rgba(226,230,238,.9);border-radius:18px;box-shadow:0 10px 30px rgba(17,24,39,.06)}'
    + '.top h1{display:flex;align-items:center;gap:10px;font-size:17px;letter-spacing:.2px;margin:0}'
    + '.top h1 img.top-logo{width:28px;height:28px;border-radius:9px;object-fit:contain;box-shadow:0 6px 16px rgba(17,24,39,.16)}'
    + '.top nav{display:flex;align-items:center;gap:2px;flex-wrap:wrap}'
    + '.top nav a{padding:6px 11px;border-radius:999px;color:#4b5563;font-size:13px}'
    + '.top nav a:hover{background:#eef2ff;color:#3352e0;text-decoration:none}'
    + '.top .who{display:inline-flex;align-items:center;gap:6px;margin:0 4px;padding:4px 10px;border-radius:999px;background:#f1f4ff;color:#3b4a7a;font-size:12.5px;font-weight:600}'
    + '.top .who em{font-style:normal;padding:1px 6px;border-radius:999px;background:linear-gradient(135deg,#4f6ef7,#8b5cf6);color:#fff;font-size:10.5px;letter-spacing:.3px}'
    + '.card{background:#fff;border:1px solid #eef0f5;border-radius:18px;padding:22px;box-shadow:0 12px 34px rgba(17,24,39,.06);margin-bottom:18px}'
    + '.card h2{font-size:16px;margin:0 0 16px}'
    + '.card-head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:16px}.card-head h2{margin:0}'
    + 'table{width:100%;border-collapse:collapse}td,th{text-align:left;padding:11px 10px;border-bottom:1px solid #f0f2f6;vertical-align:middle}'
    + 'tr:last-child td{border-bottom:0}tbody tr{transition:background .15s}tbody tr:hover{background:#fafbff}'
    + 'th{color:#6b7280;font-weight:600;font-size:12px;letter-spacing:.4px;text-transform:uppercase}'
    + '.table-wrap{max-width:100%;overflow-x:auto;-webkit-overflow-scrolling:touch}'
    + 'label{display:block;margin-bottom:13px;font-size:13px;color:#4b5563;font-weight:500}'
    + 'input[type=text],input[type=password],input[type=email],textarea,select{width:100%;margin-top:6px;padding:10px 12px;border:1px solid #dfe3ea;border-radius:10px;font:inherit;background:#fff;color:#111827;transition:border-color .18s,box-shadow .18s}'
    + 'input:focus,textarea:focus,select:focus{outline:none;border-color:#7c93f8;box-shadow:0 0 0 3px rgba(79,110,247,.14)}'
    + 'textarea{resize:vertical;min-height:110px}'
    + '.row{display:flex;gap:16px;flex-wrap:wrap}.row>label{flex:1;min-width:220px}'
    + '.md-editor{margin-top:5px;border:1px solid #dfe3ea;border-radius:12px;background:#fff}'
    + '.collect-panel{margin-top:14px;padding:12px;border:1px solid #e5e7eb;border-radius:10px;background:#fafbff}'
    + '.fc-collect-item{padding:8px;border-bottom:1px solid #eef0f5;cursor:pointer}'
    + '.fc-collect-item:hover{background:#f2f5ff}'
    + '.md-editor:focus-within{border-color:#7c93f8;box-shadow:0 0 0 3px rgba(79,110,247,.14)}'
    + '.md-bar{display:flex;align-items:center;flex-wrap:wrap;gap:2px;padding:5px 6px;background:#f7f8fa;border-bottom:1px solid #e5e7eb;border-radius:7px 7px 0 0}'
    + '.md-bar button{display:inline-flex;align-items:center;justify-content:center;min-width:28px;height:28px;padding:0 6px;border:0;border-radius:6px;background:transparent;color:#1f2329;cursor:pointer;font:inherit;font-size:12px;line-height:1}'
    + '.md-bar button:hover{background:#e9ebef}'
    + '.md-bar button:active{background:#dcdfe4}'
    + '.md-bar svg{width:16px;height:16px}'
    + '.md-bar .md-chev{width:10px;height:10px;margin-left:2px}'
    + '.md-sep{width:1px;height:18px;margin:0 4px;background:#e1e4e8}'
    + '.md-drop{position:relative;display:inline-flex}'
    + '.md-menu{display:none;position:absolute;top:32px;left:0;z-index:20;min-width:132px;padding:4px;background:#fff;border:1px solid #e5e7eb;border-radius:8px;box-shadow:0 8px 24px rgba(0,0,0,.12)}'
    + '.md-menu.open{display:block}'
    + '.md-menu button{display:flex;justify-content:flex-start;width:100%;height:auto;padding:6px 10px;font-size:13px;border-radius:6px}'
    + '.md-emoji{display:none;position:absolute;top:32px;right:0;z-index:20;width:340px;max-width:calc(100vw - 16px);max-height:320px;overflow:auto;padding:8px;background:#fff;border:1px solid #e5e7eb;border-radius:8px;box-shadow:0 8px 24px rgba(0,0,0,.12)}'
    + '.md-emoji.open{display:block}'
    /* 手机端：表情面板改为底部固定浮层，避免溢出屏幕 */
    + '@media (max-width:640px){.md-emoji{position:fixed;left:8px;right:8px;bottom:8px;top:auto;width:auto;max-width:none;max-height:52vh;z-index:60}}'
    + '.md-owo-tabs{display:flex;flex-wrap:wrap;gap:4px;margin-bottom:6px}'
    + '.md-owo-tabs button{height:24px;min-width:0;padding:0 8px;font-size:12px;border-radius:12px;background:#f2f3f5;justify-content:center}'
    + '.md-owo-tabs button.active{background:#e3edff;color:#3370ff}'
    + '.md-owo-page{display:none;grid-template-columns:repeat(8,1fr);gap:4px}'
    + '.md-owo-page.active{display:grid}'
    + '.md-owo-page button{height:40px;min-width:0;padding:0;justify-content:center}'
    + '.md-owo-page img{width:32px;height:32px;object-fit:contain;vertical-align:middle}'
    + '.md-owo-msg{padding:14px 4px;text-align:center;color:#8a8f99;font-size:12px}'
    + '.md-editor textarea{width:100%;margin:0;padding:12px;border:0;border-radius:0 0 7px 7px;outline:none;resize:vertical;background:transparent;min-height:320px;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:13px}'
    + '.btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;padding:9px 18px;border:0;border-radius:10px;background:linear-gradient(135deg,#4f6ef7,#6d5cff);color:#fff;cursor:pointer;font:inherit;font-weight:600;font-size:13.5px;box-shadow:0 8px 18px rgba(79,110,247,.24);transition:transform .15s,box-shadow .15s,background .15s}'
    + '.btn:hover{background:linear-gradient(135deg,#4361e8,#5d4bf0);box-shadow:0 10px 22px rgba(79,110,247,.32);text-decoration:none;color:#fff}'
    + '.btn:active{transform:translateY(1px)}'
    + '.btn.gray{background:#eef0f5;color:#374151;box-shadow:none}.btn.gray:hover{background:#e3e7ef;color:#111827}'
    + '.btn.danger{background:linear-gradient(135deg,#f5555f,#e03b45);box-shadow:0 8px 18px rgba(239,68,68,.22)}'
    + '.btn.danger:hover{background:linear-gradient(135deg,#e9444e,#cf2f39)}'
    + '.btn.block{width:100%}'
    + '.msg{padding:11px 14px;border-radius:12px;margin-bottom:16px;font-size:13px;border:1px solid transparent}'
    + '.msg.err{background:#fef2f2;color:#b91c1c;border-color:#fee2e2}.msg.ok{background:#f0fdf4;color:#15803d;border-color:#dcfce7}'
    + '.muted{color:#8a90a0;font-size:12px}'
    + '.login{max-width:420px;margin:7vh auto;padding:28px}'
    + '.login-brand{text-align:center;margin-bottom:18px}'
    + '.login-logo{display:block;width:52px;height:52px;margin:0 auto 12px;object-fit:contain}'
    + '.login-brand h2{margin:0 0 4px;font-size:19px}'
    + '.login-tabs{display:flex;gap:6px;padding:4px;margin-bottom:18px;background:#f2f4f9;border-radius:12px}'
    + '.login-tabs button{flex:1;padding:8px 0;border:0;border-radius:9px;background:transparent;color:#6b7280;font:inherit;font-weight:600;cursor:pointer;transition:.18s}'
    + '.login-tabs button.active{background:#fff;color:#3352e0;box-shadow:0 4px 12px rgba(17,24,39,.08)}'
    + '.badge{display:inline-flex;align-items:center;padding:3px 10px;border-radius:999px;background:#f1f3f7;color:#6b7280;font-size:12px;font-weight:600}'
    + '.badge-admin{background:linear-gradient(135deg,#eef2ff,#f5ecff);color:#4f46e5}'
    + '.kv{display:flex;align-items:center;justify-content:space-between;padding:9px 0;border-bottom:1px dashed #eef0f5;font-size:13px;color:#6b7280}.kv strong{color:#111827;font-weight:600}'
    + '@media (max-width:640px){.wrap{padding:16px 12px 60px}.top{position:static;padding:12px 14px;border-radius:16px}.card{padding:16px;border-radius:16px}td,th{padding:9px 6px;font-size:12.5px}.top .who{display:none}.table-wrap table{min-width:560px}body.login-page{background-attachment:scroll}}'
    /* 明暗主题切换按钮 */
    + '.theme-toggle{display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;padding:0;margin-left:6px;border:1px solid #e2e6ee;border-radius:999px;background:#fff;color:#4b5563;cursor:pointer;transition:.18s}'
    + '.theme-toggle:hover{background:#eef2ff;color:#3352e0}'
    + '.theme-toggle svg{width:15px;height:15px}'
    + '.theme-toggle .sun{display:none}'
    /* 暗色主题 */
    + 'html[data-theme=dark]{color-scheme:dark}'
    + 'html[data-theme=dark] body{color:#e6e9ef;background:#0b0f16;background-image:radial-gradient(900px 420px at 8% -8%,#16213f 0,transparent 60%),radial-gradient(760px 380px at 100% 0,#241a3f 0,transparent 55%)}'
    + 'html[data-theme=dark] a{color:#8ba4ff}html[data-theme=dark] a:hover{color:#a9bcff}'
    + 'html[data-theme=dark] .top{background:rgba(22,27,36,.86);border-color:#242b38;box-shadow:0 10px 30px rgba(0,0,0,.35)}'
    + 'html[data-theme=dark] .top nav a{color:#b6bdc9}html[data-theme=dark] .top nav a:hover{background:#1c2432;color:#c7d2ff}'
    + 'html[data-theme=dark] .top .who{background:#1a2230;color:#aab4c6}'
    + 'html[data-theme=dark] .theme-toggle{background:#161e2a;border-color:#2a3342;color:#c3cad6}'
    + 'html[data-theme=dark] .theme-toggle:hover{background:#1e2735;color:#c7d2ff}'
    + 'html[data-theme=dark] .theme-toggle .sun{display:block}html[data-theme=dark] .theme-toggle .moon{display:none}'
    + 'html[data-theme=dark] .card{background:#121822;border-color:#202836;box-shadow:0 12px 34px rgba(0,0,0,.38)}'
    + 'html[data-theme=dark] td,th{border-bottom-color:#1f2632}html[data-theme=dark] tbody tr:hover{background:#161d29}'
    + 'html[data-theme=dark] th{color:#93a0b3}html[data-theme=dark] label{color:#a7b0bf}'
    + 'html[data-theme=dark] input[type=text],html[data-theme=dark] input[type=password],html[data-theme=dark] input[type=email],html[data-theme=dark] textarea,html[data-theme=dark] select{background:#0e141c;border-color:#283040;color:#e6e9ef}'
    + 'html[data-theme=dark] input::placeholder,html[data-theme=dark] textarea::placeholder{color:#5f6b7d}'
    + 'html[data-theme=dark] .md-editor{background:#0e141c;border-color:#283040}'
    + 'html[data-theme=dark] .collect-panel{background:#0e141c;border-color:#283040}'
    + 'html[data-theme=dark] .fc-collect-item{border-bottom-color:#1f2632}'
    + 'html[data-theme=dark] .fc-collect-item:hover{background:#161d29}'
    + 'html[data-theme=dark] .md-bar{background:#151c26;border-bottom-color:#283040}'
    + 'html[data-theme=dark] .md-bar button{color:#c3cad6}'
    + 'html[data-theme=dark] .md-bar button:hover{background:#1e2735}html[data-theme=dark] .md-bar button:active{background:#26303f}'
    + 'html[data-theme=dark] .md-sep{background:#2a3342}'
    + 'html[data-theme=dark] .md-menu,html[data-theme=dark] .md-emoji{background:#141b25;border-color:#283040;box-shadow:0 12px 30px rgba(0,0,0,.5)}'
    + 'html[data-theme=dark] .md-owo-tabs button{background:#1c2431;color:#b7c0ce}'
    + 'html[data-theme=dark] .md-owo-tabs button.active{background:#233258;color:#a9bcff}'
    + 'html[data-theme=dark] .btn.gray{background:#1c2431;color:#c7ced9}html[data-theme=dark] .btn.gray:hover{background:#25303f;color:#fff}'
    + 'html[data-theme=dark] .msg.err{background:#2a1416;color:#fca5a5;border-color:#3b1d21}html[data-theme=dark] .msg.ok{background:#10231a;color:#86efac;border-color:#173a28}'
    + 'html[data-theme=dark] .muted{color:#8b97a8}'
    + 'html[data-theme=dark] .login-tabs{background:#161e2a}html[data-theme=dark] .login-tabs button{color:#9aa5b5}'
    + 'html[data-theme=dark] .login-tabs button.active{background:#232e40;color:#c7d2ff;box-shadow:0 4px 12px rgba(0,0,0,.3)}'
    + 'html[data-theme=dark] .badge{background:#1c2431;color:#a7b0bf}html[data-theme=dark] .badge-admin{background:linear-gradient(135deg,#1e2749,#2a1f45);color:#a5b4fc}'
    + 'html[data-theme=dark] .kv{border-bottom-color:#1f2632;color:#8b97a8}html[data-theme=dark] .kv strong{color:#e6e9ef}'
    + '</style></head><body' + (bodyClass ? ' class="' + bodyClass + '"' : '') + (bodyStyle ? ' style="' + bodyStyle + '"' : '') + '><div class="wrap">' + inner + '</div>'
    + '<script>(function(){var b=document.getElementById("fcThemeBtn");if(!b)return;b.addEventListener("click",function(){var t=document.documentElement.getAttribute("data-theme")==="dark"?"light":"dark";document.documentElement.setAttribute("data-theme",t);try{localStorage.setItem("fc_admin_theme",t);}catch(e){}});})();</script>'
    + '<script>(function(){function showErr(f,msg){var p=f.parentNode,box=p.querySelector(".fc-ajax-msg");if(!box){box=document.createElement("div");box.className="msg err fc-ajax-msg";p.insertBefore(box,f);}var olds=p.querySelectorAll(".msg.err");for(var i=0;i<olds.length;i++){if(olds[i]!==box)olds[i].style.display="none";}box.textContent=msg;box.style.display="";}'
    + 'function bind(id){var f=document.getElementById(id);if(!f||f.getAttribute("data-ajax")==="1")return;f.setAttribute("data-ajax","1");f.setAttribute("autocomplete","off");'
    + 'try{var nav=performance.getEntriesByType&&performance.getEntriesByType("navigation")[0];if(nav&&nav.type==="reload")f.reset();}catch(x){}'
    + 'f.addEventListener("submit",function(ev){ev.preventDefault();if(f.getAttribute("data-busy")==="1")return;'
    + 'var btn=f.querySelector("button[type=submit]"),oldText=btn?btn.textContent:"";f.setAttribute("data-busy","1");if(btn){btn.disabled=true;btn.textContent="处理中...";}'
    + 'function done(err){f.removeAttribute("data-busy");if(btn){btn.disabled=false;btn.textContent=oldText;}if(err){var ps=f.querySelectorAll("input[type=password]");for(var i=0;i<ps.length;i++){ps[i].value="";}showErr(f,err);}}'
    + 'fetch(f.getAttribute("action"),{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams(new FormData(f)).toString(),credentials:"same-origin"})'
    + '.then(function(r){var finalPath=new URL(r.url).pathname,actionPath=new URL(f.getAttribute("action"),location.href).pathname;'
    + 'if(finalPath!==actionPath){window.location.href=r.url;return;}return r.text().then(function(html){var msg="提交失败，请检查填写内容";'
    + 'try{var d=new DOMParser().parseFromString(html,"text/html"),e=d.querySelector(".msg.err");if(e&&e.textContent.trim())msg=e.textContent.trim();}catch(x){}done(msg);});})'
    + '.catch(function(){done("网络错误，请重试");});});}'
    + '["fcInstallForm","fcLoginForm","fcRegisterForm","fcResetForm"].forEach(bind);})();</script>'
    + '</body></html>';
}

/* 邮箱验证码按钮脚本：注册、找回密码共用 */
function mailCodeScript(formId, scene) {
  return '<script>(function(){var f=document.getElementById(' + JSON.stringify(formId) + ');if(!f)return;'
    + 'var btn=f.querySelector("[data-send-code]"),msg=f.querySelector("[data-code-msg]"),capImg=f.querySelector("[data-captcha-img]"),capRefresh=f.querySelector("[data-captcha-refresh]"),busy=false,capId="",needCap=!!capImg;'
    + 'if(!btn)return;'
    + 'function tip(t,ok){if(!msg)return;msg.textContent=t||"";msg.style.color=ok?"#15803d":"#b91c1c";}'
    + 'function loadCap(){if(!capImg)return Promise.resolve();capImg.textContent="加载中...";return fetch("/admin/captcha",{cache:"no-store"}).then(function(r){return r.json();}).then(function(d){if(d&&d.id){capId=d.id;capImg.innerHTML=d.svg;}else{capId="";tip("人机验证加载失败，请刷新页面");}}).catch(function(){capId="";tip("人机验证加载失败，请刷新页面");});}'
    + 'loadCap();'
    + 'if(capRefresh)capRefresh.addEventListener("click",function(){loadCap();});'
    + 'btn.addEventListener("click",function(){if(busy)return;var m=f.querySelector("input[name=mail]"),c=f.querySelector("input[name=csrf]"),ci=f.querySelector("input[name=captcha]"),mail=m?m.value.trim():"",cap=ci?ci.value.trim():"";'
    + 'if(!mail){tip("请先填写邮箱");return;}'
    + 'if(needCap&&!capId){tip("人机验证未加载，请点击换一张");return;}'
    + 'if(needCap&&!cap){tip("请填写图中的人机验证码");if(ci)ci.focus();return;}'
    + 'busy=true;btn.disabled=true;tip("正在发送...",true);'
    + 'fetch("/admin/mail-code",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:"scene=' + scene + '&mail="+encodeURIComponent(mail)+"&captchaId="+encodeURIComponent(capId)+"&captcha="+encodeURIComponent(cap)+"&csrf="+encodeURIComponent(c?c.value:"")})'
    + '.then(function(r){return r.json();}).then(function(d){busy=false;if(ci)ci.value="";'
    + 'if(d&&d.ok){tip(d.message||"验证码已发送",true);var n=60;btn.textContent=n+"s";var t=setInterval(function(){n--;if(n<=0){clearInterval(t);btn.disabled=false;btn.textContent="获取验证码";}else{btn.textContent=n+"s";}},1000);}'
    + 'else{btn.disabled=false;tip(d&&d.error?d.error:"发送失败");}capId="";loadCap();})'
    + '.catch(function(){busy=false;btn.disabled=false;tip("网络错误，请重试");capId="";loadCap();});'
    + '});})();</script>';
}

module.exports = {
  adminShell,
  mailCodeScript
};

},
"src/routes/tools.js": function (module, exports, require) {
'use strict';

const { csrf } = require('../auth');
const { biliBvid } = require('../bili');
const { jsonSend, readBody } = require('../http');
const { resolve: resolveMeting } = require('../meting');
const { validServer } = require('../metingApi');
const { buildM3u8, detectLinkType, douyinVideoId, extractFirstUrl, m3u8PathEncode, publicOrigin } = require('../parse');
const { safeEqual } = require('../utils');

async function handleToolParse(req, res) {
  let body;
  try { body = await readBody(req); } catch (e) { jsonSend(res, 400, { error: '请求无效' }); return; }
  if (!safeEqual(body.get('csrf') || '', csrf())) {
    jsonSend(res, 403, { error: '页面已过期，请刷新后重试' });
    return;
  }
  const text = String(body.get('text') || '').trim();
  const music = resolveMeting(text);
  if (music && music.server) {
    if (!validServer(music.server)) {
      jsonSend(res, 400, { error: '本站 Meting API 暂不支持' + music.label + '（支持网易云、QQ 音乐、酷我）' });
      return;
    }
    /* 音乐解析只返回本站 API 地址，不返回短代码 */
    jsonSend(res, 200, {
      kind: music.label + (music.typeName ? ' · ' + music.typeName : ''),
      url: publicOrigin(req) + music.api
    });
    return;
  }
  const url = extractFirstUrl(text);
  if (!url) { jsonSend(res, 400, { error: '没有识别到链接' }); return; }
  const kind = detectLinkType(url);
  if (!kind) { jsonSend(res, 400, { error: '暂不支持该链接（支持 B 站、抖音、m3u8 与主流音乐平台）' }); return; }

  try {
    if (kind === 'bilibili') {
      const info = await biliBvid(url);
      if (info.error) { jsonSend(res, 400, { error: info.error }); return; }
      /* 解析结果返回 /b/BVxxxx 短链，打开该链接返回 { videoUrl, audioUrl, mpdUrl } */
      jsonSend(res, 200, { kind: 'B站', url: publicOrigin(req) + '/b/' + encodeURIComponent(info.bvid) });
      return;
    }
    if (kind === 'douyin') {
      const vid = await douyinVideoId(url);
      if (!vid) { jsonSend(res, 502, { error: '解析失败：未取到视频信息，可能被风控或 Cookie 失效' }); return; }
      jsonSend(res, 200, { kind: '抖音', url: 'https://aweme.snssdk.com/aweme/v1/play/?video_id=' + vid + '&ratio=1080p&line=0' });
      return;
    }
    const processed = await buildM3u8(url);
    if (!processed) { jsonSend(res, 502, { error: 'm3u8 处理失败' }); return; }
    jsonSend(res, 200, { kind: 'm3u8', url: publicOrigin(req) + '/hls/' + m3u8PathEncode(url) });
  } catch (e) {
    jsonSend(res, 502, { error: '解析失败：' + (e && e.message ? e.message : '网络错误') });
  }
}

module.exports = {
  handleToolParse
};

},
"src/static.js": function (module, exports, require) {
'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { PUBLIC } = require('./config');
const { send } = require('./http');

const MIME = {
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.map': 'application/json; charset=utf-8'
};

const ROOT_FILES = ['/style.css', '/app.js', '/OwO.json'];

function serveStatic(req, res, pathname) {
  let rel = null;
  if (ROOT_FILES.indexOf(pathname) !== -1) rel = pathname.slice(1);
  else if (pathname.indexOf('/assets/') === 0) rel = pathname.slice(1);
  else if (pathname.indexOf('/img/') === 0) rel = pathname.slice(1);
  if (!rel) return false;

  const file = path.normalize(path.join(PUBLIC, rel));
  const relFile = path.relative(PUBLIC, file);
  if (!relFile || relFile === '..' || relFile.startsWith('..' + path.sep) || path.isAbsolute(relFile)) {
    send(res, 403, 'Forbidden'); return true;
  }
  fs.readFile(file, function (err, buf) {
    if (err) { send(res, 404, 'Not Found'); return; }
    const ext = path.extname(file).toLowerCase();
    const etag = '"' + crypto.createHash('sha1').update(buf).digest('hex').slice(0, 24) + '"';
    const headers = {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': 'public, max-age=86400',
      'ETag': etag
    };
    if (req && req.headers && req.headers['if-none-match'] === etag) {
      res.writeHead(304, { 'ETag': etag, 'Cache-Control': headers['Cache-Control'] });
      res.end();
      return;
    }
    send(res, 200, buf, headers);
  });
  return true;
}

module.exports = {
  MIME,
  ROOT_FILES,
  serveStatic
};

},
"src/voter.js": function (module, exports, require) {
'use strict';

/* 点赞身份：登录用户用 uid，匿名访客用服务端签发的随机 token（HttpOnly）。
   与前端 fc-liked cookie 不同，这里的 token 不可被脚本修改。 */

const crypto = require('node:crypto');
const { parseCookies } = require('./http');
const { currentUser } = require('./auth');

const COOKIE = 'fc_voter';

function setCookie(res, value) {
  if (!res || res.headersSent || typeof res.setHeader !== 'function') return;
  const prev = typeof res.getHeader === 'function' ? res.getHeader('Set-Cookie') : null;
  const line = COOKIE + '=' + value + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000';
  if (!prev) { res.setHeader('Set-Cookie', line); return; }
  const list = Array.isArray(prev) ? prev.slice() : [String(prev)];
  list.push(line);
  res.setHeader('Set-Cookie', list);
}

function voterId(req, res) {
  const me = currentUser(req);
  if (me) return 'u:' + me.uid;
  const raw = parseCookies(req)[COOKIE] || '';
  if (/^[0-9a-f]{32}$/.test(raw)) return 'v:' + raw;
  const token = crypto.randomBytes(16).toString('hex');
  setCookie(res, token);
  return 'v:' + token;
}

module.exports = {
  voterId
};

},
"src/views/admin/pages.js": function (module, exports, require) {
'use strict';

const os = require('node:os');
const { canManagePost, commentBack, csrfInput, isSuper } = require('../../auth');
const { biliCookie } = require('../../bili');
const { BUILD, PORT } = require('../../config');
const { CDN_DEFAULTS, normalizeFlavor, normalizeSource } = require('../../libCdn');
const { opt, siteLogo } = require('../../site');
const { state } = require('../../state');
const { getStorage, getStorageNote, getStorageReady, storageFromEnv } = require('../../storage/index');
const { esc, fmtDate } = require('../../utils');
const { adminShell } = require('./shell');

/* 编辑器音乐按钮：下拉选择两种插入格式，均对应 src/media.js 已支持的 [Music] 短代码。
   选中文本时按格式自动填入地址或平台标识；url 由渲染层判断是 Meting 链接还是普通音频地址。 */
const MUSIC_INSERT_JS = `
function insertMusic(k) {
  var s = ta.selectionStart, e = ta.selectionEnd, v = ta.value;
  var sel = v.slice(s, e).trim();
  var usable = /^https?:\\/\\//i.test(sel) || /^(netease|tencent|kuwo|baidu|xiami)[\\/:]/i.test(sel);
  if (k === 'meting') {
    var mid = usable ? sel.replace(/"/g, '%22') : '';
    insert('[Music]' + mid + '[/Music]', 7 + mid.length);
    return;
  }
  if (usable) { insert('[Music url="' + sel.replace(/"/g, '%22') + '" title="" author="" pic=""]'); return; }
  var tpl = '[Music url="" title="" author="" pic=""]';
  insert(tpl, tpl.indexOf('url="') + 5);
}
`;

function adminTop(user) {
  const superAdmin = isSuper(user);
  const name = user ? (user.nickname || user.username) : '';
  return '<div class="top"><h1><img class="top-logo" src="' + esc(siteLogo()) + '" alt="Logo">' + esc(opt('title', 'FriendCircle')) + ' · 后台</h1>'
    + '<nav>'
    + '<a href="/admin/new">写动态</a>'
    + '<a href="/admin/posts">' + (superAdmin ? '动态列表' : '我的动态') + '</a>'
    + '<a href="/admin/comments">评论管理</a>'
    + (superAdmin ? '<a href="/admin/users">用户管理</a>' : '')
    + (superAdmin ? '<a href="/admin/settings">站点设置</a>' : '')
    + '<a href="/admin/account">账号设置</a>'
    + '<a href="/tools" target="_blank" rel="noopener">解析工具</a>'
    + '<a href="/" target="_blank" rel="noopener">查看站点</a>'
    + '<span class="who">' + esc(name) + (superAdmin ? '<em>管理员</em>' : '') + '</span>'
    + '<button class="theme-toggle" id="fcThemeBtn" type="button" title="切换明暗主题" aria-label="切换明暗主题">'
    + '<svg class="moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>'
    + '<svg class="sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>'
    + '</button>'
    + '<a href="/admin/logout">退出</a>'
    + '</nav></div>';
}

function adminCommentsPage(notice, user, params) {
  const superAdmin = isSuper(user);
  /* 一次性建立动态索引，避免每条评论都遍历动态列表 */
  const postMap = new Map();
  state.posts.forEach(function (p) { postMap.set(p.cid, p); });
  const all = state.comments.filter(function (c) {
    if (superAdmin) return true;
    return canManagePost(user, postMap.get(c.cid));
  });
  const statusParam = params ? String(params.get('status') || '') : '';
  const statusFilter = statusParam === 'approved' || statusParam === 'pending' ? statusParam : 'all';
  const list = statusFilter === 'all'
    ? all.slice()
    : all.filter(function (c) { return c.status === statusFilter; });
  list.sort(function (a, b) { return b.created - a.created; });

  const pageSize = 20;
  const totalPages = Math.max(1, Math.ceil(list.length / pageSize));
  let page = Math.max(1, parseInt(params && params.get('page'), 10) || 1);
  if (page > totalPages) page = totalPages;
  const slice = list.slice((page - 1) * pageSize, page * pageSize);

  const counts = { all: all.length, approved: 0, pending: 0 };
  all.forEach(function (c) { if (c.status === 'approved') counts.approved++; else counts.pending++; });

  const pageUrl = function (n) {
    const q = [];
    if (statusFilter !== 'all') q.push('status=' + statusFilter);
    if (n > 1) q.push('page=' + n);
    return '/admin/comments' + (q.length ? '?' + q.join('&') : '');
  };
  const back = pageUrl(page);

  let rows = '';
  slice.forEach(function (c) {
    const post = postMap.get(c.cid);
    const ownerUser = post ? state.users.find(function (u) { return Number(u.uid) === Number(post.uid); }) : null;
    const postCell = post
      ? '<a href="/post/' + c.cid + '/" target="_blank">' + esc(post.title) + '</a>'
        + (superAdmin ? '<div class="muted">作者：' + esc(ownerUser ? (ownerUser.nickname || ownerUser.username) : '—') + '</div>' : '')
      : '<span class="muted">动态已删除</span>';
    const text = c.text.length > 140 ? c.text.slice(0, 140) + '…' : c.text;
    const approved = c.status === 'approved';
    rows += '<tr><td><strong>' + esc(c.author) + '</strong><div class="muted">' + esc(c.mail || '') + '</div></td>'
      + '<td>' + esc(text) + (c.parent ? '<div class="muted">回复 #' + c.parent + '</div>' : '') + '</td>'
      + '<td class="muted">' + postCell + '</td>'
      + '<td class="muted">' + fmtDate(c.created) + '</td>'
      + '<td class="muted">' + (approved ? '已显示' : '已隐藏') + '</td>'
      + '<td style="text-align:right;white-space:nowrap">'
      + '<a class="btn gray" href="/admin/comment-edit/' + c.coid + '?back=' + encodeURIComponent(back) + '">编辑</a> '
      + '<form method="post" action="/admin/comment-status" style="display:inline">'
      + csrfInput() + '<input type="hidden" name="coid" value="' + c.coid + '">'
      + '<input type="hidden" name="back" value="' + esc(back) + '">'
      + '<input type="hidden" name="status" value="' + (approved ? 'pending' : 'approved') + '">'
      + '<button class="btn gray" type="submit">' + (approved ? '隐藏' : '显示') + '</button></form> '
      + '<form method="post" action="/admin/comment-delete" style="display:inline" onsubmit="return confirm(\'确定删除这条评论？\')">'
      + csrfInput() + '<input type="hidden" name="coid" value="' + c.coid + '">'
      + '<input type="hidden" name="back" value="' + esc(back) + '">'
      + '<button class="btn danger" type="submit">删除</button></form></td></tr>';
  });
  if (!rows) rows = '<tr><td colspan="6" class="muted">' + (statusFilter === 'all' ? '还没有评论' : '该筛选下还没有评论') + '</td></tr>';

  let pager = '';
  if (totalPages > 1) {
    pager = '<div style="display:flex;gap:10px;align-items:center;justify-content:flex-end;margin-top:14px">'
      + (page > 1
        ? '<a class="btn gray" href="' + pageUrl(page - 1) + '">上一页</a>'
        : '<span class="muted">上一页</span>')
      + '<span class="muted">第 ' + page + ' / ' + totalPages + ' 页</span>'
      + (page < totalPages
        ? '<a class="btn gray" href="' + pageUrl(page + 1) + '">下一页</a>'
        : '<span class="muted">下一页</span>')
      + '</div>';
  }

  let html = adminTop(user);
  if (notice) html += '<div class="msg ok">' + esc(notice) + '</div>';
  html += '<div class="card"><div class="card-head"><h2>评论管理（共 ' + counts.all + ' 条）</h2></div>'
    + (superAdmin ? '' : '<p class="muted">这里只显示你的动态下收到的评论。</p>')
    + '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px">'
    + '<a class="btn' + (statusFilter === 'all' ? '' : ' gray') + '" href="/admin/comments">全部 ' + counts.all + '</a>'
    + '<a class="btn' + (statusFilter === 'approved' ? '' : ' gray') + '" href="/admin/comments?status=approved">已显示 ' + counts.approved + '</a>'
    + '<a class="btn' + (statusFilter === 'pending' ? '' : ' gray') + '" href="/admin/comments?status=pending">已隐藏 ' + counts.pending + '</a>'
    + '</div>'
    + '<div class="table-wrap"><table><thead><tr><th>评论者</th><th>内容</th><th>所属动态</th><th>时间</th><th>状态</th><th></th></tr></thead>'
    + '<tbody>' + rows + '</tbody></table></div>' + pager + '</div>';
  return adminShell('评论管理', html);
}

function adminCommentEditPage(comment, post, error, user, back) {
  const backUrl = commentBack(back);
  let html = adminTop(user);
  if (error) html += '<div class="msg err">' + esc(error) + '</div>';
  html += '<div class="card"><h2>编辑评论</h2>'
    + '<div class="kv"><span>评论者</span><strong>' + esc(comment.author || '匿名') + '</strong></div>'
    + '<div class="kv"><span>邮箱</span><strong>' + esc(comment.mail || '—') + '</strong></div>'
    + '<div class="kv"><span>所属动态</span><strong>'
    + (post ? '<a href="/post/' + post.cid + '/" target="_blank">' + esc(post.title) + '</a>' : '动态已删除')
    + '</strong></div>'
    + '<div class="kv"><span>时间</span><strong>' + fmtDate(comment.created) + '</strong></div>'
    + '<form method="post" action="/admin/comment-update" style="margin-top:16px">'
    + csrfInput()
    + '<input type="hidden" name="coid" value="' + comment.coid + '">'
    + '<input type="hidden" name="back" value="' + esc(backUrl) + '">'
    + '<label>评论内容（支持 Markdown 与表情短代码）<textarea name="text" style="min-height:160px" required>' + esc(comment.text) + '</textarea></label>'
    + '<button class="btn" type="submit">保存修改</button> <a class="btn gray" href="' + esc(backUrl) + '">返回</a>'
    + '</form></div>';
  return adminShell('编辑评论', html);
}

/* ---------- 用户管理（仅管理员） ---------- */
function adminUsersPage(error, ok, me) {
  const list = state.users.slice().sort(function (a, b) { return a.uid - b.uid; });
  let rows = '';
  list.forEach(function (u) {
    const count = state.posts.filter(function (p) { return Number(p.uid) === Number(u.uid); }).length;
    const self = Number(u.uid) === Number(me.uid);
    rows += '<tr><td><strong>' + esc(u.nickname || u.username) + '</strong><div class="muted">' + esc(u.username) + '</div></td>'
      + '<td class="muted">' + esc(u.mail || '—') + '</td>'
      + '<td><span class="badge' + (u.role === 'admin' ? ' badge-admin' : '') + '">' + (u.role === 'admin' ? '管理员' : '普通账号') + '</span></td>'
      + '<td class="muted">' + count + '</td>'
      + '<td class="muted">' + fmtDate(u.created) + '</td>'
      + '<td style="text-align:right;white-space:nowrap">'
      + '<a class="btn gray" href="/admin/user-edit/' + u.uid + '">编辑</a> '
      + (self
        ? '<span class="muted">当前账号</span>'
        : '<form method="post" action="/admin/user-delete" style="display:inline" onsubmit="return confirm(\'确定删除该账号及其全部动态与评论？此操作不可恢复\')">'
          + csrfInput() + '<input type="hidden" name="uid" value="' + u.uid + '">'
          + '<button class="btn danger" type="submit">删除</button></form>')
      + '</td></tr>';
  });
  if (!rows) rows = '<tr><td colspan="6" class="muted">还没有账号</td></tr>';

  let html = adminTop(me);
  if (error) html += '<div class="msg err">' + esc(error) + '</div>';
  if (ok) html += '<div class="msg ok">' + esc(ok) + '</div>';
  html += '<div class="card"><h2>用户管理（' + list.length + '）</h2>'
    + '<p class="muted">管理员可管理全部内容；普通账号只能管理自己的动态和其下评论。删除账号会一并删除其动态与相关评论。</p>'
    + '<div class="table-wrap"><table><thead><tr><th>账号</th><th>邮箱</th><th>角色</th><th>动态</th><th>注册时间</th><th></th></tr></thead>'
    + '<tbody>' + rows + '</tbody></table></div></div>';
  return adminShell('用户管理', html);
}

function adminUserEditPage(target, error, me) {
  const self = Number(target.uid) === Number(me.uid);
  const count = state.posts.filter(function (p) { return Number(p.uid) === Number(target.uid); }).length;
  let html = adminTop(me);
  if (error) html += '<div class="msg err">' + esc(error) + '</div>';
  html += '<div class="card"><h2>编辑账号</h2>'
    + '<div class="kv"><span>账号</span><strong>' + esc(target.username) + '</strong></div>'
    + '<div class="kv"><span>动态数</span><strong>' + count + ' 条</strong></div>'
    + '<div class="kv"><span>注册时间</span><strong>' + fmtDate(target.created) + '</strong></div>'
    + '<form method="post" action="/admin/user-update" style="margin-top:16px">'
    + csrfInput()
    + '<input type="hidden" name="uid" value="' + target.uid + '">'
    + '<div class="row"><label>昵称<input type="text" name="nickname" value="' + esc(target.nickname || '') + '" required></label>'
    + '<label>邮箱<input type="email" name="mail" value="' + esc(target.mail || '') + '" placeholder="用于 Gravatar 头像"></label></div>'
    + '<label>角色'
    + (self
      ? '<input type="text" value="管理员（当前账号不可修改）" disabled>'
      : '<select name="role"><option value="user"' + (target.role === 'admin' ? '' : ' selected') + '>普通账号</option>'
        + '<option value="admin"' + (target.role === 'admin' ? ' selected' : '') + '>管理员</option></select>')
    + '</label>'
    + '<label>重置密码（留空则不修改）<input type="password" name="password" placeholder="至少 8 位" autocomplete="new-password"></label>'
    + '<button class="btn" type="submit">保存</button> <a class="btn gray" href="/admin/users">返回</a>'
    + '</form></div>';
  return adminShell('编辑账号', html);
}

function adminPostsPage(user) {
  const superAdmin = isSuper(user);
  const posts = state.posts.filter(function (p) {
    return superAdmin || Number(p.uid) === Number(user.uid);
  }).sort(function (a, b) { return b.created - a.created; });
  /* 一次遍历统计已显示评论数，避免每条动态都对全部评论过滤一遍 */
  const commentCounts = {};
  state.comments.forEach(function (c) {
    if (c.status === 'approved') commentCounts[c.cid] = (commentCounts[c.cid] || 0) + 1;
  });
  let rows = '';
  posts.forEach(function (p) {
    const flags = (p.hidden ? '<span class="post-flag flag-hidden">隐藏</span>' : '')
      + (p.encSalt && p.encHash ? '<span class="post-flag flag-lock">加密</span>' : '');
    rows += '<tr><td><a href="/post/' + p.cid + '/" target="_blank">' + esc(p.title) + '</a>' + flags
      + '<div class="muted">' + fmtDate(p.created) + '</div></td>'
      + (superAdmin ? '<td class="muted">' + esc(p.author || '') + '</td>' : '')
      + '<td class="muted">' + (commentCounts[p.cid] || 0) + ' 条评论 · ' + Number(state.likes[String(p.cid)] || 0) + ' 赞</td>'
      + '<td style="text-align:right;white-space:nowrap">'
      + '<a class="btn gray" href="/admin/edit/' + p.cid + '">编辑</a> '
      + '<form method="post" action="/admin/delete" style="display:inline" onsubmit="return confirm(\'确定删除这条动态？\')">'
      + csrfInput() + '<input type="hidden" name="cid" value="' + p.cid + '">'
      + '<button class="btn danger" type="submit">删除</button></form></td></tr>';
  });
  if (!rows) rows = '<tr><td colspan="' + (superAdmin ? 4 : 3) + '" class="muted">还没有动态</td></tr>';

  let html = adminTop(user);
  html += '<div class="card"><div class="card-head"><h2>' + (superAdmin ? '动态列表' : '我的动态') + '</h2>'
    + '<a class="btn" href="/admin/new">写动态</a></div>'
    + '<div class="table-wrap"><table><thead><tr><th>标题</th>' + (superAdmin ? '<th>作者</th>' : '') + '<th>数据</th><th></th></tr></thead>'
    + '<tbody>' + rows + '</tbody></table></div></div>';
  return adminShell('动态列表', html);
}

/* 当前运行环境与持久化方案：仅展示非敏感信息（不输出密码与 Token） */
function runtimeInfoCard() {
  const cfg = getStorage() || { type: 'sqlite' };
  const names = { sqlite: '本地 SQLite', mysql: 'MySQL / MariaDB', postgres: 'PostgreSQL', supabase: 'Supabase' };
  const env = storageFromEnv();
  const norm = function (c) {
    return [c.type, c.host || c.url || '', c.port || '', c.database || ''].join('|');
  };
  let origin = '默认';
  if (cfg.type !== 'sqlite') origin = (env && norm(env) === norm(cfg)) ? '环境变量' : '站点设置';
  const pad = function (n) { return String(n).padStart(2, '0'); };
  const fmtMem = function (bytes) {
    return bytes >= 1073741824
      ? (bytes / 1073741824).toFixed(1) + ' GB'
      : Math.max(1, Math.round(bytes / 1048576)) + ' MB';
  };
  const fmtUptime = function (sec) {
    const d = Math.floor(sec / 86400), h = Math.floor(sec % 86400 / 3600), m = Math.floor(sec % 3600 / 60);
    return (d ? d + ' 天 ' : '') + h + ' 小时 ' + m + ' 分钟';
  };
  const sysNames = { win32: 'Windows', linux: 'Linux', darwin: 'macOS', freebsd: 'FreeBSD' };
  const cpus = os.cpus();
  const now = new Date();
  const tz = -now.getTimezoneOffset() / 60;
  const tzStr = 'UTC' + (tz >= 0 ? '+' : '-') + pad(Math.abs(tz));
  const timeStr = now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate())
    + ' ' + pad(now.getHours()) + ':' + pad(now.getMinutes()) + ':' + pad(now.getSeconds()) + ' ' + tzStr;

  const rows = [];
  rows.push(['应用版本', BUILD]);
  /* 打包器把所有模块内联进同一 IIFE，__modules 只在 dist/server.js 中存在，与部署目录名无关 */
  rows.push(['运行模式', typeof __modules !== 'undefined' ? '打包单文件' : '源码模式']);
  rows.push(['Node.js', process.version]);
  rows.push(['操作系统', (sysNames[process.platform] || process.platform) + ' ' + process.arch]);
  rows.push(['CPU', (cpus && cpus.length ? cpus.length + ' 核' : '未知')
    + (cpus && cpus[0] && cpus[0].model ? '（' + cpus[0].model.trim() + '）' : '')]);
  rows.push(['系统内存', '总计 ' + fmtMem(os.totalmem()) + ' / 可用 ' + fmtMem(os.freemem())]);
  rows.push(['服务端口', String(PORT)]);
  rows.push(['进程 PID', String(process.pid)]);
  rows.push(['运行时长', fmtUptime(process.uptime())]);
  rows.push(['服务器时间', timeStr]);

  const storageRows = [];
  storageRows.push(['存储类型', names[cfg.type] || cfg.type]);
  storageRows.push(['配置来源', origin]);
  if (cfg.type === 'sqlite') {
    storageRows.push(['位置', 'data/data.db（服务器本地文件）']);
  } else if (cfg.type === 'supabase') {
    let host = String(cfg.url || '');
    try { host = new URL(cfg.url).host; } catch (e) { /* ignore */ }
    if (host) storageRows.push(['主机', host]);
    storageRows.push(['数据表', 'fc_meta / fc_settings / fc_users / fc_posts / fc_comments / fc_pages / fc_likes / fc_visits']);
  } else {
    storageRows.push(['主机', (cfg.host || '') + ':' + (cfg.port || (cfg.type === 'mysql' ? 3306 : 5432))]);
    storageRows.push(['数据库', cfg.database || '']);
    storageRows.push(['数据表', 'fc_meta / fc_settings / fc_users / fc_posts / fc_comments / fc_pages / fc_likes / fc_visits']);
  }
  storageRows.push(['状态', getStorageNote() || (getStorageReady() ? '正常' : '初始化中')]);

  let html = '<div class="card"><h2>运行环境信息</h2><p class="muted" style="margin:0 0 10px">当前服务运行环境与持久化方案，密码与 Token 不在此显示。</p>';
  rows.forEach(function (r) {
    html += '<p style="margin:6px 0"><span class="muted">' + esc(r[0]) + '：</span>' + esc(r[1]) + '</p>';
  });
  html += '<h3 style="margin:18px 0 8px">数据存储</h3>';
  storageRows.forEach(function (r) {
    html += '<p style="margin:6px 0"><span class="muted">' + esc(r[0]) + '：</span>' + esc(r[1]) + '</p>';
  });
  return html + '</div>';
}

function adminSettingsPage(error, ok, user) {
  const onOff = function (name, def) {
    const v = opt(name, def);
    return '<option value="1"' + (v === '1' ? ' selected' : '') + '>开启</option><option value="0"' + (v === '0' ? ' selected' : '') + '>关闭</option>';
  };
  const hasMailPass = !!String(opt('smtpPass', '') || '');
  let html = adminTop(user);
  if (error) html += '<div class="msg err">' + esc(error) + '</div>';
  if (ok) html += '<div class="msg ok">' + esc(ok === true ? '设置已保存。' : ok) + '</div>';
  html += '<div class="card"><h2>站点设置</h2><form method="post" action="/admin/settings">'
    + csrfInput()
    + '<label>背景音乐（每行：地址|歌名）<textarea name="bgm">' + esc(opt('bgm', '')) + '</textarea></label>'
    + '<label>友情链接（每行：名称|地址|头像）<textarea name="friends">' + esc(opt('friends', '')) + '</textarea></label>'
    + '<label>RSS 订阅入口<select name="rssEnabled">' + onOff('rssEnabled', '0') + '</select></label>'
    + '<div class="row"><label>封面地址（图片或视频）<input type="text" name="cover" value="' + esc(opt('cover', '')) + '"></label>'
    + '<label>封面类型<select name="coverType">'
    + ['auto', 'image', 'video'].map(function (v) {
      return '<option value="' + v + '"' + (opt('coverType', 'auto') === v ? ' selected' : '') + '>' + ({ auto: '自动识别', image: '图片', video: '视频' })[v] + '</option>';
    }).join('') + '</select></label></div>'
    + '<div class="row"><label>顶部显示方式<select name="profileMode">'
    + '<option value="admin"' + (opt('profileMode', 'admin') !== 'site' ? ' selected' : '') + '>管理员头像/昵称</option>'
    + '<option value="site"' + (opt('profileMode', 'admin') === 'site' ? ' selected' : '') + '>站点 LOGO/标题</option>'
    + '</select></label>'
    + '<label>站点 LOGO 地址<input type="text" name="logo" value="' + esc(opt('logo', '')) + '" placeholder="留空则使用默认图标，支持 PNG / SVG / WebP 等图片地址"></label></div>'
    + '<div class="row"><label>站点标题<input type="text" name="title" value="' + esc(opt('title', '')) + '"></label>'
    + '<label>个性签名<input type="text" name="signature" value="' + esc(opt('signature', '')) + '"></label></div>'
    + '<div class="row"><label>首页评论显示条数<input type="text" name="inlineComments" value="' + esc(opt('inlineComments', 5)) + '"></label>'
    + '<label>评论审核<select name="commentReview"><option value="1"' + (opt('commentReview', '1') === '1' ? ' selected' : '') + '>开启（游客评论需审核）</option><option value="0"' + (opt('commentReview', '1') === '0' ? ' selected' : '') + '>关闭（直接显示）</option></select></label>'
    + '<label>开放注册<select name="registerEnabled"><option value="1"' + (opt('registerEnabled', '0') === '1' ? ' selected' : '') + '>开启</option><option value="0"' + (opt('registerEnabled', '0') === '0' ? ' selected' : '') + '>关闭</option></select></label></div>'
    + '<div class="row"><label>暗色模式<select name="darkMode">'
    + ['auto', 'light', 'dark'].map(function (v) {
      return '<option value="' + v + '"' + (opt('darkMode', 'auto') === v ? ' selected' : '') + '>' + ({ auto: '跟随系统', light: '仅亮色', dark: '仅暗色' })[v] + '</option>';
    }).join('') + '</select></label>'
    + '<label>Gravatar 镜像<select name="avatarSource">'
    + [
      ['gravatar', 'Gravatar 官方'],
      ['cravatar', 'Cravatar'],
      ['weavatar', 'WeAvatar'],
      ['gravatarCn', 'Gravatar.CN（国内）'],
      ['sep', 'cdn.sep.cc 镜像'],
      ['qbox', '七牛云镜像'],
      ['helingqi', '和令奇镜像'],
      ['zeruns', 'zeruns.tech 镜像'],
      ['loli', 'gravatar.loli.net 镜像'],
      ['lty', 'api.lty.fun 镜像']
    ].map(function (pair) {
      return '<option value="' + pair[0] + '"' + (opt('avatarSource', 'gravatar') === pair[0] ? ' selected' : '') + '>' + pair[1] + '</option>';
    }).join('') + '</select></label></div>'
    + '<div class="row"><label>访问统计<select name="counterEnabled"><option value="1"' + (opt('counterEnabled', '0') === '1' ? ' selected' : '') + '>开启</option><option value="0"' + (opt('counterEnabled', '0') === '0' ? ' selected' : '') + '>关闭</option></select></label>'
    + '<label>统计位置<select name="counterPosition">'
    + ['bottom-right', 'bottom-left', 'top-right', 'top-left'].map(function (v) {
      return '<option value="' + v + '"' + (opt('counterPosition', 'bottom-right') === v ? ' selected' : '') + '>' + v + '</option>';
    }).join('') + '</select></label>'
    + '<label>自动刷新（秒，0 关闭）<input type="text" name="counterRefresh" value="' + esc(opt('counterRefresh', 0)) + '"></label></div>'
    + '<label>登录页背景图片（URL，留空则不加载）<input type="text" name="loginBg" value="' + esc(opt('loginBg', '')) + '" placeholder="/assets/img/background-image.webp 或 https://..."></label>'
    + '<button class="btn" type="submit">保存站点设置</button></form></div>';

  const libSource = normalizeSource(opt('libSource', 'jsdelivr'));
  const libFlavor = normalizeFlavor(opt('libCdnFlavor', 'jsdelivr'));
  html += '<div class="card"><h2>前端库来源</h2><form method="post" action="/admin/settings">'
    + csrfInput()
    + '<p class="muted" style="margin:0 0 12px">控制 APlayer、ArtPlayer、Prism、md5、hls.js、dash.js 等前端库从何处加载。默认 jsDelivr，也可切换 cdnjs、本地或自定义 CDN；本地读取 /assets/lib/ 下的文件。</p>'
    + '<label>加载方式<select id="fcLibSource" name="libSource">'
    + [
      ['jsdelivr', 'jsDelivr（默认）'],
      ['cdnjs', 'cdnjs'],
      ['local', '本地（/assets/lib/）'],
      ['custom', '自定义 CDN']
    ].map(function (pair) {
      return '<option value="' + pair[0] + '"' + (libSource === pair[0] ? ' selected' : '') + '>' + pair[1] + '</option>';
    }).join('') + '</select></label>'
    + '<div id="fcLibCustom"' + (libSource === 'custom' ? '' : ' hidden') + '>'
    + '<div class="row"><label>路径格式<select id="fcLibFlavor" name="libCdnFlavor">'
    + [
      ['jsdelivr', 'jsDelivr（npm 包路径）'],
      ['cdnjs', 'cdnjs（/ajax/libs 路径）']
    ].map(function (pair) {
      return '<option value="' + pair[0] + '"' + (libFlavor === pair[0] ? ' selected' : '') + '>' + pair[1] + '</option>';
    }).join('') + '</select></label>'
    + '<label>自定义根地址<input type="text" name="libCdnBase" value="' + esc(opt('libCdnBase', '')) + '" placeholder="' + esc(CDN_DEFAULTS[libFlavor]) + '"></label></div>'
    + '<p class="muted" style="margin:-4px 0 12px">根地址不含末尾 /，留空则使用所选格式的默认地址。</p>'
    + '</div>'
    + '<button class="btn" type="submit">保存前端库设置</button></form>'
    + '<script>(function(){var s=document.getElementById("fcLibSource"),b=document.getElementById("fcLibCustom");if(!s||!b)return;s.addEventListener("change",function(){b.hidden=s.value!=="custom";});})();</script></div>';

  html += '<div class="card"><h2>视频与采集</h2><form method="post" action="/admin/settings">'
    + csrfInput()
    + '<label>B 站解析 Cookie（仅用于博客正文的 1080P 音视频 MPD，`SESSDATA` 必须是 已 URL 编码 的原始值 含`%2C` 那种）<textarea name="biliCookie" placeholder="SESSDATA=...; bili_jct=...; DedeUserID=...; buvid3=...">' + esc(opt('biliCookie', '')) + '</textarea></label>'
    + '<h3 style="margin:24px 0 8px">视频采集</h3>'
    + '<p class="muted" style="margin:0 0 12px">开启后，动态编辑器显示“视频采集”面板；采集结果以 [play] 短代码插入正文，解析地址会原样拼接到每个播放地址前。</p>'
    + '<label>视频采集<select name="collectEnabled">' + onOff('collectEnabled', '0') + '</select></label>'
    + '<label>采集 API 地址<input type="text" name="collectApi" value="' + esc(opt('collectApi', '')) + '" placeholder="https://.../?ac=detail&wd="></label>'
    + '<label>解析地址（可选）<input type="text" name="collectParse" value="' + esc(opt('collectParse', '')) + '" placeholder="https://example.com/player/?url="></label>'
    + '<button class="btn" type="submit">保存视频设置</button></form></div>';

  html += '<div class="card"><h2>邮件提醒</h2>'
    + '<form method="post" action="/admin/settings">'
    + csrfInput()
    + '<p class="muted" style="margin:0 0 12px">开启后：动态收到评论时通知动态作者，评论被回复时通知被回复者；注册与找回密码使用邮箱验证码。示例：QQ 邮箱 smtp.qq.com:465（SSL），163 邮箱 smtp.163.com:465（SSL），Gmail smtp.gmail.com:587（STARTTLS）。</p>'
    + '<div class="row"><label>邮件功能<select name="mailEnabled">' + onOff('mailEnabled', '0') + '</select></label>'
    + '<label>评论提醒<select name="notifyComment">' + onOff('notifyComment', '1') + '</select></label>'
    + '<label>回复提醒<select name="notifyReply">' + onOff('notifyReply', '1') + '</select></label>'
    + '<label>人机验证<select name="captchaEnabled">' + onOff('captchaEnabled', '0') + '</select></label></div>'
    + '<p class="muted" style="margin:-4px 0 12px">人机验证默认关闭；开启后获取邮箱验证码（注册、找回密码）需先输入图形验证码，可降低 SMTP 账号被风控的风险。</p>'
    + '<div class="row"><label>SMTP 服务器<input type="text" name="smtpHost" value="' + esc(opt('smtpHost', '')) + '" placeholder="smtp.qq.com"></label>'
    + '<label>端口<input type="text" name="smtpPort" value="' + esc(opt('smtpPort', 465)) + '" placeholder="465 / 587 / 25"></label>'
    + '<label>加密方式<select name="smtpSecure">'
    + [['ssl', 'SSL（通常 465）'], ['starttls', 'STARTTLS（通常 587）'], ['none', '不加密（通常 25）']].map(function (pair) {
      return '<option value="' + pair[0] + '"' + (opt('smtpSecure', 'ssl') === pair[0] ? ' selected' : '') + '>' + pair[1] + '</option>';
    }).join('') + '</select></label></div>'
    + '<div class="row"><label>SMTP 账号<input type="text" name="smtpUser" value="' + esc(opt('smtpUser', '')) + '" placeholder="通常是完整邮箱地址"></label>'
    + '<label>SMTP 密码/授权码<input type="password" name="smtpPass" placeholder="' + (hasMailPass ? '留空则不修改（已设置）' : '邮箱 SMTP 授权码或密码') + '" autocomplete="new-password"></label></div>'
    + '<div class="row"><label>发件人邮箱<input type="email" name="smtpFrom" value="' + esc(opt('smtpFrom', '')) + '" placeholder="留空则使用 SMTP 账号"></label>'
    + '<label>发件人名称<input type="text" name="smtpFromName" value="' + esc(opt('smtpFromName', '')) + '" placeholder="留空则使用站点标题"></label></div>'
    + '<button class="btn" type="submit">保存邮件设置</button></form>'
    + '<h3 style="margin:24px 0 8px">发送测试邮件</h3>'
    + '<p class="muted" style="margin:0 0 12px">保存上方 SMTP 设置后，可发送一封测试邮件验证配置是否可用。</p>'
    + '<form method="post" action="/admin/mail-test">'
    + csrfInput()
    + '<div class="row"><label>收件邮箱<input type="email" name="to" placeholder="接收测试邮件的邮箱" required></label></div>'
    + '<button class="btn gray" type="submit">发送测试邮件</button></form></div>';
  html += runtimeInfoCard();
  return adminShell('站点设置', html);
}

function adminAccountPage(error, ok, user) {
  let html = adminTop(user);
  if (error) html += '<div class="msg err">' + esc(error) + '</div>';
  if (ok) html += '<div class="msg ok">' + esc(ok) + '</div>';
  const mine = state.posts.filter(function (p) { return Number(p.uid) === Number(user.uid); }).length;
  html += '<div class="card"><div class="card-head"><h2>账号资料</h2>'
    + '<span class="badge' + (isSuper(user) ? ' badge-admin' : '') + '">' + (isSuper(user) ? '管理员' : '普通账号') + '</span></div>'
    + '<div class="kv"><span>账号</span><strong>' + esc(user.username) + '</strong></div>'
    + '<div class="kv"><span>我的动态</span><strong>' + mine + ' 条</strong></div>'
    + '<form method="post" action="/admin/profile">'
    + csrfInput()
    + '<div class="row"><label>昵称<input type="text" name="nickname" value="' + esc(user.nickname || '') + '" required></label>'
    + '<label>邮箱<input type="email" name="mail" value="' + esc(user.mail || '') + '" placeholder="未设置自定义头像时用于 Gravatar 头像"></label></div>'
    + '<label>自定义头像地址<input type="text" name="avatar" value="' + esc(user.avatar || '') + '" placeholder="站内路径（如 /assets/img/...）或 http(s) 图片地址；留空则按邮箱使用 Gravatar"></label>'
    + '<button class="btn" type="submit">保存资料</button></form></div>';
  html += '<div class="card"><h2>修改密码</h2>'
    + '<form method="post" action="/admin/password">'
    + csrfInput()
    + '<label>当前密码<input type="password" name="current" autocomplete="current-password" required></label>'
    + '<label>新密码（至少 8 位，建议大小写字母 + 数字）<input type="password" name="next" autocomplete="new-password" required></label>'
    + '<label>确认新密码<input type="password" name="confirm" autocomplete="new-password" required></label>'
    + '<button class="btn" type="submit">更新密码</button></form></div>';
  return adminShell('账号设置', html);
}

function adminEditor(post, error, user) {
  const isNew = !post;
  const p = post || {
    cid: '', title: '', slug: '', location: '',
    text: '', commentsOpen: true, hidden: false, encPassword: ''
  };
  let html = adminTop(user);
  if (error) html += '<div class="msg err">' + esc(error) + '</div>';
  const collectEnabled = String(opt('collectEnabled', '0')) === '1';
  html += '<div class="card"><h2>' + (isNew ? '写动态' : '编辑动态') + '</h2>'
    + '<form method="post" action="/admin/save">'
    + csrfInput()
    + (isNew ? '' : '<input type="hidden" name="cid" value="' + p.cid + '">')
    + '<label>标题<input type="text" id="title" name="title" value="' + esc(p.title) + '" required></label>'
    + '<div class="row"><label>位置<input type="text" name="location" value="' + esc(p.location || '') + '"></label></div>'
    + '<label>正文（支持 Markdown、HTML 与 [Music]/[Video]/[play] 短代码；[Music] 支持音频直链与 Meting API）</label>'
    + '<div class="md-editor"><div class="md-bar">'
    + '<button type="button" data-md="bold" title="粗体"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 4h6a4 4 0 0 1 0 8H7zM7 12h7a4 4 0 0 1 0 8H7z"/></svg></button>'
    + '<button type="button" data-md="italic" title="斜体"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="19" y1="4" x2="10" y2="4"/><line x1="14" y1="20" x2="5" y2="20"/><line x1="15" y1="4" x2="9" y2="20"/></svg></button>'
    + '<button type="button" data-md="underline" title="下划线"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 4v6a6 6 0 0 0 12 0V4"/><line x1="4" y1="20" x2="20" y2="20"/></svg></button>'
    + '<button type="button" data-md="strike" title="删除线"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 4H9a3 3 0 0 0-2.83 4"/><path d="M14 12a4 4 0 0 1 0 8H6"/><line x1="4" y1="12" x2="20" y2="12"/></svg></button>'
    + '<span class="md-drop"><button type="button" data-md="h" title="标题（点击选择级别）" aria-haspopup="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 4v16M18 4v16M6 12h12"/></svg><svg class="md-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg></button>'
    + '<div class="md-menu" id="fcMdHeadingMenu">'
    + '<button type="button" data-h="1">一级标题 H1</button>'
    + '<button type="button" data-h="2">二级标题 H2</button>'
    + '<button type="button" data-h="3">三级标题 H3</button>'
    + '<button type="button" data-h="4">四级标题 H4</button>'
    + '<button type="button" data-h="5">五级标题 H5</button>'
    + '<button type="button" data-h="6">六级标题 H6</button>'
    + '</div></span>'
    + '<span class="md-sep"></span>'
    + '<button type="button" data-md="quote" title="引用"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 21c3 0 7-1 7-8V5H3v7h4"/><path d="M14 21c3 0 7-1 7-8V5h-7v7h4"/></svg></button>'
    + '<button type="button" data-md="ul" title="无序列表"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="9" y1="6" x2="20" y2="6"/><line x1="9" y1="12" x2="20" y2="12"/><line x1="9" y1="18" x2="20" y2="18"/><circle cx="5" cy="6" r="1"/><circle cx="5" cy="12" r="1"/><circle cx="5" cy="18" r="1"/></svg></button>'
    + '<button type="button" data-md="ol" title="有序列表"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="10" y1="6" x2="20" y2="6"/><line x1="10" y1="12" x2="20" y2="12"/><line x1="10" y1="18" x2="20" y2="18"/><path d="M4 5h1v4M3.5 18c.5-1 2.5-1 2.5 0s-2.5 1.5-2.5 3h2.5"/></svg></button>'
    + '<button type="button" data-md="task" title="任务列表"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6l2 2 3-3"/><line x1="12" y1="6" x2="21" y2="6"/><path d="M4 16l2 2 3-3"/><line x1="12" y1="16" x2="21" y2="16"/></svg></button>'
    + '<span class="md-sep"></span>'
    + '<button type="button" data-md="code" title="行内代码"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg></button>'
    + '<button type="button" data-md="codeblock" title="代码块"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 10l-2 2 2 2M15 10l2 2-2 2"/></svg></button>'
    + '<button type="button" data-md="link" title="链接"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/></svg></button>'
    + '<button type="button" data-md="image" title="图片"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/></svg></button>'
    + '<button type="button" data-md="table" title="表格"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><line x1="3" y1="10" x2="21" y2="10"/><line x1="9" y1="10" x2="9" y2="20"/></svg></button>'
    + '<button type="button" data-md="hr" title="分割线"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="4" y1="12" x2="20" y2="12"/></svg></button>'
    + '<span class="md-sep"></span>'
    + '<span class="md-drop"><button type="button" data-md="music" title="插入音乐（选择格式）" aria-haspopup="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg><svg class="md-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg></button>'
    + '<div class="md-menu" id="fcMdMusicMenu" style="left:auto;right:0;min-width:200px">'
    + '<button type="button" data-music="url">音频直链 / 自动识别</button>'
    + '<button type="button" data-music="meting">Meting 平台链接</button>'
    + '</div></span>'
    + '<button type="button" data-md="video" title="插入视频"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="5" width="20" height="14" rx="2"/><path d="M10 9l5 3-5 3z"/></svg></button>'
    + '<span class="md-sep"></span>'
    + '<span class="md-drop"><button type="button" data-md="emoji" title="插入表情" aria-haspopup="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M8 14s1.5 2 4 2 4-2 4-2"/><line x1="9" y1="9" x2="9.01" y2="9"/><line x1="15" y1="9" x2="15.01" y2="9"/></svg></button>'
    + '<div class="md-emoji" id="fcMdEmojiMenu"></div></span>'
    + '<span class="md-sep"></span>'
    + '<button type="button" data-md="undo" title="撤回"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13"/></svg></button>'
    + '<button type="button" data-md="redo" title="恢复"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 7v6h-6"/><path d="M3 17a9 9 0 0 1 9-9 9 9 0 0 1 6 2.3L21 13"/></svg></button>'
    + '</div>'
    + '<textarea id="fcMdText" name="text">' + esc(p.text) + '</textarea></div>'
    + (collectEnabled ? '<div class="collect-panel">'
      + '<div style="font-size:13px;font-weight:600;margin-bottom:8px">视频采集</div>'
      + '<div style="display:flex;gap:8px">'
      + '<input type="text" id="fcCollectKeyword" placeholder="输入影片关键词" style="margin-top:0;flex:1">'
      + '<button type="button" class="btn" id="fcCollectBtn" style="padding:8px 16px">搜索</button></div>'
      + '<div id="fcCollectResults" style="margin-top:10px;font-size:13px"></div></div>' : '')
    + '<label><span><input type="checkbox" name="commentsOpen" value="1"' + (p.commentsOpen ? ' checked' : '') + '> 允许评论</span></label>'
    + '<label><span><input type="checkbox" name="hidden" value="1"' + (p.hidden ? ' checked' : '') + '> 隐藏动态（仅登录用户可见，公开访问返回 404）</span></label>'
    + '<label>加密访问密码<input type="password" name="encPassword" value="" autocomplete="new-password" placeholder="'
      + (isNew ? '设置密码后访客需输入密码查看' : '留空表示不修改；勾选下方可清除') + '"></label>'
    + (isNew ? '' : '<label><span><input type="checkbox" name="clearEnc" value="1"> 清除已设置的密码</span></label>')
    + '<button class="btn" type="submit">保存</button> <a class="btn gray" href="/admin/posts">返回</a>'
    + '</form></div>'
    + '<script>(function(){var ta=document.getElementById("fcMdText"),bar=document.querySelector(".md-bar"),menu=document.getElementById("fcMdHeadingMenu"),emoji=document.getElementById("fcMdEmojiMenu"),music=document.getElementById("fcMdMusicMenu");if(!ta||!bar)return;'
    + 'function surround(a,b,ph){var s=ta.selectionStart,e=ta.selectionEnd,v=ta.value,sel=v.slice(s,e)||ph;ta.value=v.slice(0,s)+a+sel+b+v.slice(e);ta.focus();ta.selectionStart=s+a.length;ta.selectionEnd=s+a.length+sel.length;rec();}'
    + 'function each(pre){var s=ta.selectionStart,e=ta.selectionEnd,v=ta.value;var ls=v.lastIndexOf("\\n",s-1)+1,le=v.indexOf("\\n",e);if(le<0)le=v.length;var block=v.slice(ls,le).split("\\n").map(function(l){return pre+l;}).join("\\n");ta.value=v.slice(0,ls)+block+v.slice(le);ta.focus();ta.selectionStart=ls+pre.length;ta.selectionEnd=ls+block.length;rec();}'
    + 'function link(img){var s=ta.selectionStart,e=ta.selectionEnd,v=ta.value,sel=v.slice(s,e)||(img?"图片描述":"链接文字");var t=(img?"![":"[")+sel+"]()";ta.value=v.slice(0,s)+t+v.slice(e);ta.focus();var p=s+t.length-1;ta.selectionStart=p;ta.selectionEnd=p;rec();}'
    + 'function insert(txt,pos){var s=ta.selectionStart,e=ta.selectionEnd,v=ta.value;ta.value=v.slice(0,s)+txt+v.slice(e);ta.focus();var p=s+(pos==null?txt.length:pos);ta.selectionStart=p;ta.selectionEnd=p;rec();}'
    + 'var hist=[ta.value],hi=0;'
    + 'function rec(){var v=ta.value;if(hist[hi]===v)return;hist=hist.slice(0,hi+1);hist.push(v);if(hist.length>120)hist.shift();hi=hist.length-1;}'
    + 'function applyHistory(v){ta.value=v;ta.focus();ta.selectionStart=ta.selectionEnd=v.length;}'
    + 'function undo(){rec();if(hi>0){hi-=1;applyHistory(hist[hi]);}}'
    + 'function redo(){if(hi<hist.length-1){hi+=1;applyHistory(hist[hi]);}}'
    + 'ta.addEventListener("input",rec);'
    + 'function closeMenu(){if(menu)menu.classList.remove("open");if(emoji)emoji.classList.remove("open");if(music)music.classList.remove("open");}'
    + MUSIC_INSERT_JS
    + 'var owoLoaded=false,owoLoading=false;'
    + 'function owoRender(d){var gs=Object.keys(d).filter(function(n){var g=d[n];return g&&Array.isArray(g.container)&&g.container.length;});if(!gs.length){emoji.innerHTML="<div class=\\"md-owo-msg\\">暂无表情</div>";return;}var tabs="",pages="";gs.forEach(function(n,i){tabs+="<button type=\\"button\\" class=\\"md-owo-tab"+(i?"":" active")+"\\" data-idx=\\""+i+"\\">"+n.replace(/[<>&"]/g,"")+"</button>";pages+="<div class=\\"md-owo-page"+(i?"":" active")+"\\" data-idx=\\""+i+"\\">"+d[n].container.map(function(it){if(!it||!it.text||!it.icon)return "";return "<button type=\\"button\\" class=\\"md-owo-item\\" data-text=\\""+String(it.text).replace(/"/g,"&quot;")+"\\" data-raw=\\""+(d[n].type!=="image"?"1":"0")+"\\">"+it.icon+"</button>";}).join("")+"</div>";});emoji.innerHTML=(gs.length>1?"<div class=\\"md-owo-tabs\\">"+tabs+"</div>":"")+"<div class=\\"md-owo-pages\\">"+pages+"</div>";}'
    + 'function owoLoad(){if(owoLoaded||owoLoading)return;owoLoading=true;emoji.innerHTML="<div class=\\"md-owo-msg\\">加载中…</div>";fetch("/OwO.json",{credentials:"same-origin"}).then(function(r){if(!r.ok)throw 0;return r.json();}).then(function(d){owoLoaded=true;owoLoading=false;owoRender(d);}).catch(function(){owoLoading=false;emoji.innerHTML="<div class=\\"md-owo-msg\\">表情加载失败，请重试</div>";});}'
    + 'bar.addEventListener("click",function(ev){'
    + 'var mb=ev.target.closest("button[data-music]");if(mb){ev.preventDefault();closeMenu();insertMusic(mb.getAttribute("data-music"));return;}'
    + 'var ob=ev.target.closest(".md-owo-item");if(ob){ev.preventDefault();var raw=ob.getAttribute("data-raw")==="1",t=ob.getAttribute("data-text")||"";insert(raw?t:"{:"+t+":}");return;}'
    + 'var tb=ev.target.closest(".md-owo-tab");if(tb){ev.preventDefault();var ix=tb.getAttribute("data-idx");emoji.querySelectorAll(".md-owo-tab").forEach(function(x){x.classList.toggle("active",x.getAttribute("data-idx")===ix);});emoji.querySelectorAll(".md-owo-page").forEach(function(x){x.classList.toggle("active",x.getAttribute("data-idx")===ix);});return;}'
    + 'var hb=ev.target.closest("button[data-h]");if(hb){ev.preventDefault();each("######".slice(0,Number(hb.getAttribute("data-h")))+" ");closeMenu();return;}'
    + 'var b=ev.target.closest("button[data-md]");if(!b)return;ev.preventDefault();var k=b.getAttribute("data-md");'
    + 'if(k==="h"){var o1=menu&&menu.classList.contains("open");closeMenu();if(menu&&!o1)menu.classList.add("open");return;}'
    + 'if(k==="emoji"){var o2=emoji&&emoji.classList.contains("open");closeMenu();if(emoji&&!o2){emoji.classList.add("open");owoLoad();}return;}'
    + 'if(k==="music"){var o3=music&&music.classList.contains("open");closeMenu();if(music&&!o3)music.classList.add("open");return;}closeMenu();'
    + 'switch(k){case "undo":undo();break;case "redo":redo();break;case "bold":surround("**","**","粗体");break;case "italic":surround("*","*","斜体");break;case "underline":surround("<u>","</u>","下划线");break;case "strike":surround("~~","~~","删除线");break;case "code":surround("`","`","代码");break;case "quote":each("> ");break;case "ul":each("- ");break;case "ol":each("1. ");break;case "task":each("- [ ] ");break;case "codeblock":insert("```\\n\\n```",4);break;case "table":insert("\\n| 列1 | 列2 |\\n| --- | --- |\\n| 内容 | 内容 |\\n");break;case "hr":insert("\\n---\\n");break;case "link":link(false);break;case "image":link(true);break;case "music":insertMusic("url");break;case "video":insert("[play]\\n\\n[/play]",7);break;}});'
    + 'document.addEventListener("click",function(ev){if(!bar.contains(ev.target))closeMenu();});'
    + '})();</script>';
  const collectParse = JSON.stringify(String(opt('collectParse', '') || '')).replace(/</g, '\\u003c');
  html += '<script>(function(){'
    + 'var btn=document.getElementById("fcCollectBtn"),kw=document.getElementById("fcCollectKeyword"),box=document.getElementById("fcCollectResults"),ta=document.getElementById("fcMdText");'
    + 'if(!btn||!kw||!box||!ta)return;'
    + 'var parseUrl=' + collectParse + ';'
    + 'function eh(s){var d=document.createElement("div");d.textContent=s==null?"":String(s);return d.innerHTML;}'
    + 'function insertVideo(v,i){var groups=String(v.vod_play_url||"").split("$$$"),g=groups[i||0]||groups[0];if(!g){alert("未能解析出有效的播放地址");return;}var lines=[];g.split("#").forEach(function(ep){var p=ep.split("$");if(p.length>=2){var u=p[p.length-1];if(u&&u.indexOf("http")===0)lines.push(p[0]+"|"+(parseUrl?parseUrl+u:u));}});if(!lines.length){alert("未能解析出有效的播放地址");return;}var nl=String.fromCharCode(10);var content="[play]"+nl+lines.join(nl)+nl+"[/play]"+nl+nl+"## 简介"+nl+nl+(v.vod_content||"");var s=ta.selectionStart,e=ta.selectionEnd,val=ta.value;ta.value=val.slice(0,s)+content+val.slice(e);var pos=s+content.length;ta.setSelectionRange(pos,pos);ta.focus();ta.dispatchEvent(new Event("input",{bubbles:true}));var ti=document.getElementById("title");if(ti&&!ti.value)ti.value=v.vod_name||"";alert("已插入 "+lines.length+" 个播放地址");}'
    + 'function showPlatforms(v){if(!v)return;var from=String(v.vod_play_from||""),urls=String(v.vod_play_url||"");if(!urls){alert("该视频没有播放地址");return;}var ps=from.split("$$$"),us=urls.split("$$$");if(ps.length<=1){insertVideo(v,0);return;}var html=`<div style="padding:8px 0"><div style="margin-bottom:8px"><strong>${eh(v.vod_name)}</strong> - 选择平台</div>`;ps.forEach(function(p,i){if(p&&us[i])html+=`<button type="button" class="btn gray" data-plat="${i}" style="margin:2px;padding:6px 10px;font-size:12px">${eh(p)}</button>`;});html+="</div>";box.innerHTML=html;box.currentVideo=v;box.querySelectorAll("button[data-plat]").forEach(function(b){b.addEventListener("click",function(){insertVideo(box.currentVideo,parseInt(this.getAttribute("data-plat"))||0);});});}'
    + 'function search(page){var keyword=kw.value.trim();if(!keyword){alert("请输入搜索关键词");return;}btn.disabled=true;btn.textContent="搜索中...";box.innerHTML=`<p class="muted">正在搜索...</p>`;fetch("/admin/collect?keyword="+encodeURIComponent(keyword)+"&page="+(page||1),{credentials:"same-origin"}).then(function(r){return r.json();}).then(function(d){btn.disabled=false;btn.textContent="搜索";if(d.code!==1){box.innerHTML=`<p class="msg err">${eh(d.msg||"搜索失败")}</p>`;return;}if(!d.list||!d.list.length){box.innerHTML=`<p class="muted">未找到相关视频</p>`;return;}var html="<div>";d.list.forEach(function(it,i){html+=`<div class="fc-collect-item" data-idx="${i}"><strong>${eh(it.vod_name)}</strong>${it.vod_remarks?` <span style="color:#8a8f99;font-size:12px">(${eh(it.vod_remarks)})</span>`:""}</div>`;});html+="</div>";var cp=parseInt(d.page)||1,tp=parseInt(d.pagecount)||1;if(tp>1){html+=`<div style="margin-top:10px;text-align:center">`;if(cp>1)html+=`<button type="button" class="btn gray" data-page="${cp-1}" style="padding:6px 10px;font-size:12px">上一页</button>`;html+=`<span class="muted" style="margin:0 10px">第 ${cp} / ${tp} 页</span>`;if(cp<tp)html+=`<button type="button" class="btn gray" data-page="${cp+1}" style="padding:6px 10px;font-size:12px">下一页</button>`;html+="</div>";}box.innerHTML=html;box.videoData=d.list;box.querySelectorAll(".fc-collect-item").forEach(function(el){el.addEventListener("click",function(){showPlatforms(box.videoData[parseInt(this.getAttribute("data-idx"))]);});});box.querySelectorAll("button[data-page]").forEach(function(b){b.addEventListener("click",function(){search(parseInt(this.getAttribute("data-page"))||1);});});}).catch(function(e){btn.disabled=false;btn.textContent="搜索";box.innerHTML=`<p style="color:#d93025">搜索失败：${eh(e&&e.message?e.message:"网络错误")}</p>`;});}'
    + 'btn.addEventListener("click",function(){search(1);});'
    + 'kw.addEventListener("keypress",function(e){if(e.key==="Enter"){e.preventDefault();search(1);}});'
    + '})();</script>';
  return adminShell(isNew ? '写动态' : '编辑动态', html);
}

module.exports = {
  adminTop,
  adminCommentsPage,
  adminCommentEditPage,
  adminUsersPage,
  adminUserEditPage,
  adminPostsPage,
  runtimeInfoCard,
  adminSettingsPage,
  adminAccountPage,
  adminEditor
};

},
"src/views/admin/tools.js": function (module, exports, require) {
'use strict';

const { csrf } = require('../../auth');
const { adminShell } = require('./shell');

function adminToolsPage() {
  /* 公开页面：不渲染后台导航栏。所有链接共用一个输入框 */
  let html = '';
  html += '<div class="card"><h2>解析工具</h2>'
    + '<p class="muted">支持 B 站视频、抖音视频分享链接（自动净化文案文字）解析，西瓜资源 / 飞凡资源 / 电影天堂资源 m3u8 去广告，网易云 / QQ 音乐 / 酷我 Meting API 解析。</p>'
    + '<input type="hidden" id="fc-tool-csrf" value="' + csrf() + '">'
    + '<label>链接<input id="fc-tool-input" type="text" placeholder="B 站 / 抖音 / m3u8 / 网易云 / QQ 音乐 / 酷我链接" style="width:100%;box-sizing:border-box"></label>'
    + '<button class="btn" id="fc-tool-run" type="button">解析</button>'
    + '<div id="fc-tool-result" style="margin-top:14px"></div></div>';

  html += '<script>\n'
    + '(function () {\n'
    + '  var input = document.getElementById("fc-tool-input");\n'
    + '  var run = document.getElementById("fc-tool-run");\n'
    + '  var box = document.getElementById("fc-tool-result");\n'
    + '  var LINK = /https?:\\/\\/[A-Za-z0-9\\-._~:\\/?#\\[\\]@!$&\'()*+,;=%]+/i;\n'
    + '  var SUPPORTED = /(bilibili\\.com|b23\\.tv|douyin\\.com|iesdouyin\\.com|music\\.163\\.com|qq\\.com|kuwo\\.cn|taihe\\.com|xiami\\.com)/i;\n'
    + '  function clean() {\n'
    + '    var v = input.value;\n'
    + '    var m = v.match(LINK);\n'
    + '    if (m && SUPPORTED.test(m[0]) && v.trim() !== m[0]) input.value = m[0];\n'
    + '  }\n'
    + '  input.addEventListener("input", clean);\n'
    + '  input.addEventListener("paste", function () { setTimeout(clean, 0); });\n'
    + '  function clearBox() { while (box.firstChild) box.removeChild(box.firstChild); }\n'
    + '  function showError(msg) {\n'
    + '    clearBox();\n'
    + '    var d = document.createElement("div");\n'
    + '    d.className = "msg err";\n'
    + '    d.textContent = msg;\n'
    + '    box.appendChild(d);\n'
    + '  }\n'
    + '  function showResult(data) {\n'
    + '    clearBox();\n'
    + '    var ok = document.createElement("div");\n'
    + '    ok.className = "msg ok";\n'
    + '    ok.textContent = "解析成功" + (data.kind ? "（" + data.kind + "）" : "");\n'
    + '    box.appendChild(ok);\n'
    + '    var rows = [];\n'
    + '    if (data.video) rows.push(["视频（1080P m4s）", data.video]);\n'
    + '    if (data.audio) rows.push(["音频（m4s）", data.audio]);\n'
    + '    if (data.mpd) rows.push(["MPD（dash.js）", data.mpd]);\n'
    + '    if (!rows.length && data.url) rows.push([data.kind || "链接", data.url]);\n'
    + '    rows.forEach(function (item) {\n'
    + '      var row = document.createElement("div");\n'
    + '      row.style.marginTop = "10px";\n'
    + '      row.style.wordBreak = "break-all";\n'
    + '      var lab = document.createElement("div");\n'
    + '      lab.style.fontSize = "12px";\n'
    + '      lab.style.opacity = "0.7";\n'
    + '      lab.textContent = item[0];\n'
    + '      var a = document.createElement("a");\n'
    + '      a.href = item[1]; a.target = "_blank"; a.rel = "noopener";\n'
    + '      a.textContent = item[1];\n'
    + '      var btn = document.createElement("button");\n'
    + '      btn.className = "btn gray";\n'
    + '      btn.style.marginLeft = "8px";\n'
    + '      btn.textContent = "复制";\n'
    + '      btn.onclick = function () {\n'
    + '        if (!navigator.clipboard) return;\n'
    + '        navigator.clipboard.writeText(item[1]).then(function () { btn.textContent = "已复制"; }, function () { btn.textContent = "复制失败"; });\n'
    + '      };\n'
    + '      row.appendChild(lab);\n'
    + '      row.appendChild(a);\n'
    + '      row.appendChild(btn);\n'
    + '      box.appendChild(row);\n'
    + '    });\n'
    + '  }\n'
    + '  run.addEventListener("click", function () {\n'
    + '    var text = input.value.trim();\n'
    + '    if (!text) { showError("请先粘贴链接"); return; }\n'
    + '    run.disabled = true;\n'
    + '    run.textContent = "解析中…";\n'
    + '    fetch("/tools/parse", {\n'
    + '      method: "POST",\n'
    + '      credentials: "same-origin",\n'
    + '      headers: { "Content-Type": "application/x-www-form-urlencoded" },\n'
    + '      body: "csrf=" + encodeURIComponent(document.getElementById("fc-tool-csrf").value)\n'
    + '        + "&text=" + encodeURIComponent(text)\n'
    + '    }).then(function (r) { return r.json(); }).then(function (data) {\n'
    + '      if (data && (data.video || data.url)) showResult(data);\n'
    + '      else showError((data && data.error) || "解析失败");\n'
    + '    }).catch(function () { showError("网络错误，请稍后重试"); }).then(function () {\n'
    + '      run.disabled = false;\n'
    + '      run.textContent = "解析";\n'
    + '    });\n'
    + '  });\n'
    + '})();\n'
    + '</script>';
  return adminShell('解析工具', html, true);
}

module.exports = {
  adminToolsPage
};

},
"src/views/list.js": function (module, exports, require) {
'use strict';

const { currentUser, isAdmin } = require('../auth');
const { parseCookies } = require('../http');
const { esc } = require('../utils');
const { cardHtml } = require('./card');

function requestCtx(req) {
  const c = parseCookies(req);
  const me = currentUser(req);
  return {
    author: c.__typecho_remember_author || '',
    mail: c.__typecho_remember_mail || '',
    url: c.__typecho_remember_url || '',
    isAdmin: !!me,
    me: me,
    cookies: c,
    path: req.url || '/'
  };
}

function listBody(posts, page, totalPages, archiveTitle, isIndex, queryString, ctx, basePath) {
  let html = '';
  if (!isIndex) {
    html += '<div class="fc-detail-bar fc-archive-bar"><a class="fc-detail-back" href="/">'
      + '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6" /></svg>主页</a>'
      + '<span class="fc-detail-title">' + esc(archiveTitle) + '</span></div>';
  }
  html += '<div class="fc-list" id="fc-list">';
  posts.forEach(function (p) { html += cardHtml(p, false, ctx); });
  html += '</div>';
  if (!posts.length) html += '<div class="fc-empty">还没有动态，快去发布第一条吧</div>';

  let next = '';
  if (page < totalPages) {
    const params = new URLSearchParams(queryString || '');
    params.set('page', String(page + 1));
    next = basePath + '?page=' + (page + 1) + (queryString ? '&' + queryString : '');
  }

  html += '<div class="footer"><span class="footer-text" id="fc-loadmore" data-next="' + esc(next) + '">'
    + (next ? '加载更多..' : '没有更多了') + '</span></div>';
  return html;
}

module.exports = {
  requestCtx,
  listBody
};

},
"src/views/shell.js": function (module, exports, require) {
'use strict';

const { APP_VER, STYLE_VER } = require('../config');
const { libUrl, libUrls } = require('../libCdn');
const { avatarSourcePair, bgmSongs, friendList, loginAvatar, opt, ownerAvatar, ownerNickname, siteLogo } = require('../site');
const { counterStats } = require('../stats');
const { esc, md5 } = require('../utils');

/* 双耳音符图标：未加载时的播放按钮与「换一首」共用同一式样 */
function musicNoteSvg(cls) {
  return '<svg' + (cls ? ' class="' + cls + '"' : '') + ' viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l12-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="18" cy="16" r="3" /></svg>';
}

function coverHtml(me) {
  const cover = opt('cover', '/assets/img/cover.jpg');
  const type = opt('coverType', 'auto');
  const video = type === 'video' || (type !== 'image' && /\.(mp4|webm|ogv|mov|m4v)$/i.test(cover));
  let html = '<div class="fc-header"><div class="fc-topbar" id="fc-topbar"><div class="fc-topbar-left">';
  html += '<a class="topbar-icon" href="/admin" title="后台管理"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx="12" cy="7" r="4" /></svg></a>';

  const songs = bgmSongs();
  if (songs.length) {
    html += '<div class="fc-music" id="fc-music" data-songs="' + esc(JSON.stringify(songs)) + '">'
      + '<div class="fc-music-info" id="fc-music-info" hidden><span class="fc-music-eq"><i></i><i></i><i></i><i></i></span><span class="fc-music-name" id="fc-music-name"></span></div>'
      + '<button class="topbar-icon" id="fc-music-toggle" type="button" aria-label="播放/暂停">'
      + musicNoteSvg('icon-note')
      + '<svg class="icon-play" viewBox="0 0 24 24" fill="currentColor" stroke="none"><path d="M7 4.5v15l13-7.5z" /></svg>'
      + '<svg class="icon-pause" viewBox="0 0 24 24" fill="currentColor" stroke="none"><rect x="6" y="4" width="4.5" height="16" rx="1" /><rect x="13.5" y="4" width="4.5" height="16" rx="1" /></svg>'
      + '</button>'
      + '<button class="topbar-icon" id="fc-music-next" type="button" aria-label="换一首">' + musicNoteSvg() + '</button>'
      + '<audio id="fc-bgm" preload="none"></audio></div>';
  }
  html += '</div><div class="fc-topbar-right">';
  if (friendList().length) {
    html += '<button class="topbar-icon" id="fc-flink-open" type="button" aria-label="友情链接"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M23 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" /></svg></button>';
  }
  if (opt('rssEnabled', '0') === '1') {
    html += '<a class="topbar-icon" href="/feed.xml" title="RSS 订阅" aria-label="RSS 订阅"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 11a9 9 0 0 1 9 9"/><path d="M4 4a16 16 0 0 1 16 16"/><circle cx="5" cy="19" r="1.5" fill="currentColor" stroke="none"/></svg></a>';
  }
  html += '</div></div>';

  if (video) {
    html += '<div class="fc-cover"><video class="fc-cover-video" src="' + esc(cover) + '" muted autoplay loop playsinline></video></div>';
  } else if (cover) {
    html += '<div class="fc-cover" style="background-image:url(\'' + esc(cover) + '\')"></div>';
  } else {
    html += '<div class="fc-cover fc-cover-gradient"></div>';
  }
  html += '</div>';

  const meObj = me && typeof me === 'object' ? me : null;
  if (opt('profileMode', 'admin') === 'site') {
    const siteTitle = opt('title', 'FriendCircle');
    html += '<div class="fc-profile"><div class="fc-profile-row" data-site-profile="1"'
      + (me ? ' data-login-mail="1"' : '')
      + '><h4>' + esc(siteTitle) + '</h4>'
      + '<a href="/"><img src="' + esc(siteLogo()) + '" alt="' + esc(siteTitle) + '" onerror="this.onerror=null;this.src=\'/assets/img/avatar.svg\';"></a>'
      + '</div>';
  } else {
    const nick = meObj ? (meObj.nickname || meObj.username || ownerNickname()) : ownerNickname();
    const avSrc = avatarSourcePair();
    const topAvatar = meObj ? loginAvatar(meObj) : ownerAvatar();
    html += '<div class="fc-profile"><div class="fc-profile-row"'
      + ' data-default-name="' + esc(nick) + '"'
      + ' data-default-avatar="' + esc(topAvatar) + '"'
      + (me ? ' data-login-mail="1" data-login-avatar="' + esc(topAvatar) + '"' : '')
      + ' data-avatar-pre="' + esc(avSrc[0]) + '"'
      + ' data-avatar-suf="' + esc(avSrc[1]) + '">'
      + '<h4>' + esc(nick) + '</h4>'
      + '<a href="/admin"><img src="' + esc(topAvatar) + '" alt="' + esc(nick) + '" onerror="this.onerror=null;this.src=\'/assets/img/avatar.svg\';"></a>'
      + '</div>';
  }
  const signature = opt('signature', '');
  if (signature) html += '<div class="fc-signature"><p>' + esc(signature) + '</p></div>';
  html += '</div>';
  return html;
}

function counterBar() {
  if (opt('counterEnabled', '0') !== '1') return '';
  const stats = counterStats();
  const pos = opt('counterPosition', 'bottom-right').replace(/[^a-z-]/g, '');
  const refresh = Number(opt('counterRefresh', 0)) || 0;
  const attr = refresh > 0
    ? ' data-refresh="' + refresh + '" data-endpoint="/?counter_stats=json"'
    : '';
  return '<div class="fc-vc-bar fc-vc-' + pos + '" id="fc-vc-counter"' + attr + '>'
    + '<span class="fc-vc-dot"></span>'
    + '<div class="fc-vc-item"><span class="fc-vc-label">今日访问</span><span class="fc-vc-number" data-key="today" data-value="' + stats.today + '"></span></div>'
    + '<div class="fc-vc-item"><span class="fc-vc-label">昨日访问</span><span class="fc-vc-number" data-key="yesterday" data-value="' + stats.yesterday + '"></span></div>'
    + '<div class="fc-vc-item"><span class="fc-vc-label">总访问</span><span class="fc-vc-number" data-key="total" data-value="' + stats.total + '"></span></div>'
    + '<div class="fc-vc-pop" aria-hidden="true">'
    + '<div class="fc-vc-pop-row"><span class="fc-vc-label">近 7 天</span><span class="fc-vc-number" data-key="week" data-value="' + stats.week + '"></span></div>'
    + '<div class="fc-vc-pop-row"><span class="fc-vc-label">近 30 天</span><span class="fc-vc-number" data-key="month" data-value="' + stats.month + '"></span></div>'
    + '</div></div>';
}

function flinkModal() {
  const friends = friendList();
  if (!friends.length) return '';
  let html = '<div class="fc-flink-modal" id="fc-flink-modal" hidden><div class="fc-flink-card">'
    + '<div class="fc-flink-head"><span class="fc-flink-title">联系人</span>'
    + '<button class="fc-flink-close" type="button" aria-label="关闭"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg></button></div>'
    + '<div class="fc-flink-list">';
  friends.forEach(function (f) {
    html += '<a class="fc-flink-item" href="' + esc(f.url) + '" target="_blank" rel="noopener noreferrer nofollow">'
      + '<img class="fc-flink-avatar" src="' + esc(f.avatar || '/assets/img/avatar.svg') + '" alt="" loading="lazy" onerror="this.onerror=null;this.src=\'/assets/img/avatar.svg\';">'
      + '<span class="fc-flink-name">' + esc(f.name) + '</span></a>';
  });
  html += '</div><p class="fc-flink-count">共 ' + friends.length + ' 个朋友</p></div></div>';
  return html;
}

function shell(opts) {
  const title = opts.archiveTitle
    ? opts.archiveTitle + ' - ' + opt('title', 'FriendCircle')
    : opt('title', 'FriendCircle');

  return '<!DOCTYPE html>\n<html lang="zh-CN" data-prismjs-copy="复制" data-prismjs-copy-success="已复制" data-prismjs-copy-error="Press Ctrl+C to copy">\n<head>\n'
    + '<meta charset="UTF-8">\n<meta name="referrer" content="same-origin">\n'
    + '<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">\n'
    + '<title>' + esc(title) + '</title>\n'
    + '<link rel="icon" href="' + esc(siteLogo()) + '">\n'
    + '<link rel="alternate" type="application/rss+xml" title="' + esc(opt('title', 'FriendCircle')) + ' - RSS 订阅" href="/feed.xml">\n'
    + '<link rel="stylesheet" href="' + esc(libUrl('aplayerCss')) + '">\n'
    + '<script>(function(){var mode=' + JSON.stringify(opt('darkMode', 'auto')) + ';try{var saved=localStorage.getItem("fc-theme-mode");var dark;if(mode==="dark"){dark=true;}else if(mode==="light"){dark=false;}else{dark=saved?saved==="dark":(window.matchMedia&&window.matchMedia("(prefers-color-scheme: dark)").matches);}if(dark)document.documentElement.setAttribute("data-theme","dark");}catch(e){}})();</script>\n'
    + '<link rel="stylesheet" href="/style.css?v=' + STYLE_VER + '">\n'
    + '<style>.fc-text p{margin:.45em 0}.fc-text>:first-child{margin-top:0}.fc-text>:last-child{margin-bottom:0}'
    + '.fc-text h1,.fc-text h2,.fc-text h3,.fc-text h4,.fc-text h5,.fc-text h6{font-weight:600;line-height:1.4;margin:1em 0 .45em}'
    + '.fc-text h1{font-size:1.4em}.fc-text h2{font-size:1.25em}.fc-text h3{font-size:1.12em}.fc-text h4{font-size:1.02em}.fc-text h5{font-size:.96em}.fc-text h6{font-size:.9em;color:var(--texths)}'
    + '.fc-text ul,.fc-text ol{padding-left:1.45em;margin:.4em 0}.fc-text li{margin:.18em 0}'
    + '.fc-text blockquote{margin:.6em 0;padding:.5em .9em;border-left:3px solid var(--theme);background:var(--fgxys);color:var(--texths);border-radius:0 6px 6px 0}'
    + '.fc-text blockquote p{margin:.2em 0}'
    + '.fc-text code{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:.9em;background:var(--fgxys);padding:1px 5px;border-radius:4px}'
    + '.fc-text pre{margin:.6em 0;padding:12px 14px;background:#282c34;color:#c3cee3;border-radius:8px;overflow:auto;line-height:1.6}'
    + '.fc-text pre code{background:none;color:inherit;padding:0;font-size:12.5px;border-radius:0}'
    + '.fc-text .line-numbers-rows,.fc-page-text .line-numbers-rows{background:#282c34!important;border-right-color:rgba(255,255,255,.1)!important}'
    + '.fc-text .line-numbers-rows>span:before,.fc-page-text .line-numbers-rows>span:before{color:#7f8c9d}'
    + '.fc-table-wrap{margin:.6em 0;overflow-x:auto}.fc-text table{border-collapse:collapse;width:100%;font-size:13.5px}'
    + '.fc-text th,.fc-text td{border:1px solid rgba(127,127,127,.35);padding:6px 10px;text-align:left}.fc-text th{background:var(--fgxys);font-weight:600}'
    + '.fc-text hr{border:0;border-top:1px solid rgba(127,127,127,.35);margin:16px 0}.fc-text img{max-width:100%;height:auto;border-radius:6px}'
    + '.fc-text a:hover{text-decoration:underline}.fc-text .fc-task{list-style:none;margin-left:-1.2em}.fc-text .fc-task input{margin-right:6px;vertical-align:-1px}.fc-text del{opacity:.75}'
    + '.fc-footnotes{margin-top:1.2em;padding-top:.8em;border-top:1px dashed rgba(127,127,127,.35);font-size:.88em;color:var(--texths)}'
    + '.fc-footnotes h4{font-size:.95em;margin:0 0 .4em}.fc-footnotes ol{padding-left:1.4em;margin:0}.fc-footnotes li{margin:.25em 0}'
    + '.fc-fn-ref{font-size:.75em;line-height:0;vertical-align:super}.fc-fn-ref a{text-decoration:none}.fc-fn-back{text-decoration:none;margin-left:4px}</style>\n'
    + '<link rel="stylesheet" href="' + esc(libUrl('prismCss')) + '">\n'
    + '<script src="' + esc(libUrl('prismCore')) + '"></script>\n'
    + '<script src="' + esc(libUrl('prismAutoloader')) + '"></script>\n'
    + '<script>Prism.plugins.autoloader.languages_path = ' + JSON.stringify(libUrl('prismLanguages')).replace(/</g, '\\u003c') + ';</script>\n'
    + '<script src="' + esc(libUrl('prismLineNumbers')) + '"></script>\n'
    + '<script src="' + esc(libUrl('prismToolbar')) + '"></script>\n'
    + '<script src="' + esc(libUrl('prismCopy')) + '"></script>\n'
    + '</head>\n<body>\n<div class="centent">\n<main class="fc-page">\n'
    + coverHtml(opts.user)
    + (opts.body || '')
    + '</main>\n</div>\n'
    + counterBar()
    + '<div class="fc-float">'
    + '<button class="fc-float-btn" id="fc-backtop" type="button" aria-label="返回顶部" hidden><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="18 15 12 9 6 15" /></svg></button>'
    + '<button class="fc-float-btn" id="fc-search-open" type="button" aria-label="搜索"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7" /><line x1="21" y1="21" x2="16.5" y2="16.5" /></svg></button>'
    + '<button class="fc-float-btn" id="fc-theme-toggle" type="button" aria-label="切换暗色模式">'
    + '<svg class="icon-moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" /></svg>'
    + '<svg class="icon-sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" /></svg>'
    + '</button>'
    + (opts.user ? '' : '<button class="fc-float-btn" id="fc-forget" type="button" aria-label="清除你的个人信息" title="清除你的个人信息" data-forget-url="/forget.php" hidden><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="8.5" cy="7" r="4" /><line x1="18" y1="8" x2="23" y2="13" /><line x1="23" y1="8" x2="18" y2="13" /></svg></button>')
    + '</div>\n'
    + flinkModal()
    + '<div class="fc-search-modal" id="fc-search-modal"><form class="fc-search-bar" method="get" action="/">'
    + '<svg class="fc-search-bar-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" /></svg>'
    + '<input class="fc-search-input" type="text" name="s" placeholder="搜索动态..." autocomplete="off" maxlength="100">'
    + '<button class="fc-search-close" type="button" aria-label="关闭">&times;</button></form></div>\n'
    + '<script>window.fcPjaxEnabled = true;</script>\n'
    + '<script>window.fcVideoAuto = true;</script>\n'
    + '<script src="' + esc(libUrl('aplayerJs')) + '"></script>\n'
    + '<script src="' + esc(libUrl('artplayer')) + '"></script>\n'
    + '<script src="' + esc(libUrl('md5')) + '"></script>\n'
    + '<script>window.FC_LIB_URLS=' + JSON.stringify(libUrls()).replace(/</g, '\\u003c') + ';</script>\n'
    + '<script src="/app.js?v=' + APP_VER + '"></script>\n'
    + '<script>(function(){if(!window.fetch)return;document.addEventListener("submit",function(e){var f=e.target;if(!f||!f.classList||!f.classList.contains("fc-unlock-form"))return;e.preventDefault();var btn=f.querySelector("button[type=submit]"),old=btn?btn.textContent:"";if(btn){btn.disabled=true;btn.textContent="解锁中...";}var prev=f.parentNode.querySelector(".fc-unlock-error");if(prev)prev.remove();var data=new URLSearchParams(new FormData(f));data.set("ajax","1");function fail(msg){var d=document.createElement("div");d.className="fc-unlock-error";d.textContent=msg||"解锁失败，请重试";f.parentNode.insertBefore(d,f);if(btn){btn.disabled=false;btn.textContent=old;}}fetch(f.action,{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/x-www-form-urlencoded","X-Requested-With":"XMLHttpRequest"},body:data.toString()}).then(function(r){return r.json().then(function(j){return {ok:r.ok,j:j};});}).then(function(res){if(!res.ok||!res.j||!res.j.ok){fail(res.j&&res.j.error);return;}var back=res.j.back||"/";fetch(back,{credentials:"same-origin"}).then(function(r){return r.text();}).then(function(html){var doc=new DOMParser().parseFromString(html,"text/html"),cur=document.querySelector(".fc-page"),next=doc.querySelector(".fc-page");if(!cur||!next){location.href=back;return;}Array.prototype.slice.call(cur.children).forEach(function(c){if(!c.classList.contains("fc-header")&&!c.classList.contains("fc-profile"))c.remove();});Array.prototype.slice.call(next.children).forEach(function(c){if(!c.classList.contains("fc-header")&&!c.classList.contains("fc-profile"))cur.appendChild(document.adoptNode(c));});if(typeof window.fcInitPage==="function")window.fcInitPage();if(window.Prism){var p=document.querySelector(".fc-page");p&&Prism.highlightAllUnder(p);}}).catch(function(){location.href=back;});}).catch(function(){fail("网络错误，请重试");});});})();</script>\n'
    + '</body>\n</html>';
}

module.exports = {
  coverHtml,
  counterBar,
  flinkModal,
  shell
};

}
};
const __maps = {"src/config.js":{},"src/http.js":{},"src/session.js":{"./http":"src/http.js","./state":"src/state.js"},"src/utils.js":{},"src/state.js":{"./config":"src/config.js","./session":"src/session.js","./utils":"src/utils.js"},"src/storage/model.js":{"../state":"src/state.js"},"src/storage/sqlite.js":{"../config":"src/config.js","../state":"src/state.js","./model":"src/storage/model.js"},"src/storage/mysql.js":{"./model":"src/storage/model.js"},"src/storage/postgres.js":{"./model":"src/storage/model.js"},"src/storage/net.js":{},"src/storage/supabase.js":{"./model":"src/storage/model.js","./net":"src/storage/net.js"},"src/storage/index.js":{"../config":"src/config.js","../state":"src/state.js","./model":"src/storage/model.js","./sqlite":"src/storage/sqlite.js","./mysql":"src/storage/mysql.js","./postgres":"src/storage/postgres.js","./supabase":"src/storage/supabase.js","./net":"src/storage/net.js"},"src/context.js":{},"src/auth.js":{"./context":"src/context.js","./session":"src/session.js","./state":"src/state.js"},"src/urlSafety.js":{},"src/bili.js":{"./state":"src/state.js","./urlSafety":"src/urlSafety.js","./utils":"src/utils.js"},"src/captcha.js":{},"src/site.js":{"./state":"src/state.js","./utils":"src/utils.js"},"src/collect.js":{"./http":"src/http.js","./site":"src/site.js"},"src/emoji.js":{"./config":"src/config.js","./utils":"src/utils.js"},"src/comments.js":{"./emoji":"src/emoji.js","./http":"src/http.js","./auth":"src/auth.js","./site":"src/site.js","./state":"src/state.js","./utils":"src/utils.js"},"src/parse.js":{"./http":"src/http.js","./urlSafety":"src/urlSafety.js"},"src/sanitize.js":{"./utils":"src/utils.js"},"src/markdown.js":{"./sanitize":"src/sanitize.js","./utils":"src/utils.js"},"src/meting.js":{},"src/media.js":{"./bili":"src/bili.js","./meting":"src/meting.js","./utils":"src/utils.js"},"src/renderCache.js":{},"src/linkPreview.js":{"./urlSafety":"src/urlSafety.js","./utils":"src/utils.js"},"src/postAccess.js":{"./state":"src/state.js","./utils":"src/utils.js"},"src/views/card.js":{"../auth":"src/auth.js","../comments":"src/comments.js","../emoji":"src/emoji.js","../markdown":"src/markdown.js","../media":"src/media.js","../renderCache":"src/renderCache.js","../linkPreview":"src/linkPreview.js","../postAccess":"src/postAccess.js","../site":"src/site.js","../state":"src/state.js","../utils":"src/utils.js"},"src/feed.js":{"./parse":"src/parse.js","./site":"src/site.js","./state":"src/state.js","./utils":"src/utils.js","./views/card":"src/views/card.js","./postAccess":"src/postAccess.js"},"src/libCdn.js":{"./site":"src/site.js"},"src/mail.js":{"./auth":"src/auth.js","./site":"src/site.js","./state":"src/state.js","./utils":"src/utils.js"},"src/nickname.js":{},"src/metingApi.js":{"./http":"src/http.js","./parse":"src/parse.js","./urlSafety":"src/urlSafety.js"},"src/stats.js":{"./state":"src/state.js","./utils":"src/utils.js"},"src/rateLimit.js":{"./stats":"src/stats.js","./state":"src/state.js"},"src/views/admin/shell.js":{"../../auth":"src/auth.js","../../http":"src/http.js","../../site":"src/site.js","../../utils":"src/utils.js"},"src/views/admin/auth.js":{"../../auth":"src/auth.js","../../mail":"src/mail.js","../../site":"src/site.js","../../storage/index":"src/storage/index.js","../../utils":"src/utils.js","./shell":"src/views/admin/shell.js"},"src/routes/install.js":{"../auth":"src/auth.js","../config":"src/config.js","../http":"src/http.js","../state":"src/state.js","../storage/index":"src/storage/index.js","../utils":"src/utils.js","../views/admin/auth":"src/views/admin/auth.js"},"src/routes/tools.js":{"../auth":"src/auth.js","../bili":"src/bili.js","../http":"src/http.js","../meting":"src/meting.js","../metingApi":"src/metingApi.js","../parse":"src/parse.js","../utils":"src/utils.js"},"src/static.js":{"./config":"src/config.js","./http":"src/http.js"},"src/voter.js":{"./http":"src/http.js","./auth":"src/auth.js"},"src/views/admin/pages.js":{"../../auth":"src/auth.js","../../bili":"src/bili.js","../../config":"src/config.js","../../libCdn":"src/libCdn.js","../../site":"src/site.js","../../state":"src/state.js","../../storage/index":"src/storage/index.js","../../utils":"src/utils.js","./shell":"src/views/admin/shell.js"},"src/views/admin/tools.js":{"../../auth":"src/auth.js","./shell":"src/views/admin/shell.js"},"src/views/list.js":{"../auth":"src/auth.js","../http":"src/http.js","../utils":"src/utils.js","./card":"src/views/card.js"},"src/views/shell.js":{"../config":"src/config.js","../libCdn":"src/libCdn.js","../site":"src/site.js","../stats":"src/stats.js","../utils":"src/utils.js"},"src/router.js":{"./auth":"src/auth.js","./bili":"src/bili.js","./captcha":"src/captcha.js","./collect":"src/collect.js","./comments":"src/comments.js","./config":"src/config.js","./context":"src/context.js","./emoji":"src/emoji.js","./feed":"src/feed.js","./http":"src/http.js","./libCdn":"src/libCdn.js","./mail":"src/mail.js","./markdown":"src/markdown.js","./nickname":"src/nickname.js","./media":"src/media.js","./postAccess":"src/postAccess.js","./meting":"src/meting.js","./metingApi":"src/metingApi.js","./parse":"src/parse.js","./rateLimit":"src/rateLimit.js","./routes/install":"src/routes/install.js","./routes/tools":"src/routes/tools.js","./linkPreview":"src/linkPreview.js","./site":"src/site.js","./session":"src/session.js","./state":"src/state.js","./storage":"src/storage/index.js","./static":"src/static.js","./stats":"src/stats.js","./utils":"src/utils.js","./voter":"src/voter.js","./views/admin/auth":"src/views/admin/auth.js","./views/admin/pages":"src/views/admin/pages.js","./views/admin/shell":"src/views/admin/shell.js","./views/admin/tools":"src/views/admin/tools.js","./views/card":"src/views/card.js","./views/list":"src/views/list.js","./views/shell":"src/views/shell.js"},"server.js":{"./src/config":"src/config.js","./src/storage":"src/storage/index.js","./src/state":"src/state.js","./src/router":"src/router.js"}};
const __cache = {};
function __load(id) {
  if (__cache[id]) return __cache[id].exports;
  const module = { exports: {} };
  __cache[id] = module;
  const map = __maps[id] || {};
  __modules[id](module, module.exports, function (spec) {
    if (spec.charAt(0) === "." && map[spec]) return __load(map[spec]);
    return require(spec);
  });
  return module.exports;
}
__load("server.js");
})();