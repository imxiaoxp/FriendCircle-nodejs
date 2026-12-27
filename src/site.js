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

/* 账号自定义头像地址：仅允许站内相对路径或 http(s) 图片地址 */
function userAvatarUrl(user) {
  const a = String((user && user.avatar) || '').trim();
  if (!a) return '';
  if (/^\/(?!\/)/.test(a)) return a;
  if (/^https?:\/\/\S+$/i.test(a)) return a;
  return '';
}

/* 账号头像：自定义头像优先，否则按邮箱走头像源，最后回退默认图 */
function accountAvatar(user) {
  const custom = userAvatarUrl(user);
  if (custom) return custom;
  const mail = String((user && user.mail) || '').trim();
  return mail ? mailAvatar(mail) : '/assets/img/avatar.svg';
}

function ownerUser() {
  return state.users.find(function (u) { return u.role === 'admin'; }) || state.users[0] || null;
}

/* 博主邮箱：以管理员账号的邮箱为准（在账号设置里维护），旧数据回退到站点设置里的值 */
function ownerMail() {
  const adm = ownerUser();
  const m = adm && adm.mail ? String(adm.mail).trim() : '';
  return m || String(opt('mail', '') || '').trim();
}

/* 博主昵称：以管理员账号为准，兼容旧数据回退站点标题 */
function ownerNickname() {
  const adm = ownerUser();
  return (adm && (adm.nickname || adm.username)) || opt('title', 'FriendCircle');
}

/* 顶部头像（访客）：管理员账号自定义头像 → 邮箱头像 → 默认图 */
function ownerAvatar() {
  const custom = userAvatarUrl(ownerUser());
  if (custom) return custom;
  const mail = ownerMail();
  if (mail) return mailAvatar(mail);
  return '/assets/img/avatar.svg';
}

/* 动态卡片头像：账号自定义头像优先，否则用邮箱头像 */
function siteMailAvatar() {
  const custom = userAvatarUrl(ownerUser());
  if (custom) return custom;
  const mail = ownerMail();
  return mail ? mailAvatar(mail) : '/assets/img/avatar.svg';
}

/* 登录状态下：按当前登录账号取自定义头像 → 该账号邮箱头像；未设置时回退顶部默认头像 */
function loginAvatar(user) {
  const u = user || ownerUser();
  const custom = userAvatarUrl(u);
  if (custom) return custom;
  const mail = String((u && u.mail) || '').trim();
  if (mail) return mailAvatar(mail);
  return ownerAvatar();
}

module.exports = {
  opt,
  siteLogo,
  parseLines,
  bgmSongs,
  friendList,
  avatarSourcePair,
  mailAvatar,
  userAvatarUrl,
  accountAvatar,
  ownerMail,
  ownerNickname,
  ownerAvatar,
  siteMailAvatar,
  loginAvatar
};
