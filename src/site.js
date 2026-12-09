'use strict';

const { state } = require('./state');
const { md5 } = require('./utils');

function opt(name, def) {
  const v = state.site[name];
  return (v === undefined || v === null || v === '') ? def : String(v);
}

/* 站点 LOGO：留空时使用默认图标，同时用于页面图标、登录页与后台顶栏 */
function siteLogo() {
  const v = String(opt('logo', '') || '').trim();
  return v || '/assets/img/favicon.png';
}

function parseLines(value, parts) {
  const out = [];
  String(value || '').split(/\r\n|\r|\n/).forEach(function (line) {
    line = line.trim();
    if (!line) return;
    const fields = line.split('|').slice(0, parts).map(function (s) { return s.trim(); });
    if (!fields[0]) return;
    out.push(fields);
  });
  return out;
}

function bgmSongs() {
  return parseLines(opt('bgm', ''), 2).map(function (f) {
    let name = f[1];
    if (!name) {
      const clean = f[0].split('?')[0].split('/').pop() || f[0];
      name = clean.replace(/\.[a-z0-9]+$/i, '');
      try { name = decodeURIComponent(name); } catch (e) {}
    }
    return { url: f[0], name: name };
  });
}

function friendList() {
  return parseLines(opt('friends', ''), 3).map(function (f) {
    let name = f[0];
    let url = f[1] || '';
    let avatar = f[2] || '';
    const m = name.match(/^(.*?)(https?:\/\/\S+)$/i);
    if (m) {
      name = m[1].trim();
      if (!avatar && url && /^https?:\/\//i.test(url)) avatar = url;
      url = m[2];
    }
    if (!/^https?:\/\//i.test(url)) return null;
    if (!name) name = url.replace(/^https?:\/\//i, '').split('/')[0];
    return { name: name, url: url, avatar: /^https?:\/\//i.test(avatar) ? avatar : '' };
  }).filter(Boolean);
}

function avatarSourcePair() {
  const suffix = '?s=128&r=X&d=mp';
  const sources = {
    gravatar: ['https://gravatar.com/avatar/', suffix],
    cravatar: ['https://cravatar.com/avatar/', suffix],
    weavatar: ['https://weavatar.com/avatar/', suffix],
    loli: ['https://gravatar.loli.net/avatar/', suffix],
    lty: ['https://api.lty.fun/avatar/', '?s=128&r=X'],
    /* 国内镜像 */
    gravatarCn: ['https://gravatar.cn/avatar/', suffix],
    sep: ['https://cdn.sep.cc/avatar/', suffix],
    zeruns: ['https://gravatar.zeruns.tech/avatar/', suffix],
    qbox: ['https://dn-qiniu-avatar.qbox.me/avatar/', suffix],
    helingqi: ['https://cdn.helingqi.com/avatar/', suffix]
  };
  return sources[opt('avatarSource', 'gravatar')] || sources.gravatar;
}

function mailAvatar(mail) {
  const src = avatarSourcePair();
  return src[0] + md5(String(mail).trim().toLowerCase()) + src[1];
}

/* 博主邮箱：以管理员账号的邮箱为准（在账号设置里维护），旧数据回退到站点设置里的值 */
function ownerMail() {
  const adm = state.users.find(function (u) { return u.role === 'admin'; }) || state.users[0];
  const m = adm && adm.mail ? String(adm.mail).trim() : '';
  return m || String(opt('mail', '') || '').trim();
}

/* 博主头像：自定义地址优先，否则用管理员账号邮箱走头像源，最后回退默认图 */
function ownerAvatar() {
  const a = String(opt('avatar', '') || '').trim();
  if (a && a !== '/assets/img/avatar.svg') return a;
  const mail = ownerMail();
  if (mail) return mailAvatar(mail);
  return '/assets/img/avatar.svg';
}

/* 动态卡片头像固定用邮箱头像（不受自定义头像影响） */
function siteMailAvatar() {
  const mail = ownerMail();
  return mail ? mailAvatar(mail) : '/assets/img/avatar.svg';
}

/* 登录状态下统一用博主邮箱头像；未配置邮箱时回退原头像逻辑 */
function loginAvatar() {
  const mail = ownerMail();
  return mail ? mailAvatar(mail) : ownerAvatar();
}

module.exports = {
  opt,
  siteLogo,
  parseLines,
  bgmSongs,
  friendList,
  avatarSourcePair,
  mailAvatar,
  ownerMail,
  ownerAvatar,
  siteMailAvatar,
  loginAvatar
};
