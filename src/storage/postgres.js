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
