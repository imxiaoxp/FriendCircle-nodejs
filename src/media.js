'use strict';

const { biliUrlInfo } = require('./bili');
const { resolve: resolveMeting } = require('./meting');
const { esc } = require('./utils');

function parseAtts(text) {
  const atts = {};
  const re = /([\w-]+)\s*=\s*"([^"]*)"|([\w-]+)\s*=\s*'([^']*)'|([\w-]+)\s*=\s*([^\s'"]+)/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    if (m[1]) atts[m[1]] = m[2];
    else if (m[3]) atts[m[3]] = m[4];
    else if (m[5]) atts[m[5]] = m[6];
  }
  return atts;
}

function cleanValue(v) {
  return String(v)
    .replace(/\\\//g, '/')
    .replace(/<[^>]*>/g, '')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&amp;/g, '&')
    .trim();
}

function aplayerHtml(name, artist, url, cover, lrc) {
  return '<div class="aplayer fc-aplayer"'
    + ' data-name="' + esc(name) + '"'
    + ' data-artist="' + esc(artist) + '"'
    + ' data-url="' + esc(url) + '"'
    + ' data-cover="' + esc(cover) + '"'
    + ' data-lrc="' + esc(lrc) + '"></div>';
}

function isUrl(v) {
  return /^(?:https?:)?\/\//i.test(v) || /^\//.test(v);
}

function metingHtml(api) {
  return '<div class="aplayer fc-aplayer fc-aplayer-api" data-api="' + esc(api) + '"></div>';
}

/* [Music url="..."] 中直接写第三方 Meting API 时按接口渲染（需带 server 与 id 查询参数） */
function thirdPartyMetingApi(value) {
  const s = cleanValue(value);
  if (!/^https?:\/\//i.test(s)) return '';
  try {
    const u = new URL(s);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
    if (u.username || u.password) return '';
    if (!u.searchParams.get('server') || !u.searchParams.get('id')) return '';
    u.hash = '';
    return u.toString();
  } catch (e) {
    return '';
  }
}

/* 兼容 WordPress / Hexo 常见的 [meting] 标签与 meting api 地址 */
function metingAttrs(attrs) {
  const a = parseAtts(attrs);
  const value = a.api || a.url || a.meting || (a.server
    ? [a.server, a.type || 'song', a.id || ''].filter(Boolean).join('/')
    : '');
  const r = value ? resolveMeting(cleanValue(value)) : null;
  return r ? metingHtml(r.api) : '';
}

/* B 站视频转本站 MPD：保留链接中的 ?p=N 分集参数 */
function biliMpdUrl(v) {
  const info = biliUrlInfo(v);
  if (!info) return '';
  return '/tools/mpd?bvid=' + encodeURIComponent(info.bvid) + (info.p > 1 ? '&p=' + info.p : '');
}

function mediaParse(html) {
  const parts = String(html).split(/(<pre\b[\s\S]*?<\/pre>|<code\b[\s\S]*?<\/code>)/i);
  return parts.map(function (part) {
    if (/^<(?:pre|code)\b/i.test(part)) return part;
    return mediaParseSegment(part);
  }).join('');
}

function mediaParseSegment(html) {
  let s = String(html);
  if (s.indexOf('[') === -1) return s;

  /* Meting 标签：[meting server="netease" type="song" id="123"] 或 [meting]netease/song/123[/meting] */
  s = s.replace(/\[meting\s*\]\s*([^\[\]\s]+)\s*\[\/meting\]/gi, function (m, value) {
    const r = resolveMeting(cleanValue(value));
    return r ? metingHtml(r.api) : m;
  });
  s = s.replace(/\[meting\s*([^\]]*)\/?\]/gi, function (m, attrs) {
    return metingAttrs(attrs) || m;
  });

  s = s.replace(/\[Music\s*(\{[\s\S]*?\})\s*\/\]/gi, function (m, json) {
    try {
      const d = JSON.parse(cleanValue(json));
      const url = d.url ? cleanValue(d.url) : '';
      if (!url) return m;
      /* url 是 Meting 链接（本站 API / 平台链接 / server/type/id）时按 Meting 渲染 */
      const r = resolveMeting(url);
      if (r) return metingHtml(r.api);
      return aplayerHtml(
        d.name || d.title || '',
        d.artist || d.author || '',
        url,
        d.pic || '',
        d.lrc || ''
      );
    } catch (e) { return m; }
  });

  s = s.replace(/\[Music\s*\]\s*([^\[\]\s]+)\s*\[\/Music\]/gi, function (m, api) {
    const a = cleanValue(api);
    const r = resolveMeting(a);
    if (r) return metingHtml(r.api);
    if (!/^https?:\/\//i.test(a)) return m;
    return metingHtml(a);
  });

  s = s.replace(/\[Music[^\]]*api="([^"]+)"[^\]]*\/\]/gi, function (m, api) {
    const a = cleanValue(api);
    const r = resolveMeting(a);
    if (r) return metingHtml(r.api);
    if (!/^https?:\/\//i.test(a)) return m;
    return metingHtml(a);
  });

  s = s.replace(/\[Music([^\]]*)\]/gi, function (m, attrs) {
    const a = parseAtts(attrs);
    if (a.api || a.meting || a.server) {
      const r = metingAttrs(attrs);
      if (r) return r;
    }
    const url = a.url ? cleanValue(a.url) : '';
    if (!url) return m;
    /* 关键：url 值是 Meting 链接则走 Meting 播放器，否则按普通音频直链渲染 */
    const r = resolveMeting(url);
    if (r) return metingHtml(r.api);
    /* 第三方 Meting API 直链：带 server 与 id 查询参数时按接口渲染 */
    const thirdParty = thirdPartyMetingApi(url);
    if (thirdParty) return metingHtml(thirdParty);
    return aplayerHtml(
      a.title ? cleanValue(a.title) : '',
      a.author ? cleanValue(a.author) : '',
      url,
      a.pic ? cleanValue(a.pic) : '',
      a.lrc ? cleanValue(a.lrc) : ''
    );
  });

  s = s.replace(/\[(?:play|video)\]([\s\S]*?)\[\/(?:play|video)\]/gi, function (m, inner) {
    const cleaned = inner.replace(/<br\s*\/?>/gi, '\n');
    const urls = [];
    const titles = [];
    cleaned.split(/\s*\n\s*/).forEach(function (line) {
      line = cleanValue(line.replace(/｜/g, '|'));
      if (!line) return;
      let title = '';
      let url = line;
      if (line.indexOf('|') !== -1) {
        const idx = line.indexOf('|');
        const left = line.slice(0, idx).trim();
        const right = line.slice(idx + 1).trim();
        if (isUrl(right)) { url = right; title = left; }
        else if (isUrl(left)) { url = left; title = right; }
      }
      if (isUrl(url)) {
        const mpd = biliMpdUrl(url);
        /* B 站视频转本站 MPD：dash.js 同时加载 1080P 画面与音轨，同步播放 */
        if (mpd) url = mpd;
        urls.push(url); titles.push(title);
      }
    });
    if (!urls.length) return m;
    const urlsAttr = urls.map(function (u) { return esc(u); }).join('&#10;');
    if (urls.length === 1) {
      return '<div class="play-player-wrapper"><div class="fc-video" data-url="' + esc(urls[0]) + '" data-urls="' + urlsAttr + '"></div></div>';
    }
    let out = '<div class="play-container"><div class="play-player-wrapper">'
      + '<div class="fc-video" data-url="' + esc(urls[0]) + '" data-urls="' + urlsAttr + '"></div></div>'
      + '<div class="video-tabs">';
    urls.forEach(function (u, i) {
      const label = titles[i] || String(i + 1);
      out += '<span class="video-tab' + (i === 0 ? ' active' : '') + '" data-url="' + esc(u) + '" title="' + esc(label) + '">' + esc(label) + '</span>';
    });
    return out + '</div></div>';
  });

  s = s.replace(/\[Video([^\]]*)\]/gi, function (m, attrs) {
    const a = parseAtts(attrs);
    let url = a.url ? cleanValue(a.url) : '';
    if (!url) return m;
    const mpd = biliMpdUrl(url);
    if (mpd) url = mpd;
    const pic = a.pic ? cleanValue(a.pic) : '';
    return '<div class="play-player-wrapper"><div class="fc-video" data-url="' + esc(url) + '"'
      + (pic ? ' data-pic="' + esc(pic) + '"' : '') + '></div></div>';
  });

  s = s.replace(/\[\/?Meting\]/gi, '');
  return s;
}

function extractDivBlock(content, marker) {
  const pos = content.indexOf(marker);
  if (pos < 0) return '';
  let depth = 0;
  let offset = pos;
  while (offset < content.length) {
    const open = content.indexOf('<div', offset);
    const close = content.indexOf('</div>', offset);
    if (close === -1) break;
    if (open !== -1 && open < close) {
      depth++;
      offset = open + 4;
    } else {
      depth--;
      offset = close + 6;
      if (depth === 0) return content.slice(pos, offset);
    }
  }
  return '';
}

function extractPlayers(content) {
  const markers = ['<div class="aplayer', '<div class="play-container', '<div class="play-player-wrapper', '<div class="fc-video'];
  let html = '';
  let clean = String(content);
  for (;;) {
    let found = '';
    for (let i = 0; i < markers.length; i++) {
      const block = extractDivBlock(clean, markers[i]);
      if (block) { found = block; break; }
    }
    if (!found) break;
    html += found + '\n';
    clean = clean.split(found).join('');
  }
  return [html, clean];
}

function linkBlank(html) {
  if (String(html).indexOf('<a') === -1) return html;
  return String(html).replace(/<a\s([^>]*)>/gi, function (m, attrs) {
    /* 站内锚点（如脚注跳转）保持当前页面 */
    if (/target=/i.test(attrs) || /\bhref\s*=\s*["']#/i.test(attrs)) return m;
    return '<a ' + attrs + ' target="_blank" rel="noopener noreferrer nofollow">';
  });
}

function momentText(html, keepBlocks) {
  let s = String(html);
  s = s.replace(/<table\b[\s\S]*?<\/table\s*>/gi, '');
  s = s.replace(/<(script|style|iframe|object|embed|video|audio)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '');
  s = s.replace(/<(script|style|iframe|object|embed|video|audio|input|button|form)\b[^>]*\/?>/gi, '');
  const blocks = keepBlocks
    ? 'p|div|h[1-6]|li|blockquote|section|article'
    : 'p|div|h[1-6]|li|blockquote|pre|section|article';
  s = s.replace(new RegExp('</(?:' + blocks + ')>', 'gi'), '<br>');
  const allowed = ['b', 'strong', 'i', 'em', 'u', 's', 'del', 'strike', 'code', 'mark', 'span', 'a', 'sub', 'sup', 'small', 'br', 'pre'];
  s = s.replace(/<\/?([a-zA-Z][a-zA-Z0-9]*)\b[^>]*>/g, function (m, tag) {
    return allowed.indexOf(tag.toLowerCase()) !== -1 ? m : '';
  });
  s = linkBlank(s.trim());
  s = s.replace(/^(?:\s*<br>\s*)+/, '').replace(/(?:\s*<br>\s*)+$/, '');
  return s;
}

function images(content, limit) {
  const out = [];
  const re = /<img[^>]*\ssrc="([^"]*)"[^>]*>/gi;
  let m;
  while ((m = re.exec(String(content))) !== null) {
    out.push(m[1]);
    if (limit && out.length >= limit) break;
  }
  return out;
}

module.exports = {
  parseAtts,
  cleanValue,
  aplayerHtml,
  isUrl,
  mediaParse,
  mediaParseSegment,
  extractDivBlock,
  extractPlayers,
  linkBlank,
  momentText,
  images
};
