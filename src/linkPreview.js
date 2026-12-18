'use strict';

/* 动态链接预览：从正文提取链接生成长条卡片占位，前端再异步拉取 og 信息填充。
   出站请求统一走 urlSafety 的 SSRF 防护；结果与内存缓存结合，避免重复抓取。 */

const { fetchGuarded } = require('./urlSafety');
const { esc } = require('./utils');

/* 会被播放器/媒体短代码消费的链接，不再额外渲染成链接卡片 */
const MEDIA_SHORTCodes = /\[(?:play|video|music|meting|Video|Music|meting)[^\]]*\]|\[\/?(?:play|video|music|meting)\]/i;
const IMAGE_EXT = /\.(?:png|jpe?g|gif|webp|bmp|svg|avif)(?:[?#]|$)/i;

/* 下载文件扩展名：命中即先按文件渲染，响应头再做二次确认 */
const FILE_EXT = /\.(?:zip|rar|7z|tar|tgz|gz|bz2|xz|iso|dmg|exe|msi|apk|pdf|doc|docx|xls|xlsx|ppt|pptx|odt|ods|odp|txt|md|csv|json|xml|yaml|yml|log|torrent|mp3|wav|flac|aac|ogg|m4a|mp4|mkv|avi|mov|wmv|flv|webm|ts)(?:[?#]|$)/i;
const DOC_EXT = /\.(?:pdf|doc|docx|xls|xlsx|ppt|pptx|odt|ods|odp|txt|md|csv|json|xml|yaml|yml|log)$/i;
const ARCHIVE_EXT = /\.(?:zip|rar|7z|tar|tgz|gz|bz2|xz|iso|dmg|exe|msi|apk|torrent)$/i;
const AUDIO_EXT = /\.(?:mp3|wav|flac|aac|ogg|m4a)$/i;
const VIDEO_EXT = /\.(?:mp4|mkv|avi|mov|wmv|flv|webm|ts)$/i;

const CACHE_MAX = 300;
const CACHE_TTL = 6 * 60 * 60 * 1000;
/* 抓取失败只短暂缓存，避免一次网络抖动导致卡片持续显示"预览加载失败"数小时 */
const CACHE_TTL_FAIL = 30 * 1000;
const cache = new Map();

function normalize(raw) {
  let s = String(raw == null ? '' : raw).trim();
  /* HTML 属性里的 href 会被实体编码（如 & -> &amp;），统一解码后再规范化，
     保证从正文 <a href> 取出的 URL 能与从 markdown 原文提取的 URL 对上 */
  s = s.replace(/&amp;/gi, '&').replace(/&quot;/gi, '"').replace(/&#0?39;|&#x27;/gi, "'").replace(/&lt;/gi, '<').replace(/&gt;/gi, '>');
  /* 去掉正文里常见的包裹标点 */
  s = s.replace(/^[<（(【「"'`]+/, '').replace(/[>）)】」"'`.,，。；;！!？?]+$/, '');
  return s;
}

function validHttpUrl(raw) {
  try {
    const u = new URL(String(raw));
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
    if (!u.hostname) return '';
    return u.toString();
  } catch (e) {
    return '';
  }
}

/* 供 card.js 匹配正文与卡片使用的同一规范化键 */
function linkKey(raw) {
  return validHttpUrl(normalize(raw));
}

/* 从原始正文提取 markdown 链接 [文字](url)，返回 [{ url, label, file }]，
   按出现顺序去重。只有独占一行的 markdown 链接才生成卡片；同一行里夹带其它文字的
   链接保持原始超链接格式，不转换成卡片。裸 URL、图片 ![alt](url) 与媒体短代码
   （[play]/[Video]/[Music] 等）内的地址也不生成卡片。 */
function extractLinks(text) {
  const src = String(text == null ? '' : text);
  const out = [];
  const seen = new Set();

  /* 先移除媒体短代码整段（含配对与自闭合两种写法） */
  let clean = src.replace(/\[(?:play|video|music|meting)\][\s\S]*?\[\/(?:play|video|music|meting)\]/gi, ' ');
  clean = clean.replace(/\[(?:Video|Music|video|music|meting)[^\]]*\]/gi, ' ');

  function add(urlRaw, labelRaw) {
    const url = validHttpUrl(normalize(urlRaw));
    if (!url || seen.has(url)) return;
    if (IMAGE_EXT.test(url)) return;
    seen.add(url);
    out.push({
      url: url,
      label: normalize(labelRaw || '').slice(0, 120),
      file: FILE_EXT.test(url)
    });
  }

  /* 独占一行判断：整行去掉首尾空白后，必须恰好是一个 markdown 链接（非图片），
     行内夹带其它文字（如「看看 [x](url) 这个网站」）则保持原始格式，不生成卡片。 */
  const lineRe = /^(!?)\[([^\]\n]{0,200})\]\(\s*([^)\s]+)(?:\s+["'][^"']*["'])?\s*\)$/;
  String(clean).split(/\r?\n/).forEach(function (line) {
    const m = line.trim().match(lineRe);
    if (m && !m[1]) add(m[3], m[2]);
  });
  return out;
}

function fileKind(url, filename) {
  const name = String(filename || filenameFromUrl(url || ''));
  if (ARCHIVE_EXT.test(name)) return 'archive';
  if (VIDEO_EXT.test(name)) return 'video';
  if (AUDIO_EXT.test(name)) return 'audio';
  if (DOC_EXT.test(name)) return 'doc';
  if (FILE_EXT.test(name)) return 'file';
  return '';
}

function filenameFromUrl(url) {
  try {
    const u = new URL(url);
    const seg = decodeURIComponent(u.pathname.split('/').filter(Boolean).pop() || '');
    return seg.slice(0, 160) || u.hostname;
  } catch (e) {
    return String(url).slice(0, 160);
  }
}

function decodeEntities(s) {
  return String(s == null ? '' : s)
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;|&#x27;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&nbsp;/gi, ' ')
    .trim();
}

function metaContent(html, keys) {
  for (let i = 0; i < keys.length; i += 1) {
    const key = keys[i];
    const re = new RegExp('<meta[^>]+(?:property|name)=["\']' + key + '["\'][^>]*>', 'gi');
    let m;
    while ((m = re.exec(html)) !== null) {
      const tag = m[0];
      const c = tag.match(/content=["']([^"']*)["']/i);
      if (c && decodeEntities(c[1])) return decodeEntities(c[1]);
    }
  }
  return '';
}

function titleOf(html) {
  const og = metaContent(html, ['og:title', 'twitter:title']);
  if (og) return og;
  const m = html.match(/<title[^>]*>([\s\S]{1,300}?)<\/title>/i);
  return decodeEntities(m ? m[1] : '');
}

function descriptionOf(html) {
  const og = metaContent(html, ['og:description', 'description', 'twitter:description']);
  return og.replace(/\s+/g, ' ').slice(0, 160);
}

function iconOf(html, base) {
  const re = /<link[^>]+rel=["'][^"']*(?:apple-touch-icon|shortcut icon|icon)[^"']*["'][^>]*>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const h = m[0].match(/href=["']([^"']+)["']/i);
    if (!h) continue;
    let v = decodeEntities(h[1]);
    if (!v || /^data:/i.test(v)) continue;
    try { v = new URL(v, base).toString(); } catch (e) { continue; }
    if (/^https?:\/\//i.test(v)) return v;
  }
  try { return new URL('/favicon.ico', base).toString(); } catch (e) { return ''; }
}

function iconMime(contentType, url) {
  const ct = String(contentType || '').toLowerCase().split(';')[0].trim();
  if (/^image\//.test(ct)) return ct;
  const ext = (String(url).match(/\.(png|ico|jpe?g|gif|webp|svg)(?:[?#]|$)/i) || [])[1];
  if (!ext) return '';
  const e = ext.toLowerCase();
  if (e === 'svg') return 'image/svg+xml';
  if (e === 'ico') return 'image/x-icon';
  if (e === 'jpg' || e === 'jpeg') return 'image/jpeg';
  return 'image/' + e;
}

/* 服务端在 SSRF 防护下拉取 favicon 并转 data URI。浏览器直连目标图标常被跨域/
   防盗链/混合内容拦截，代理后可稳定显示；失败返回空串，前端隐藏图标位。 */
async function fetchIconDataUri(iconUrl) {
  if (!iconUrl || !/^https?:\/\//i.test(iconUrl)) return '';
  const controller = new AbortController();
  const timer = setTimeout(function () { controller.abort(); }, 6000);
  try {
    const resp = await fetchGuarded(iconUrl, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; FriendCircleLinkPreview/1.0)' },
      signal: controller.signal
    }, 4, '站点图标');
    if (!resp.ok) return '';
    const buf = Buffer.from(await resp.arrayBuffer());
    if (!buf.length || buf.length > 256 * 1024) return '';
    const mime = iconMime(resp.headers.get('content-type'), iconUrl);
    if (!mime) return '';
    return 'data:' + mime + ';base64,' + buf.toString('base64');
  } catch (e) {
    return '';
  } finally {
    clearTimeout(timer);
  }
}

/* 判定是否为下载文件：扩展名 + 响应头（Content-Disposition / Content-Type） */
function isDownloadResponse(resp, url) {
  const byExt = FILE_EXT.test(url);
  const cd = String(resp.headers.get('content-disposition') || '');
  if (/^\s*attachment\b/i.test(cd)) return true;
  const ct = String(resp.headers.get('content-type') || '').toLowerCase();
  if (/^(?:application\/octet-stream|application\/zip|application\/x-|application\/pdf|application\/msword|application\/vnd\.|video\/|audio\/)/.test(ct)) return true;
  if (ct && !/^(?:text\/html|application\/xhtml\+xml|text\/)/.test(ct) && byExt) return true;
  return byExt && !/^(?:text\/html|application\/xhtml\+xml)/.test(ct);
}

function cacheGet(url) {
  const hit = cache.get(url);
  if (!hit) return null;
  const ttl = hit.value && hit.value.failed ? CACHE_TTL_FAIL : CACHE_TTL;
  if (Date.now() - hit.at > ttl) { cache.delete(url); return null; }
  return hit.value;
}

function cacheSet(url, value) {
  cache.set(url, { at: Date.now(), value: value });
  if (cache.size > CACHE_MAX) {
    const first = cache.keys().next();
    if (!first.done) cache.delete(first.value);
  }
}

/* 把底层异常映射为用户可读的失败原因，便于排查是超时 / 解析失败 / 被拦截 */
function failureReason(e) {
  const msg = String(e && e.message ? e.message : e || '');
  if (/abort|timeout|超时|aborted/i.test(msg)) return '预览超时，请稍后重试';
  if (/解析|ENOTFOUND|EAI_AGAIN|lookup/i.test(msg)) return '域名解析失败';
  if (/内网|保留地址|主机|不允许|SSRF/i.test(msg)) return '该地址不允许访问';
  if (/证书|certificate|TLS|SSL/i.test(msg)) return '站点证书异常';
  return '预览加载失败';
}

/* 抓取单个 URL 的预览信息；失败时返回降级结果，不抛异常给调用方 */
async function fetchLinkMeta(rawUrl) {
  const url = validHttpUrl(normalize(rawUrl));
  if (!url) return { ok: false, error: '链接格式不正确' };
  const cached = cacheGet(url);
  if (cached) return cached;

  const base = { ok: true, url: url, kind: 'web', title: '', description: '', icon: '', name: '' };
  const fallbackName = filenameFromUrl(url);
  try {
    const controller = new AbortController();
    const timer = setTimeout(function () { controller.abort(); }, 8000);
    let resp;
    try {
      resp = await fetchGuarded(url, { method: 'GET', headers: { 'Accept': 'text/html,application/xhtml+xml,*/*' }, signal: controller.signal }, 4);
    } finally {
      clearTimeout(timer);
    }
    const finalUrl = resp.url || url;
    if (isDownloadResponse(resp, url)) {
      const name = String(resp.headers.get('content-disposition') || '').match(/filename\*?=(?:UTF-8''|"?)([^";]+)/i);
      let decodedName = '';
      if (name) { try { decodedName = decodeURIComponent(name[1]); } catch (e) { decodedName = name[1]; } }
      const value = Object.assign({}, base, {
        kind: 'file',
        name: decodedName || fallbackName,
        fileKind: fileKind(url, fallbackName) || 'file'
      });
      cacheSet(url, value);
      return value;
    }
    const html = (await resp.text()).slice(0, 600000);
    let icon = '';
    try { icon = await fetchIconDataUri(iconOf(html, finalUrl)); } catch (e) { icon = ''; }
    const value = Object.assign({}, base, {
      title: titleOf(html) || filenameFromUrl(finalUrl),
      description: descriptionOf(html),
      icon: icon
    });
    cacheSet(url, value);
    return value;
  } catch (e) {
    const value = Object.assign({}, base, {
      title: fallbackName,
      description: failureReason(e),
      error: e && e.message ? e.message : '抓取失败',
      failed: true
    });
    cacheSet(url, value);
    return value;
  }
}

/* 生成单个长条卡片占位 HTML；网页卡片由前端异步填充，文件卡片直接渲染 */
function linkCardHtml(item) {
  const url = item.url;
  if (item.file) {
    const name = filenameFromUrl(url);
    const kind = fileKind(url, name) || 'file';
    return '<a class="fc-link-card fc-link-file" href="' + esc(url) + '" target="_blank" rel="noopener noreferrer nofollow" data-file-kind="' + kind + '" title="' + esc(name) + '">'
      + '<span class="fc-link-card-icon fc-link-file-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><polyline points="14 2 14 8 20 8" /></svg></span>'
      + '<span class="fc-link-card-main"><span class="fc-link-card-title">' + esc(name) + '</span><span class="fc-link-card-desc">文件下载</span></span>'
      + '<span class="fc-link-card-action"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" /></svg></span>'
      + '</a>';
  }
  const label = item.label || filenameFromUrl(url);
  return '<a class="fc-link-card fc-link-web" href="' + esc(url) + '" target="_blank" rel="noopener noreferrer nofollow" data-preview="' + esc(url) + '" title="' + esc(label) + '">'
    + '<span class="fc-link-card-icon fc-link-web-icon"><img alt="" loading="lazy" hidden></span>'
    + '<span class="fc-link-card-main"><span class="fc-link-card-title">' + esc(label) + '</span><span class="fc-link-card-desc"></span></span>'
    + '<span class="fc-link-card-action"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" /><polyline points="15 3 21 3 21 9" /><line x1="10" y1="14" x2="21" y2="3" /></svg></span>'
    + '</a>';
}

/* 生成长条卡片占位 HTML；网页卡片由前端异步填充，文件卡片直接渲染 */
function linkCardsHtml(links) {
  if (!Array.isArray(links) || !links.length) return '';
  return '<div class="fc-link-cards">' + links.map(linkCardHtml).join('') + '</div>';
}

function clearCache() {
  cache.clear();
}

module.exports = {
  extractLinks,
  linkCardHtml,
  linkCardsHtml,
  fetchLinkMeta,
  fileKind,
  filenameFromUrl,
  isDownloadResponse,
  iconMime,
  linkKey,
  clearCache
};
