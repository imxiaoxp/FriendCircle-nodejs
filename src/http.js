'use strict';

function send(res, status, body, headers) {
  const h = Object.assign({ 'Content-Type': 'text/plain; charset=utf-8' }, headers || {});
  /* 渲染表单时 csrf() 可能已通过 setHeader 写入 cookie，这里合并后再输出 */
  if (res && !res.headersSent && typeof res.getHeaders === 'function') {
    const pre = res.getHeaders()['set-cookie'];
    if (pre) {
      const own = h['Set-Cookie'] ? (Array.isArray(h['Set-Cookie']) ? h['Set-Cookie'] : [h['Set-Cookie']]) : [];
      h['Set-Cookie'] = [].concat(pre).concat(own).filter(Boolean);
    }
  }
  res.writeHead(status, h);
  res.end(body);
}

function htmlSend(res, body, status) {
  send(res, status || 200, body, { 'Content-Type': 'text/html; charset=utf-8' });
}

function jsonSend(res, obj, extra, moreHeaders) {
  let code = 200;
  let data = obj;
  let headers = extra;
  /* 兼容两种调用：jsonSend(res, obj[, headers]) 与 jsonSend(res, status, obj[, headers]) */
  if (typeof obj === 'number') { code = obj; data = extra; headers = moreHeaders; }
  send(res, code, JSON.stringify(data), Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, headers || {}));
}

function redirect(res, location, cookies) {
  const h = { Location: location };
  if (cookies) h['Set-Cookie'] = cookies;
  send(res, 303, '', h);
}

function parseCookies(req) {
  const out = {};
  const raw = req.headers.cookie || '';
  raw.split(';').forEach(function (part) {
    const i = part.indexOf('=');
    if (i < 0) return;
    const k = part.slice(0, i).trim();
    let v = part.slice(i + 1).trim();
    try { v = decodeURIComponent(v); } catch (e) {}
    out[k] = v;
  });
  return out;
}

function readBody(req) {
  return new Promise(function (resolve) {
    let raw = '';
    req.on('data', function (chunk) {
      raw += chunk;
      if (raw.length > 1e6) raw = raw.slice(0, 1e6);
    });
    req.on('end', function () {
      resolve(new URLSearchParams(raw));
    });
  });
}

module.exports = {
  send,
  htmlSend,
  jsonSend,
  redirect,
  parseCookies,
  readBody
};
