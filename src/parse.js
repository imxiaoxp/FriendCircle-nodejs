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
