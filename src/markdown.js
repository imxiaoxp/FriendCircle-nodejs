'use strict';

const { sanitizeHtml, safeUrl } = require('./sanitize');
const { esc } = require('./utils');

function mdEscape(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function mdInline(text) {
  if (!text) return '';
  const codes = [];
  const tags = [];
  let s = String(text);

  /* 行内代码先占位，避免内部符号被继续解析 */
  s = s.replace(/`([^`\n]+)`/g, function (m, code) {
    codes.push(code);
    return '\u0000C' + (codes.length - 1) + '\u0000';
  });

  /* 已有 HTML 标签占位，避免属性被误处理 */
  s = s.replace(/<\/?[a-zA-Z][^>]*>/g, function (m) {
    tags.push(m);
    return '\u0000H' + (tags.length - 1) + '\u0000';
  });

  /* URL 允许一层括号（如 javascript:alert(1) 会被后续协议过滤），避免吞掉相邻链接 */
  s = s.replace(/!\[([^\]]*)\]\(\s*((?:[^()\s]|\([^()]*\))+)(?:\s+["']([^"']*)["'])?\s*\)/g, function (m, alt, url, title) {
    const safe = safeUrl(url, 'src');
    if (!safe) return '';
    return '<img src="' + esc(safe) + '" alt="' + esc(alt) + '"' + (title ? ' title="' + esc(title) + '"' : '') + '>';
  });
  s = s.replace(/\[([^\]]+)\]\(\s*((?:[^()\s]|\([^()]*\))+)(?:\s+["']([^"']*)["'])?\s*\)/g, function (m, label, url, title) {
    const safe = safeUrl(url, 'href');
    if (!safe) return label;
    return '<a href="' + esc(safe) + '" target="_blank" rel="noopener noreferrer nofollow"'
      + (title ? ' title="' + esc(title) + '"' : '') + '>' + label + '</a>';
  });

  /* 脚注引用：[^id] → 上标编号（按首次出现顺序编号） */
  if (mdFnCtx) {
    s = s.replace(/\[\^([^\]\s]+)\]/g, function (m, id) {
      if (!Object.prototype.hasOwnProperty.call(mdFnCtx.map, id)) return m;
      let n = mdFnCtx.used.indexOf(id);
      if (n === -1) {
        mdFnCtx.used.push(id);
        n = mdFnCtx.used.length - 1;
      }
      return '<sup class="fc-fn-ref" id="fnref-' + esc(id) + '"><a href="#fn-' + esc(id) + '">[' + (n + 1) + ']</a></sup>';
    });
  }

  s = s.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/__([^_\n]+)__/g, '<strong>$1</strong>');
  s = s.replace(/~~([^~\n]+)~~/g, '<del>$1</del>');
  s = s.replace(/(^|[^*\w])\*([^*\n]+)\*/g, '$1<em>$2</em>');
  s = s.replace(/(^|[^_\w])_([^_\n]+)_/g, '$1<em>$2</em>');

  s = s.replace(/\u0000H(\d+)\u0000/g, function (m, i) { return tags[Number(i)]; });
  s = s.replace(/\u0000C(\d+)\u0000/g, function (m, i) { return '<code>' + mdEscape(codes[Number(i)]) + '</code>'; });
  return s;
}

function mdIsBlockStart(line) {
  const t = line.trim();
  return t === ''
    || /^```/.test(t)
    || /^#{1,6}\s+/.test(t)
    || /^(?:[-*+]|\d+[.)])\s+/.test(t)
    || /^>\s?/.test(t)
    || /^(?:-\s*){3,}$/.test(t)
    || /^\s*\|.*\|\s*$/.test(t)
    || /^(?:\*\s*){3,}$/.test(t)
    || /^(?:_\s*){3,}$/.test(t)
    || t.charAt(0) === '<'
    || /^\u0000B\d+\u0000$/.test(t);
}

/* 多行原生 HTML 块整体保护，避免被 Markdown 行解析拆断（例如播放器容器） */
function mdProtectHtmlBlocks(text, blocks) {
  const tags = 'div|table|figure|section|article|details|iframe|video|audio|ul|ol|blockquote|form|fieldset';
  const startRe = new RegExp('^\\s*<(' + tags + ')\\b', 'i');
  const lines = text.split('\n');
  const out = [];
  let i = 0;
  while (i < lines.length) {
    const m = lines[i].match(startRe);
    if (!m) { out.push(lines[i]); i++; continue; }
    const tag = m[1].toLowerCase();
    const openRe = new RegExp('<' + tag + '\\b', 'gi');
    const closeRe = new RegExp('</' + tag + '\\s*>', 'gi');
    let depth = 0;
    let j = i;
    let ended = false;
    for (; j < lines.length; j++) {
      const opens = (lines[j].match(openRe) || []).length;
      const closes = (lines[j].match(closeRe) || []).length;
      depth += opens - closes;
      if (depth <= 0 && (opens || closes)) { ended = true; break; }
    }
    if (ended) {
      blocks.push(lines.slice(i, j + 1).join('\n'));
      out.push('\u0000B' + (blocks.length - 1) + '\u0000');
      i = j + 1;
    } else {
      out.push(lines[i]);
      i++;
    }
  }
  return out.join('\n');
}

/* 脚注上下文：markdownToHtml 渲染期间有效 */
let mdFnCtx = null;

/* 收集 [^id]: 说明 定义（跳过代码块），返回去掉定义后的文本 */
function collectFootnotes(src) {
  const map = {};
  const order = [];
  const kept = [];
  let inFence = false;
  src.split('\n').forEach(function (line) {
    if (/^\s*```/.test(line)) { inFence = !inFence; kept.push(line); return; }
    if (!inFence) {
      const m = line.match(/^\[\^([^\]\s]+)\]:[ \t]*(.+?)\s*$/);
      if (m) {
        if (!Object.prototype.hasOwnProperty.call(map, m[1])) { map[m[1]] = m[2]; order.push(m[1]); }
        kept.push('');
        return;
      }
    }
    kept.push(line);
  });
  return { text: kept.join('\n'), map: map, order: order };
}

/* 脚注列表：只输出正文中引用过的条目，编号与引用顺序一致 */
function footnoteHtml(ctx) {
  if (!ctx.used.length) return '';
  const items = ctx.used.map(function (id) {
    return '<li id="fn-' + esc(id) + '"><span>' + mdInline(ctx.map[id]) + '</span>'
      + ' <a class="fc-fn-back" href="#fnref-' + esc(id) + '" aria-label="返回正文">↩</a></li>';
  }).join('');
  return '<section class="fc-footnotes"><h4>脚注</h4><ol>' + items + '</ol></section>';
}

/* 允许 Markdown 与 HTML / 短代码混排：HTML 块原样保留，Markdown 块正常转换 */
function markdownToHtml(src) {
  if (mdFnCtx) return mdRender(src);
  const fn = collectFootnotes(String(src == null ? '' : src).replace(/\r\n?/g, '\n'));
  const ctx = { map: fn.map, order: fn.order, used: [] };
  mdFnCtx = ctx;
  let html;
  try {
    html = mdRender(fn.text);
  } finally {
    mdFnCtx = null;
  }
  return sanitizeHtml(html + footnoteHtml(ctx));
}

function mdRender(src) {
  let s = String(src == null ? '' : src).replace(/\r\n?/g, '\n');
  const blocks = [];
  s = s.replace(/<(pre|script|style|textarea)\b[\s\S]*?<\/\1\s*>/gi, function (m) {
    blocks.push(m);
    return '\u0000B' + (blocks.length - 1) + '\u0000';
  });
  s = mdProtectHtmlBlocks(s, blocks);

  const lines = s.split('\n');
  const out = [];
  let i = 0;

  const splitRow = function (line) {
    let t = String(line).trim();
    if (t.charAt(0) === '|') t = t.slice(1);
    if (t.charAt(t.length - 1) === '|') t = t.slice(0, -1);
    return t.split('|').map(function (c) { return c.trim(); });
  };
  const isTableSep = function (line) {
    return /^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(line);
  };

  const indentOf = function (l) {
    return l.replace(/\t/g, '  ').match(/^\s*/)[0].length;
  };
  const isListLine = function (l) {
    return /^\s*(?:[-*+]|\d+[.)])\s+/.test(l);
  };
  const listTypeOf = function (l) {
    return /^\s*\d+[.)]\s+/.test(l) ? 'ol' : 'ul';
  };
  /* 有序列表保留书写时的起始编号，例如从 3. 开始应渲染为 3、4、5 */
  const listStartOf = function (l) {
    const m = l.match(/^\s*(\d+)[.)]\s+/);
    if (!m) return 1;
    return Math.max(0, parseInt(m[1], 10) || 0);
  };
  const renderLi = function (item) {
    const task = item.match(/^\[([ xX])\]\s+([\s\S]*)$/);
    if (task) {
      return '<li class="fc-task"><input type="checkbox" disabled' + (task[1].toLowerCase() === 'x' ? ' checked' : '') + '> ' + mdInline(task[2]) + '</li>';
    }
    return '<li>' + mdInline(item) + '</li>';
  };
  /* 按缩进递归解析列表：更深缩进归入上一个 li，遇到更浅缩进或换类型即结束 */
  const parseList = function (idx, base) {
    const type = listTypeOf(lines[idx]);
    const start = type === 'ol' ? listStartOf(lines[idx]) : 1;
    let html = '<' + type + (type === 'ol' && start !== 1 ? ' start="' + start + '"' : '') + '>';
    while (idx < lines.length && isListLine(lines[idx])) {
      const ind = indentOf(lines[idx]);
      if (ind < base) break;
      if (ind > base) {
        const sub = parseList(idx, ind);
        html = html.replace(/<\/li>$/, '') + sub.html + '</li>';
        idx = sub.idx;
        continue;
      }
      if (listTypeOf(lines[idx]) !== type) break;
      html += renderLi(lines[idx].replace(/^\s*(?:[-*+]|\d+[.)])\s+/, ''));
      idx++;
    }
    return { html: html + '</' + type + '>', idx: idx };
  };

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (trimmed === '') { i++; continue; }

    const blockOnly = trimmed.match(/^\u0000B(\d+)\u0000$/);
    if (blockOnly) {
      out.push(blocks[Number(blockOnly[1])]);
      i++;
      continue;
    }

    const fence = line.match(/^\s*```\s*([\w+#.-]*)\s*$/);
    if (fence) {
      const lang = fence[1];
      const buf = [];
      i++;
      while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) {
        buf.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      out.push('<pre><code' + (lang ? ' class="language-' + esc(lang) + '"' : '') + '>'
        + mdEscape(buf.join('\n')) + '</code></pre>');
      continue;
    }

    const heading = line.match(/^\s*(#{1,6})\s+(.*?)\s*#*\s*$/);
    if (heading) {
      const level = heading[1].length;
      out.push('<h' + level + '>' + mdInline(heading[2]) + '</h' + level + '>');
      i++;
      continue;
    }

    if (/^\s*(?:-\s*){3,}$/.test(line) || /^\s*(?:\*\s*){3,}$/.test(line) || /^\s*(?:_\s*){3,}$/.test(line)) {
      out.push('<hr>');
      i++;
      continue;
    }

    if (line.indexOf('|') !== -1 && i + 1 < lines.length && isTableSep(lines[i + 1])) {
      const heads = splitRow(line);
      const aligns = splitRow(lines[i + 1]).map(function (c) {
        const left = c.charAt(0) === ':';
        const right = c.charAt(c.length - 1) === ':';
        return left && right ? 'center' : right ? 'right' : left ? 'left' : '';
      });
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].trim() !== '' && lines[i].indexOf('|') !== -1) {
        rows.push(splitRow(lines[i]));
        i++;
      }
      let table = '<table><thead><tr>' + heads.map(function (h, k) {
        return '<th' + (aligns[k] ? ' style="text-align:' + aligns[k] + '"' : '') + '>' + mdInline(h) + '</th>';
      }).join('') + '</tr></thead>';
      if (rows.length) {
        table += '<tbody>' + rows.map(function (r) {
          return '<tr>' + heads.map(function (h, k) {
            return '<td' + (aligns[k] ? ' style="text-align:' + aligns[k] + '"' : '') + '>' + mdInline(r[k] || '') + '</td>';
          }).join('') + '</tr>';
        }).join('') + '</tbody>';
      }
      out.push('<div class="fc-table-wrap">' + table + '</table></div>');
      continue;
    }

    if (/^\s*>\s?/.test(line)) {
      const buf = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        buf.push(lines[i].replace(/^\s*>\s?/, ''));
        i++;
      }
      out.push('<blockquote>' + markdownToHtml(buf.join('\n')) + '</blockquote>');
      continue;
    }

    if (isListLine(line)) {
      const r = parseList(i, indentOf(line));
      out.push(r.html);
      i = r.idx;
      continue;
    }

    /* 原生 HTML 行原样输出，交给已有模板与短代码逻辑处理 */
    if (trimmed.charAt(0) === '<') {
      out.push(line);
      i++;
      continue;
    }

    const buf = [];
    while (i < lines.length && !mdIsBlockStart(lines[i])) {
      buf.push(lines[i].trim());
      i++;
    }
    if (buf.length) out.push('<p>' + mdInline(buf.join(' ')) + '</p>');
  }

  return out.join('\n').replace(/\u0000B(\d+)\u0000/g, function (m, idx) {
    return blocks[Number(idx)];
  });
}

module.exports = {
  mdEscape,
  mdInline,
  mdIsBlockStart,
  mdProtectHtmlBlocks,
  mdFnCtx,
  collectFootnotes,
  footnoteHtml,
  markdownToHtml,
  mdRender
};
