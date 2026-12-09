'use strict';

/* 服务端会话：随机 token、可撤销、有过期时间。
   数据随 state 一起持久化（四种存储后端均可），重启后免登录；
   改密/登出会撤销对应会话。 */

const crypto = require('node:crypto');
const { parseCookies } = require('./http');

const COOKIE = 'fc_admin';
const CSRF_COOKIE = 'fc_csrf';
const MAX_AGE = 7 * 24 * 3600;          // 7 天
const CSRF_MAX_AGE = 30 * 60;           // 匿名页面 CSRF 30 分钟

/* state.js 顶层 require 了本模块，这里延迟 require 避免循环依赖拿到半成品导出 */
function db() {
  const s = require('./state');
  if (!s.state.sessions) s.state.sessions = {};
  if (!s.state.anonymousCsrf) s.state.anonymousCsrf = {};
  return s;
}

function randomToken() {
  return crypto.randomBytes(24).toString('hex');
}

function appendCookie(res, value) {
  if (!res || res.headersSent || typeof res.setHeader !== 'function') return;
  const prev = typeof res.getHeader === 'function' ? res.getHeader('Set-Cookie') : null;
  if (!prev) { res.setHeader('Set-Cookie', value); return; }
  const list = Array.isArray(prev) ? prev.slice() : [String(prev)];
  list.push(value);
  res.setHeader('Set-Cookie', list);
}

function cleanup() {
  const { state, saveState } = db();
  const now = Date.now();
  let changed = false;
  Object.keys(state.sessions).forEach(function (k) {
    if (now > state.sessions[k].expires) { delete state.sessions[k]; changed = true; }
  });
  Object.keys(state.anonymousCsrf).forEach(function (k) {
    if (now > state.anonymousCsrf[k]) { delete state.anonymousCsrf[k]; changed = true; }
  });
  if (changed) saveState();
}

function createSession(uid) {
  const { state, saveState } = db();
  cleanup();
  const token = randomToken();
  const csrf = randomToken();
  state.sessions[token] = { uid: Number(uid), expires: Date.now() + MAX_AGE * 1000, csrf: csrf };
  saveState();
  return { token: token, csrf: csrf };
}

function getSession(req) {
  if (!req) return null;
  const { state, saveState } = db();
  const token = parseCookies(req)[COOKIE] || '';
  if (!token) return null;
  const rec = state.sessions[token];
  if (!rec) return null;
  if (Date.now() > rec.expires) { delete state.sessions[token]; saveState(); return null; }
  return { token: token, uid: rec.uid, csrf: rec.csrf };
}

function currentToken(req) {
  const s = getSession(req);
  return s ? s.token : '';
}

function deleteToken(token) {
  if (!token) return;
  const { state, saveState } = db();
  if (state.sessions[token]) { delete state.sessions[token]; saveState(); }
}

function deleteSession(req) {
  deleteToken(currentToken(req));
}

/* 撤销某用户的会话；exceptToken 用于「改密码后保留当前设备」 */
function deleteUserSessions(uid, exceptToken) {
  const { state, saveState } = db();
  const target = Number(uid);
  let changed = false;
  Object.keys(state.sessions).forEach(function (k) {
    if (Number(state.sessions[k].uid) === target && k !== exceptToken) {
      delete state.sessions[k];
      changed = true;
    }
  });
  if (changed) saveState();
}

function sessionCookie(token, maxAge) {
  return COOKIE + '=' + token + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' + (maxAge == null ? MAX_AGE : maxAge);
}

function clearSessionCookie() {
  return COOKIE + '=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0';
}

/* 匿名访客的 CSRF：服务端登记 + cookie 绑定，避免全站共用一个固定值。
   同一请求内多次渲染表单只生成一次，否则页面里各表单 token 不一致，
   浏览器仅保留最后一个 cookie，首次访问时部分表单会校验失败。 */
function issueAnonymousCsrf(req, res) {
  if (req && req.__fcCsrf) return req.__fcCsrf;
  const { state, saveState } = db();
  const token = parseCookies(req)[CSRF_COOKIE] || '';
  if (token && state.anonymousCsrf[token] && state.anonymousCsrf[token] > Date.now()) {
    if (req) req.__fcCsrf = token;
    return token;
  }
  const next = randomToken();
  state.anonymousCsrf[next] = Date.now() + CSRF_MAX_AGE * 1000;
  appendCookie(res, CSRF_COOKIE + '=' + next + '; Path=/; SameSite=Lax; Max-Age=' + CSRF_MAX_AGE);
  saveState();
  cleanup();
  if (req) req.__fcCsrf = next;
  return next;
}

function csrfFor(req, res) {
  const sess = getSession(req);
  if (sess) return sess.csrf;
  return issueAnonymousCsrf(req, res);
}

/* 启动时若凭据已变，可主动清空全部会话 */
function clearAll() {
  const { state, saveState } = db();
  state.sessions = {};
  state.anonymousCsrf = {};
  saveState();
}

module.exports = {
  createSession,
  getSession,
  currentToken,
  deleteSession,
  deleteToken,
  deleteUserSessions,
  sessionCookie,
  clearSessionCookie,
  csrfFor,
  clearAll,
  MAX_AGE
};
