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
