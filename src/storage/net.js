'use strict';

const http = require('node:http');
const https = require('node:https');

/* 通用 HTTP 请求（Supabase 等 REST 存储使用） */
function httpJsonRequest(urlStr, opt) {
  return new Promise(function (resolve, reject) {
    let u;
    try { u = new URL(urlStr); } catch (e) { reject(e); return; }
    const payload = opt.payload || null;
    const isHttp = u.protocol === 'http:';
    const req = (isHttp ? http : https).request({
      hostname: u.hostname,
      port: u.port || (isHttp ? 80 : 443),
      path: u.pathname + u.search,
      method: opt.method || 'GET',
      headers: opt.headers || {},
      timeout: opt.timeout || 8000
    }, function (res) {
      const chunks = [];
      res.on('data', function (c) { chunks.push(c); });
      res.on('end', function () {
        const text = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try { json = JSON.parse(text); } catch (e) { /* 非 JSON */ }
        resolve({ status: res.statusCode || 0, body: json, text: text });
      });
    });
    req.on('timeout', function () { req.destroy(new Error('存储请求超时')); });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

/* ---------- Supabase（PostgREST REST） ---------- */
function supabaseBase(cfg) {
  let base = String(cfg.url || '').trim().replace(/\/+$/, '');
  if (!/\/rest\/v1$/i.test(base)) base += '/rest/v1';
  return base;
}

function supabaseError(r) {
  const b = (r && r.body) || {};
  const code = String(b.code || '');
  const msg = String(b.message || b.hint || b.details || (r && r.text) || '').trim();
  if (code === '42P01' || code === 'PGRST205' || /does not exist|not find the table/i.test(msg)) {
    return '数据表不存在，请先在 Supabase SQL Editor 执行 supabase-schema.sql';
  }
  if (code === '42501' || (r && (r.status === 401 || r.status === 403))) {
    return '密钥无效或无访问权限（建议使用 service_role key）';
  }
  return 'Supabase 返回 HTTP ' + ((r && r.status) || 0) + (msg ? '：' + msg : '');
}

function supabaseRequest(cfg, method, pathName, body, extraHeaders) {
  const payload = body == null ? null : Buffer.from(body, 'utf8');
  const headers = {
    'apikey': cfg.token,
    'Authorization': 'Bearer ' + cfg.token,
    'Accept': 'application/json',
    'Content-Type': 'application/json'
  };
  if (payload) headers['Content-Length'] = payload.length;
  if (extraHeaders) Object.keys(extraHeaders).forEach(function (k) { headers[k] = extraHeaders[k]; });
  return httpJsonRequest(supabaseBase(cfg) + pathName, {
    method: method,
    timeout: 8000,
    payload: payload,
    headers: headers
  });
}

module.exports = {
  httpJsonRequest,
  supabaseBase,
  supabaseError,
  supabaseRequest
};
