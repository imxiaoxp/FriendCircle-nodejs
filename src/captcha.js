'use strict';

const crypto = require('node:crypto');

const captchas = new Map();

function captchaSvg(code) {
  const w = 120;
  const h = 40;
  const colors = ['#4f6ef7', '#7c3aed', '#0f766e', '#b45309'];
  const lineColors = ['#c7d2fe', '#ddd6fe', '#fbcfe8', '#bfdbfe'];
  function rnd(a, b) { return a + crypto.randomInt(0, Math.max(1, b - a)); }
  function pick(arr) { return arr[crypto.randomInt(0, arr.length)]; }
  let s = '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '">'
    + '<rect width="100%" height="100%" fill="#eef2ff" rx="8"/>';
  for (let i = 0; i < 4; i++) {
    s += '<line x1="' + rnd(0, w) + '" y1="' + rnd(0, h) + '" x2="' + rnd(0, w) + '" y2="' + rnd(0, h)
      + '" stroke="' + pick(lineColors) + '" stroke-width="1.2"/>';
  }
  for (let i = 0; i < 12; i++) {
    s += '<circle cx="' + rnd(0, w) + '" cy="' + rnd(0, h) + '" r="1" fill="#94a3b8"/>';
  }
  code.split('').forEach(function (ch, i) {
    const x = 18 + i * 24;
    const y = 27 + rnd(-3, 3);
    const rot = rnd(-16, 16);
    s += '<text x="' + x + '" y="' + y + '" font-family="Arial,Helvetica,sans-serif" font-size="22" font-weight="700" fill="'
      + pick(colors) + '" transform="rotate(' + rot + ' ' + x + ' ' + y + ')">' + ch + '</text>';
  });
  return s + '</svg>';
}

function issueCaptcha() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 4; i++) code += chars[crypto.randomInt(0, chars.length)];
  const id = crypto.randomBytes(16).toString('hex');
  const now = Date.now();
  captchas.forEach(function (v, k) { if (now > v.expires) captchas.delete(k); });
  if (captchas.size > 5000) captchas.clear();
  captchas.set(id, { code: code, expires: now + 5 * 60000, tries: 0 });
  return { id: id, svg: captchaSvg(code) };
}

function checkCaptcha(id, answer) {
  const key = String(id || '');
  const rec = captchas.get(key);
  if (!rec) return '人机验证已失效，请点击“换一张”后重试';
  if (Date.now() > rec.expires) { captchas.delete(key); return '人机验证已过期，请点击“换一张”后重试'; }
  rec.tries++;
  if (rec.tries > 5) { captchas.delete(key); return '人机验证错误次数过多，请点击“换一张”后重试'; }
  if (String(answer || '').trim().toUpperCase() !== rec.code) return '人机验证码不正确';
  captchas.delete(key);
  return '';
}

module.exports = {
  captchas,
  captchaSvg,
  issueCaptcha,
  checkCaptcha
};
