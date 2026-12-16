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
