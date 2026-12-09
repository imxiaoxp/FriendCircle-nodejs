'use strict';

const crypto = require('node:crypto');
const { saveState, state } = require('./state');
const { bjDateKey } = require('./utils');

/* 默认不信任 x-forwarded-for：客户端可随意伪造该头刷访问量。
   仅当请求来自 FC_TRUST_PROXY 指定的可信代理（逗号分隔 IP/CIDR）时才采信。 */
const TRUST_PROXY = String(process.env.FC_TRUST_PROXY || '')
  .split(',').map(function (s) { return s.trim(); }).filter(Boolean);

function ipv4ToInt(ip) {
  const parts = String(ip).split('.');
  if (parts.length !== 4) return -1;
  let n = 0;
  for (let i = 0; i < 4; i += 1) {
    const p = Number(parts[i]);
    if (!Number.isInteger(p) || p < 0 || p > 255) return -1;
    n = n * 256 + p;
  }
  return n;
}

function ipAllowed(ip) {
  const value = ipv4ToInt(ip);
  if (value < 0) return false;
  return TRUST_PROXY.some(function (rule) {
    if (rule.indexOf('/') === -1) return ipv4ToInt(rule) === value;
    const parts = rule.split('/');
    const base = ipv4ToInt(parts[0]);
    const bits = Number(parts[1]);
    if (base < 0 || !Number.isInteger(bits) || bits < 0 || bits > 32) return false;
    const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
    return ((value & mask) >>> 0) === ((base & mask) >>> 0);
  });
}

function clientIp(req) {
  const direct = String((req && req.socket && req.socket.remoteAddress) || '').replace(/^::ffff:/, '');
  if (TRUST_PROXY.length && ipAllowed(direct)) {
    const forwarded = String((req && req.headers && req.headers['x-forwarded-for']) || '')
      .split(',')[0].trim().replace(/^::ffff:/, '');
    if (forwarded && ipv4ToInt(forwarded) >= 0) return forwarded;
  }
  return direct;
}

function counterStats() {
  const today = bjDateKey(0);
  const yesterday = bjDateKey(1);
  const sumDays = function (n) {
    let t = 0;
    for (let i = 0; i < n; i++) {
      const day = bjDateKey(i);
      const bucket = state.visits[day];
      if (bucket) t += Object.keys(bucket).length;
    }
    return t;
  };
  return {
    today: Object.keys(state.visits[today] || {}).length,
    yesterday: Object.keys(state.visits[yesterday] || {}).length,
    week: sumDays(7),
    month: sumDays(30),
    total: Number(state.counterTotal || 0)
  };
}

function recordVisit(req) {
  const ua = String(req.headers['user-agent'] || '');
  if (/bot|spider|crawler|slurp|bingpreview|headless/i.test(ua)) return;
  const ip = clientIp(req);
  const fp = crypto.createHash('sha1').update(ip + '|' + ua).digest('hex');
  const day = bjDateKey(0);
  if (!state.visits[day]) state.visits[day] = {};
  if (!state.visits[day][fp]) {
    state.visits[day][fp] = Math.floor(Date.now() / 1000);
    state.counterTotal = Number(state.counterTotal || 0) + 1;
    saveState();
  }
  const cutoff = bjDateKey(90);
  Object.keys(state.visits).forEach(function (d) { if (d < cutoff) delete state.visits[d]; });
}

module.exports = {
  counterStats,
  recordVisit,
  clientIp
};
