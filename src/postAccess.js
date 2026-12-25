'use strict';

/* 动态访问控制：隐藏（仅登录可见）与加密访问（密码 + 7 天解锁 Cookie）。
   零依赖、随 build.js 打包，供路由与视图共用。 */

const crypto = require('node:crypto');
const { state } = require('./state');
const { safeEqual } = require('./utils');

const UNLOCK_PREFIX = 'fc_unlock_';
const UNLOCK_DAYS = 7;
const UNLOCK_TTL = UNLOCK_DAYS * 24 * 60 * 60;

function secret() {
  return String(state.secret || '');
}

/* 密码既不明文存储也不进 Cookie：库里存 scrypt 哈希，Cookie 存带签名的 cid+过期时间 */
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(password || ''), salt, 64).toString('hex');
  return { salt: salt, hash: hash };
}

function verifyPassword(post, password) {
  if (!post || !post.encSalt || !post.encHash) return false;
  const hash = crypto.scryptSync(String(password || ''), String(post.encSalt), 64).toString('hex');
  return safeEqual(hash, String(post.encHash));
}

function isHidden(post) {
  return !!(post && post.hidden);
}

function isEncrypted(post) {
  return !!(post && post.encSalt && post.encHash);
}

/* 登录用户（任意账号）可绕过隐藏；加密仍需密码，只有可管理该动态者（作者/超管）直通 */
function canBypassHidden(user) {
  return !!user;
}

function canBypassLock(user, post) {
  if (!user || !post) return false;
  return !!(user.role === 'admin' || Number(post.uid) === Number(user.uid));
}

function sign(cid, expires) {
  return crypto.createHmac('sha256', secret())
    .update(String(cid) + '|' + String(expires))
    .digest('hex');
}

function unlockToken(cid) {
  const expires = Math.floor(Date.now() / 1000) + UNLOCK_TTL;
  return String(expires) + '.' + sign(cid, expires);
}

function unlockCookie(cid) {
  const name = UNLOCK_PREFIX + Number(cid);
  return name + '=' + encodeURIComponent(unlockToken(cid))
    + '; Path=/; Max-Age=' + UNLOCK_TTL + '; HttpOnly; SameSite=Lax';
}

function isUnlocked(cookies, cid) {
  const raw = cookies && cookies[UNLOCK_PREFIX + Number(cid)];
  if (!raw) return false;
  const parts = String(raw).split('.');
  if (parts.length !== 2) return false;
  const expires = Number(parts[0]);
  if (!expires || Date.now() / 1000 > expires) return false;
  return safeEqual(parts[1], sign(cid, expires));
}

/* 某个访客能否读取动态正文（隐藏对登录放行；加密需解锁或作者/超管） */
function canReadBody(user, cookies, post) {
  if (!post) return false;
  if (isHidden(post) && !canBypassHidden(user)) return false;
  if (isEncrypted(post) && !canBypassLock(user, post) && !isUnlocked(cookies, post.cid)) return false;
  return true;
}

/* 列表层：过滤掉对当前访客不可见的动态 */
function visiblePosts(posts, user) {
  return (posts || []).filter(function (p) { return canBypassHidden(user) || !isHidden(p); });
}

/* 解锁后的回跳地址：仅允许站内相对路径，防止开放跳转 */
function safeBack(value, fallback) {
  const v = String(value || '');
  if (v.charAt(0) !== '/' || v.charAt(1) === '/' || v.charAt(1) === '\\') return fallback;
  if (/[\r\n\\\u0000-\u001f]/.test(v) || v.indexOf('://') !== -1) return fallback;
  return v;
}

module.exports = {
  UNLOCK_PREFIX,
  UNLOCK_DAYS,
  UNLOCK_TTL,
  hashPassword,
  verifyPassword,
  isHidden,
  isEncrypted,
  canBypassHidden,
  canBypassLock,
  canReadBody,
  unlockToken,
  unlockCookie,
  isUnlocked,
  visiblePosts,
  safeBack
};
