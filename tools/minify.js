'use strict';

/* 零依赖 JS / CSS 格式化与压缩工具。
   源码 public/app.js、public/style.css 保持可读格式；
   构建时由 tools/build.js 调用 minifyJs / minifyCss 压缩写入 dist/public/。 */

const fs = require('node:fs');
const path = require('node:path');

/* ---------------- JS 词法分析 ---------------- */

const WORD_RE = /^[A-Za-z_$][A-Za-z0-9_$]*/;
const NUM_RE = /^(?:0[xX][0-9a-fA-F]+n?|0[bB][01]+n?|0[oO][0-7]+n?|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?n?)/;
const PUNCTS = [
  '>>>=', '===', '!==', '>>>', '**=', '<<=', '>>=', '&&=', '||=', '??=',
  '...', '=>', '?.', '??', '++', '--', '+=', '-=', '*=', '/=', '%=', '&=',
  '|=', '^=', '==', '!=', '<=', '>=', '&&', '||', '<<', '>>', '**',
  '{', '}', '(', ')', '[', ']', ';', ',', ':', '.', '?', '!', '~', '+', '-',
  '*', '/', '%', '&', '|', '^', '<', '>', '='
];

const REGEX_PREV_WORDS = new Set([
  'return', 'throw', 'case', 'delete', 'void', 'typeof', 'in', 'instanceof',
  'new', 'yield', 'await', 'of', 'do', 'else'
]);
const REGEX_PREV_PUNCTS = new Set([
  '(', '[', '{', ',', ';', ':', '=', '!', '?', '+', '-', '*', '/', '%', '&',
  '|', '^', '~', '<', '>', '=>', '&&', '||', '??', '===', '!==', '==', '!=',
  '<=', '>=', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<', '>>',
  '>>>', '**', '&&=', '||=', '??=', '...'
]);
const CONTINUATION_PUNCTS = new Set([
  '.', '?.', '[', '(', ',', ':', ';', '=', '+=', '-=', '*=', '/=', '%=',
  '&=', '|=', '^=', '<<=', '>>=', '>>>=', '**=', '&&=', '||=', '??=', '+',
  '-', '*', '/', '%', '&', '|', '^', '<', '>', '<=', '>=', '==', '!=', '===',
  '!==', '&&', '||', '??', '?', '=>', '++', '--', '>>>', '>>', '<<', '**'
]);
const SPACE_AFTER_KEYWORDS = new Set([
  'var', 'let', 'const', 'function', 'class', 'if', 'else', 'for', 'while',
  'do', 'switch', 'case', 'default', 'try', 'catch', 'finally', 'return',
  'throw', 'new', 'delete', 'void', 'typeof', 'instanceof', 'in', 'of',
  'yield', 'await', 'async', 'extends', 'import', 'export', 'from', 'as'
]);
const BINARY_PUNCTS = new Set([
  '=', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<=', '>>=', '>>>=',
  '**=', '&&=', '||=', '??=', '==', '!=', '===', '!==', '<', '>', '<=', '>=',
  '&&', '||', '??', '+', '-', '*', '/', '%', '&', '|', '^', '<<', '>>', '>>>',
  '**', '=>', '?', ':'
]);

function canStartRegex(prev) {
  if (!prev) return true;
  if (prev.t === 'word') return REGEX_PREV_WORDS.has(prev.v);
  if (prev.t === 'punct') return REGEX_PREV_PUNCTS.has(prev.v);
  return false;
}

function tokenizeJs(src) {
  const out = [];
  const n = src.length;
  let i = 0;
  let prev = null;
  while (i < n) {
    const ch = src[i];
    /* 空白 */
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n' || ch === '\f' || ch === '\v') {
      i += 1;
      continue;
    }
    /* 注释 */
    if (ch === '/' && src[i + 1] === '/') {
      i += 2;
      while (i < n && src[i] !== '\n') i += 1;
      continue;
    }
    if (ch === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2);
      i = end === -1 ? n : end + 2;
      continue;
    }
    /* 字符串 */
    if (ch === '"' || ch === "'") {
      const quote = ch;
      let j = i + 1;
      while (j < n) {
        if (src[j] === '\\') { j += 2; continue; }
        if (src[j] === quote || src[j] === '\n') { j += 1; break; }
        j += 1;
      }
      const tok = { t: 'str', v: src.slice(i, j) };
      out.push(tok);
      prev = tok;
      i = j;
      continue;
    }
    /* 模板字面量（整体作为一个 token，保留内部空白与 ${} 表达式） */
    if (ch === '`') {
      let j = i + 1;
      while (j < n) {
        if (src[j] === '\\') { j += 2; continue; }
        if (src[j] === '$' && src[j + 1] === '{') {
          let depth = 1;
          j += 2;
          while (j < n && depth > 0) {
            const c = src[j];
            if (c === '\\') { j += 2; continue; }
            if (c === '"' || c === "'") {
              const q = c;
              j += 1;
              while (j < n) {
                if (src[j] === '\\') { j += 2; continue; }
                if (src[j] === q) { j += 1; break; }
                j += 1;
              }
              continue;
            }
            if (c === '{') depth += 1;
            else if (c === '}') depth -= 1;
            j += 1;
          }
          continue;
        }
        if (src[j] === '`') { j += 1; break; }
        j += 1;
      }
      const tok = { t: 'str', v: src.slice(i, j) };
      out.push(tok);
      prev = tok;
      i = j;
      continue;
    }
    /* 正则字面量 */
    if (ch === '/' && canStartRegex(prev)) {
      let j = i + 1;
      let inClass = false;
      let closed = false;
      while (j < n) {
        const c = src[j];
        if (c === '\\') { j += 2; continue; }
        if (c === '\n') break;
        if (c === '[') inClass = true;
        else if (c === ']') inClass = false;
        else if (c === '/' && !inClass) { j += 1; closed = true; break; }
        j += 1;
      }
      if (closed) {
        while (j < n && /[A-Za-z]/.test(src[j])) j += 1;
        const tok = { t: 'regex', v: src.slice(i, j) };
        out.push(tok);
        prev = tok;
        i = j;
        continue;
      }
    }
    /* 数字 */
    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(src[i + 1] || ''))) {
      const m = NUM_RE.exec(src.slice(i));
      if (m) {
        const tok = { t: 'num', v: m[0] };
        out.push(tok);
        prev = tok;
        i += m[0].length;
        continue;
      }
    }
    /* 标识符 / 关键字 */
    const wm = WORD_RE.exec(src.slice(i));
    if (wm) {
      const tok = { t: 'word', v: wm[0] };
      out.push(tok);
      prev = tok;
      i += wm[0].length;
      continue;
    }
    /* 运算符与标点 */
    let matched = '';
    for (let k = 0; k < PUNCTS.length; k += 1) {
      if (src.startsWith(PUNCTS[k], i)) { matched = PUNCTS[k]; break; }
    }
    if (!matched) throw new Error('JS 词法分析失败，位置 ' + i + '：' + JSON.stringify(src.slice(i, i + 30)));
    const tok = { t: 'punct', v: matched };
    out.push(tok);
    prev = tok;
    i += matched.length;
  }
  return out;
}

/* ---------------- JS 压缩 ---------------- */

function jsNeedsSpace(prev, cur) {
  if (!prev || !cur) return false;
  const a = prev.v;
  const b = cur.v;
  if ((prev.t === 'word' || prev.t === 'num') && (cur.t === 'word' || cur.t === 'num')) return true;
  if (prev.t === 'str' || prev.t === 'regex') {
    if (cur.t === 'word' || cur.t === 'num') return true;
  }
  if (prev.t === 'num' && b === '.') return true;
  if (prev.t === 'word' && REGEX_PREV_WORDS.has(prev.v) && (b === '[' || (cur.t === 'str' && b.charAt(0) === '`'))) return true;
  /* 避免相邻符号粘合成另一个 token 或注释 */
  const last = a.charAt(a.length - 1);
  const first = b.charAt(0);
  if ((last === '+' && first === '+') || (last === '-' && first === '-')) return true;
  if (last === '/' && (first === '/' || first === '*')) return true;
  if (last === '<' && first === '!') return true;
  if (last === '.' && first === '.') return true;
  return false;
}

function minifyJs(src) {
  const toks = tokenizeJs(src);
  let out = '';
  let prev = null;
  for (let i = 0; i < toks.length; i += 1) {
    const cur = toks[i];
    if (prev && jsNeedsSpace(prev, cur)) out += ' ';
    out += cur.v;
    prev = cur;
  }
  return out;
}

/* ---------------- JS 格式化 ---------------- */

function formatJs(src) {
  const toks = tokenizeJs(src);
  const lines = [];
  let line = '';
  let indent = 0;
  let paren = 0;
  let bracket = 0;
  let prev = null;
  let atLineStart = true;

  function flush() {
    if (line.trim()) lines.push(line.replace(/\s+$/, ''));
    startLine();
  }
  function startLine() {
    line = '  '.repeat(indent);
    atLineStart = true;
  }

  function needSpace(a, b) {
    if (!a || !b) return false;
    if (jsNeedsSpace(a, b)) return true;
    if (b.v === ':' && a.t === 'word') return false;
    if (a.v === ',' || a.v === ';') return true;
    if (a.v === ':' && paren === 0) return true;
    if (a.t === 'word' && SPACE_AFTER_KEYWORDS.has(a.v) && b.v !== ';' && b.v !== ',' && b.v !== ')' && b.v !== ']') return true;
    if (b.v === '{' && (a.v === ')' || a.t === 'word')) return true;
    if (a.v === '}' && b.t === 'word') return true;
    if (BINARY_PUNCTS.has(a.v) && a.v !== '++' && a.v !== '--' && a.v !== '!') return true;
    if (BINARY_PUNCTS.has(b.v) && b.v !== '++' && b.v !== '--' && a.v !== '!' && a.v !== '(' && a.v !== '[') return true;
    return false;
  }

  for (let i = 0; i < toks.length; i += 1) {
    const cur = toks[i];
    const next = toks[i + 1] || null;
    if (cur.v === '}') {
      flush();
      indent = Math.max(0, indent - 1);
      startLine();
      line += '}';
      atLineStart = false;
    } else {
      if (!atLineStart && needSpace(prev, cur)) line += ' ';
      line += cur.v;
      atLineStart = false;
    }
    if (cur.v === '(') paren += 1;
    else if (cur.v === ')') paren = Math.max(0, paren - 1);
    else if (cur.v === '[') bracket += 1;
    else if (cur.v === ']') bracket = Math.max(0, bracket - 1);

    if (cur.v === '{') {
      flush();
      indent += 1;
      startLine();
    } else if (cur.v === '}' && next) {
      const keepSameLine = (next.t === 'punct' && CONTINUATION_PUNCTS.has(next.v))
        || (next.t === 'word' && (next.v === 'else' || next.v === 'catch' || next.v === 'finally' || next.v === 'while'));
      if (!keepSameLine) flush();
    } else if (cur.v === ';' && paren === 0 && bracket === 0) {
      flush();
    }
    prev = cur;
  }
  flush();
  return lines.join('\n') + '\n';
}

/* ---------------- CSS 词法分析 ---------------- */

function tokenizeCss(src) {
  const out = [];
  const n = src.length;
  let i = 0;
  while (i < n) {
    const ch = src[i];
    if (ch === '"' || ch === "'") {
      const q = ch;
      let j = i + 1;
      while (j < n) {
        if (src[j] === '\\') { j += 2; continue; }
        if (src[j] === q) { j += 1; break; }
        j += 1;
      }
      out.push({ t: 'str', v: src.slice(i, j) });
      i = j;
      continue;
    }
    if (ch === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2);
      const j = end === -1 ? n : end + 2;
      out.push({ t: 'comment', v: src.slice(i, j) });
      i = j;
      continue;
    }
    if (ch === '{' || ch === '}' || ch === ';' || ch === ':' || ch === ',') {
      out.push({ t: 'punct', v: ch });
      i += 1;
      continue;
    }
    let j = i + 1;
    while (j < n) {
      const c = src[j];
      if (c === '"' || c === "'" || (c === '/' && src[j + 1] === '*')) break;
      if (c === '{' || c === '}' || c === ';' || c === ':' || c === ',') break;
      j += 1;
    }
    out.push({ t: 'raw', v: src.slice(i, j).replace(/\s+/g, ' ').trim() });
    i = j;
  }
  return out;
}

/* ---------------- CSS 压缩 ---------------- */

function minifyCss(src) {
  const toks = tokenizeCss(src);
  let out = '';
  let prev = null;
  for (let i = 0; i < toks.length; i += 1) {
    const cur = toks[i];
    if (cur.t === 'comment') {
      if (cur.v.startsWith('/*!')) out += cur.v;
      continue;
    }
    if (!cur.v) continue;
    if (prev && cur.t === 'raw' && prev.t === 'raw' && /\s$/.test(out) === false) out += ' ';
    if (cur.t === 'punct' && (cur.v === '}' || cur.v === ';' || cur.v === ':' || cur.v === ',')) {
      out = out.replace(/\s+$/, '');
    }
    out += cur.v;
    if (cur.t === 'punct' && (cur.v === '{' || cur.v === '}' || cur.v === ';' || cur.v === ':' || cur.v === ',')) {
      out = out.replace(/\s+$/, '');
    }
    prev = cur;
  }
  return out.trim() + '\n';
}

/* ---------------- CSS 格式化 ---------------- */

function formatCss(src) {
  const toks = tokenizeCss(src);
  const lines = [];
  let line = '';
  let indent = 0;
  let paren = 0;
  let declStarted = false;

  function flush() {
    if (line.trim()) lines.push('  '.repeat(indent) + line.replace(/\s+$/, ''));
    line = '';
  }

  for (let i = 0; i < toks.length; i += 1) {
    const cur = toks[i];
    if (cur.t === 'comment') {
      flush();
      lines.push('  '.repeat(indent) + cur.v);
      continue;
    }
    if (!cur.v) continue;
    for (let k = 0; k < cur.v.length; k += 1) {
      if (cur.v[k] === '(') paren += 1;
      else if (cur.v[k] === ')') paren = Math.max(0, paren - 1);
    }
    if (cur.v === '}') {
      flush();
      indent = Math.max(0, indent - 1);
      declStarted = false;
      lines.push('  '.repeat(indent) + '}');
      continue;
    }
    if (cur.v === '{') {
      const isAtRule = /^\s*@(?:media|supports|keyframes|-webkit-keyframes|container|layer)\b/.test(line);
      line = line.replace(/\s+$/, '') + ' {';
      flush();
      indent += 1;
      declStarted = !isAtRule;
      continue;
    }
    if (cur.v === ':') {
      line = line.replace(/\s+$/, '') + (declStarted ? ': ' : ':');
      continue;
    }
    if (cur.v === ';' && paren === 0) {
      declStarted = true;
    }
    if (cur.t === 'punct') {
      line = line.replace(/\s+$/, '') + cur.v;
    } else if (line && !/\s$/.test(line) && !/:$/.test(line) && cur.t === 'raw') {
      line += ' ' + cur.v;
    } else {
      line += cur.v;
    }
    if (cur.v === ';' && paren === 0) flush();
  }
  flush();
  return lines.join('\n') + '\n';
}

/* ---------------- 构建入口 ---------------- */

/* 构建时把 public/app.js、public/style.css 压缩写入 dist/public/ 同名文件 */
function buildPublic(root) {
  const pub = path.join(root, 'public');
  const distPub = path.join(root, 'dist', 'public');
  fs.mkdirSync(distPub, { recursive: true });
  const pairs = [['app.js', minifyJs], ['style.css', minifyCss]];
  const results = [];
  for (let i = 0; i < pairs.length; i += 1) {
    const [name, fn] = pairs[i];
    const srcPath = path.join(pub, name);
    const outPath = path.join(distPub, name);
    if (!fs.existsSync(srcPath)) continue;
    const raw = fs.readFileSync(srcPath, 'utf8');
    const min = fn(raw);
    fs.writeFileSync(outPath, min, 'utf8');
    results.push(name + ' ' + Buffer.byteLength(raw) + ' -> ' + Buffer.byteLength(min) + ' bytes');
  }
  return results;
}

module.exports = {
  tokenizeJs, minifyJs, formatJs,
  tokenizeCss, minifyCss, formatCss,
  buildPublic
};

/* CLI：node tools/minify.js format-js|format-css|minify-js|minify-css <in> <out> */
if (require.main === module) {
  const [cmd, inp, outp] = process.argv.slice(2);
  const map = {
    'format-js': formatJs,
    'format-css': formatCss,
    'minify-js': minifyJs,
    'minify-css': minifyCss
  };
  if (!map[cmd] || !inp || !outp) {
    console.error('用法: node tools/minify.js <format-js|format-css|minify-js|minify-css> <in> <out>');
    process.exit(1);
  }
  const src = fs.readFileSync(inp, 'utf8');
  const out = map[cmd](src);
  fs.writeFileSync(outp, out, 'utf8');
  console.log(cmd + ': ' + inp + ' -> ' + outp + ' (' + Buffer.byteLength(out) + ' bytes)');
}
