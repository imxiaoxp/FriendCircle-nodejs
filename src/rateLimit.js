'use strict';

const { clientIp: trustedClientIp } = require('./stats');

/* 轻量接口限流：按 IP + 作用域固定窗口计数，零依赖，随 build.js 打包。
   计数随 state 持久化（重启后不清零），写入按 1s 防抖，避免高频请求反复写盘。 */

const LIMITS = {
  login: { max: 10, windowMs: 60 * 1000 },
  loginFail: { max: 5, windowMs: 15 * 60 * 1000 },
  register: { max: 5, windowMs: 60 * 60 * 1000 },
  mailCode: { max: 10, windowMs: 60 * 60 * 1000 },
  reset: { max: 10, windowMs: 60 * 60 * 1000 },
  captcha: { max: 60, windowMs: 60 * 1000 },
  comment: { max: 10, windowMs: 60 * 1000 },
  unlock: { max: 8, windowMs: 5 * 60 * 1000 },
  like: { max: 60, windowMs: 60 * 1000 },
  linkPreview: { max: 40, windowMs: 60 * 1000 },
  install: { max: 10, windowMs: 60 * 60 * 1000 }
};

const SAVE_DELAY = 1000;
let saveTimer = null;

/* 延迟 require：stats → state → session → http 链路上保持加载顺序稳定 */
function db() {
  const s = require('./state');
  if (!s.state.rateBuckets) s.state.rateBuckets = {};
  return s;
}

function scheduleSave() {
  if (saveTimer) return;
  saveTimer = setTimeout(function () {
    saveTimer = null;
    db().saveState();
  }, SAVE_DELAY);
  if (saveTimer.unref) saveTimer.unref();
}

/* 立即落盘（用于测试或优雅退出） */
function flush() {
  if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
  db().saveState();
}

function clientIp(req) {
  /* 与统计一致：仅在可信代理场景下采信 XFF，避免伪造绕过限流 */
  return trustedClientIp(req) || 'unknown';
}

function keyOf(req, scope, extra) {
  return scope + '|' + clientIp(req) + (extra ? '|' + String(extra) : '');
}

function sweep(now, buckets) {
  const keys = Object.keys(buckets);
  if (keys.length <= 2000) return;
  keys.forEach(function (k) { if (now >= buckets[k].resetAt) delete buckets[k]; });
}

/* 消耗一次配额。返回 { ok, retryAfter }；超过阈值时 ok=false */
function consume(req, scope, extra, limit) {
  const cfg = limit || LIMITS[scope] || { max: 30, windowMs: 60 * 1000 };
  const key = keyOf(req, scope, extra);
  const now = Date.now();
  const buckets = db().state.rateBuckets;
  let b = buckets[key];
  if (!b || now >= b.resetAt) {
    b = { count: 0, resetAt: now + cfg.windowMs };
    buckets[key] = b;
  }
  b.count += 1;
  sweep(now, buckets);
  scheduleSave();
  if (b.count > cfg.max) {
    return { ok: false, retryAfter: Math.max(1, Math.ceil((b.resetAt - now) / 1000)) };
  }
  return { ok: true, retryAfter: 0 };
}

/* 只检查是否已被限制，不消耗配额 */
function blocked(req, scope, extra, limit) {
  const cfg = limit || LIMITS[scope] || { max: 30, windowMs: 60 * 1000 };
  const buckets = db().state.rateBuckets;
  const b = buckets[keyOf(req, scope, extra)];
  const now = Date.now();
  if (!b || now >= b.resetAt) return { ok: true, retryAfter: 0 };
  if (b.count <= cfg.max) return { ok: true, retryAfter: 0 };
  return { ok: false, retryAfter: Math.max(1, Math.ceil((b.resetAt - now) / 1000)) };
}

function clear(req, scope, extra) {
  const buckets = db().state.rateBuckets;
  delete buckets[keyOf(req, scope, extra)];
  scheduleSave();
}

module.exports = {
  LIMITS,
  consume,
  blocked,
  clear,
  clientIp,
  flush
};
