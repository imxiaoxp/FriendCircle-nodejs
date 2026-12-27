'use strict';

const context = require('./context');

/* HTTPS 页面下允许浏览器把 http 子资源（含 XHR 与重定向目标）升级为 https，
   避免上游 302 到 http:// 触发 Mixed Content，且无需服务端转发视频字节 */
function isHttpsReq(req) {
  if (!req) return false;
  if (req.socket && req.socket.encrypted) return true;
  const proto = String(req.headers && req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  if (proto === 'https') return true;
  if (proto === 'http') return false;
  const host = String(req.headers && req.headers.host || '');
  return !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(host);
}

function send(res, status, body, headers) {
  /* 客户端已断开或响应已结束时直接放弃，避免向已销毁的 socket 写入 */
  if (!res || res.destroyed || res.writableEnded) return;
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
  const ctx = context.current();
  const h = { 'Content-Type': 'text/html; charset=utf-8' };
  if (isHttpsReq(ctx && ctx.req)) h['Content-Security-Policy'] = 'upgrade-insecure-requests';
  send(res, status || 200, body, h);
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
    let done = false;
    function finish() {
      if (done) return;
      done = true;
      resolve(new URLSearchParams(raw));
    }
    req.on('data', function (chunk) {
      if (done) return;
      raw += chunk;
      if (raw.length > 1e6) raw = raw.slice(0, 1e6);
    });
    req.on('end', finish);
    /* 客户端中断时也要结束 Promise，避免请求对象被长期挂起 */
    req.on('aborted', finish);
    req.on('close', finish);
    req.on('error', finish);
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
