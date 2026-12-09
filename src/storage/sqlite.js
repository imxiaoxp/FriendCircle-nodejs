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
