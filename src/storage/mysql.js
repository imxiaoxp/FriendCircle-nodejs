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
