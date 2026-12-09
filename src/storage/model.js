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
