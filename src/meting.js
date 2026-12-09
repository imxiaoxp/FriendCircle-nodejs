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
