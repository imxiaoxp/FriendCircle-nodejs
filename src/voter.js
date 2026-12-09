'use strict';

/* 点赞身份：登录用户用 uid，匿名访客用服务端签发的随机 token（HttpOnly）。
   与前端 fc-liked cookie 不同，这里的 token 不可被脚本修改。 */

const crypto = require('node:crypto');
const { parseCookies } = require('./http');
const { currentUser } = require('./auth');

const COOKIE = 'fc_voter';

function setCookie(res, value) {
  if (!res || res.headersSent || typeof res.setHeader !== 'function') return;
  const prev = typeof res.getHeader === 'function' ? res.getHeader('Set-Cookie') : null;
  const line = COOKIE + '=' + value + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000';
  if (!prev) { res.setHeader('Set-Cookie', line); return; }
  const list = Array.isArray(prev) ? prev.slice() : [String(prev)];
  list.push(line);
  res.setHeader('Set-Cookie', list);
}

function voterId(req, res) {
  const me = currentUser(req);
  if (me) return 'u:' + me.uid;
  const raw = parseCookies(req)[COOKIE] || '';
  if (/^[0-9a-f]{32}$/.test(raw)) return 'v:' + raw;
  const token = crypto.randomBytes(16).toString('hex');
  setCookie(res, token);
  return 'v:' + token;
}

module.exports = {
  voterId
};
