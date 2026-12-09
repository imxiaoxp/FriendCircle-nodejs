'use strict';

const crypto = require('node:crypto');

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function md5(s) {
  return crypto.createHash('md5').update(String(s)).digest('hex');
}


function safeEqual(a, b) {
  const ba = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

function bjDateKey(offsetDays) {
  const t = Date.now() + 8 * 3600 * 1000 - (offsetDays || 0) * 86400000;
  return new Date(t).toISOString().slice(0, 10);
}

function fmtDate(ts) {
  return new Date((Number(ts) + 8 * 3600) * 1000).toISOString().slice(0, 10);
}

module.exports = {
  esc,
  md5,
  safeEqual,
  bjDateKey,
  fmtDate
};
