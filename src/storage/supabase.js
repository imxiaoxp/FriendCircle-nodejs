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
