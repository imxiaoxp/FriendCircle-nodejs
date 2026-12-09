'use strict';

/* 轻量 HTML 白名单净化：零依赖，用于正文渲染。
   保留 Markdown 结构与本站短代码生成的播放器属性，剔除脚本、事件属性与危险协议。 */

const { esc } = require('./utils');

const ALLOWED_TAGS = new Set([
  'p', 'br', 'hr', 'div', 'span', 'section', 'article', 'figure', 'figcaption',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'pre', 'code',
  'ul', 'ol', 'li', 'table', 'thead', 'tbody', 'tr', 'th', 'td',
  'b', 'strong', 'i', 'em', 'u', 's', 'del', 'strike', 'mark', 'sub', 'sup', 'small',
  'a', 'img', 'video', 'audio', 'source', 'track'
]);

const VOID_TAGS = new Set(['br', 'hr', 'img', 'source', 'track']);

/* 整段移除（含内容）的危险元素 */
const DROP_ELEMENTS = 'script|style|iframe|object|embed|template|svg|math|noscript|form|textarea|frame|frameset|applet|base|link|meta';

const GLOBAL_ATTRS = ['class', 'id', 'title', 'style', 'data-*'];
const TAG_ATTRS = {
  a: ['href', 'target', 'rel', 'name'],
  img: ['src', 'alt', 'width', 'height', 'loading'],
  ol: ['start', 'type'],
  ul: ['type'],
  li: ['value', 'type'],
  td: ['colspan', 'rowspan', 'align'],
  th: ['colspan', 'rowspan', 'align'],
  video: ['src', 'controls', 'autoplay', 'loop', 'muted', 'poster', 'preload', 'playsinline'],
  audio: ['src', 'controls', 'autoplay', 'loop', 'muted', 'preload'],
  source: ['src', 'type'],
  track: ['src', 'type', 'label', 'srclang', 'default']
};

function safeUrl(value, attr) {
  let s = String(value == null ? '' : value).replace(/[\u0000-\u001f\u007f]/g, '').trim();
  if (!s) return '';
  if (/^(?:javascript|vbscript|livescript|mocha|file):/i.test(s)) return '';
  if (/^data:/i.test(s)) {
    if (attr === 'src' && /^data:image\/(?:png|jpe?g|gif|webp);base64,[A-Za-z0-9+/=\s]+$/i.test(s)) {
      return s.replace(/\s/g, '');
    }
    return '';
  }
  if (/^mailto:/i.test(s)) return attr === 'href' && /^mailto:[^\s@]+@[^\s@]+/i.test(s) ? s : '';
  if (/^https?:\/\//i.test(s)) return s;  // 明确放行 http(s)
  if (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(s)) return '';  // 其他未知协议一律拒绝
  return s;  // 协议相对、相对路径
}

/* 短代码生成的属性已 esc 过一次，净化时需先还原实体，避免 &amp;amp; 双重转义 */
function decodeAttr(value) {
  return String(value).replace(/&(amp|lt|gt|quot|#0?39|#x27|#10|#xa);/gi, function (m, name) {
    const k = name.toLowerCase();
    if (k === 'amp') return '&';
    if (k === 'lt') return '<';
    if (k === 'gt') return '>';
    if (k === 'quot') return '"';
    /* data-urls 用 &#10; 分隔多集地址；必须在此解码，否则后续 esc 会变成 &amp;#10; */
    if (k === '#10' || k === '#xa') return '\n';
    return "'";
  });
}

function safeStyle(value) {
  const s = String(value == null ? '' : value);
  if (/expression\s*\(|-moz-binding\s*:|behavior\s*:|url\s*\(\s*['"]?\s*(?:javascript|vbscript|data):/i.test(s)) return '';
  return s;
}

function sanitizeAttrs(tag, raw) {
  const out = [];
  const re = /([:\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;
  const allowed = GLOBAL_ATTRS.concat(TAG_ATTRS[tag] || []);
  let m;
  while ((m = re.exec(raw)) !== null) {
    const name = m[1].toLowerCase();
    let value = decodeAttr(m[2] !== undefined ? m[2] : (m[3] !== undefined ? m[3] : (m[4] || '')));
    if (/^on[a-z]+$/.test(name) || name === 'srcdoc' || name === 'formaction' || name === 'xlink:href') continue;
    const okay = allowed.some(function (a) {
      return a === name || (a === 'data-*' && /^data-[a-z0-9_-]+$/i.test(name));
    });
    if (!okay) continue;
    if (name === 'href' || name === 'src' || name === 'poster') {
      value = safeUrl(value, name);
      if (!value) continue;
    } else if (name === 'start' || name === 'value') {
      /* 有序列表起始编号，仅允许整数 */
      if (!/^-?\d+$/.test(value.trim())) continue;
      value = value.trim();
    } else if (name === 'style') {
      value = safeStyle(value);
      if (!value.trim()) continue;
    }
    /* 换行还原为实体，避免 esc 把 & 转义成 &amp; 导致浏览器读到字面 &#10; */
    out.push(' ' + name + '="' + esc(value).replace(/\n/g, '&#10;') + '"');
  }
  return out.join('');
}

function sanitizeHtml(html) {
  let s = String(html == null ? '' : html);
  s = s.replace(/<!--[\s\S]*?-->/g, '').replace(/<\?[\s\S]*?\?>/g, '').replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, '');

  let prev;
  do {
    prev = s;
    s = s.replace(new RegExp('<(' + DROP_ELEMENTS + ')\\b[^>]*>[\\s\\S]*?<\\/\\1\\s*>', 'gi'), '');
    s = s.replace(new RegExp('<(' + DROP_ELEMENTS + ')\\b[^>]*\\/?>', 'gi'), '');
  } while (s !== prev);

  return s.replace(/<\/?([a-zA-Z][a-zA-Z0-9]*)\b([^>]*)>/g, function (full, rawTag, rawAttrs) {
    const tag = rawTag.toLowerCase();
    if (!ALLOWED_TAGS.has(tag)) return '';
    if (full.charAt(1) === '/') return VOID_TAGS.has(tag) ? '' : '</' + tag + '>';
    const selfClosing = /\/\s*$/.test(rawAttrs);
    const attrs = sanitizeAttrs(tag, rawAttrs.replace(/\/\s*$/, ''));
    return '<' + tag + attrs + (selfClosing ? ' />' : '>');
  });
}

module.exports = {
  sanitizeHtml,
  safeUrl
};
