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
