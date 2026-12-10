'use strict';

const crypto = require('node:crypto');
const { ENV_PASSWORD } = require('./config');
const session = require('./session');
const { safeEqual } = require('./utils');

function makeAdmin(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  return { salt: salt, hash: crypto.scryptSync(password, salt, 64).toString('hex') };
}

function verifyAdmin(password, admin) {
  if (!admin || !admin.salt || !admin.hash) return false;
  const hash = crypto.scryptSync(String(password), admin.salt, 64).toString('hex');
  return safeEqual(hash, admin.hash);
}

function hmac(msg) {
  return crypto.createHmac('sha256', state.secret).update(String(msg)).digest('hex');
}

/* 空站点：全新安装的初始状态，由 /install 完成初始化 */
function emptyState() {
  return {
    installed: false,
    site: {
      title: 'FriendCircle',
      description: '',
      nickname: '',
      signature: '',
      cover: '/assets/img/cover.jpg',
      coverType: 'auto',
      avatar: '',
      avatarSource: 'gravatar',
      logo: '',
      mail: '',
      darkMode: 'auto',
      inlineComments: 5,
      bgm: '',
      loginBg: '',
      friends: '',
      biliCookie: '',
      collectEnabled: '0',
      collectApi: '',
      collectParse: '',
      counterEnabled: '0',
      registerEnabled: '0',
      counterPosition: 'bottom-right',
      counterRefresh: 0,
      libSource: 'cdn',
      libNpmBase: 'https://registry.npmmirror.com',
      libBootBase: 'https://cdn.bootcdn.net/ajax/libs',
      mailEnabled: '0',
      captchaEnabled: '0',
      notifyComment: '1',
      notifyReply: '1',
      commentReview: '1',
      smtpHost: '',
      smtpPort: 465,
      smtpSecure: 'ssl',
      smtpUser: '',
      smtpPass: '',
      smtpFrom: '',
      smtpFromName: ''
    },
    posts: [],
    comments: [],
    likes: {},
    likeVoters: {},
    pages: [],
    visits: {},
    /* 服务端会话与限流计数：纳入 state 以复用四种存储的持久化，重启后免登录、计数不清零 */
    sessions: {},
    anonymousCsrf: {},
    rateBuckets: {},
    counterTotal: 0,
    secret: crypto.randomBytes(32).toString('hex'),
    users: [],
    nextUid: 1,
    adminEnvHash: ENV_PASSWORD ? crypto.createHash('sha256').update(ENV_PASSWORD).digest('hex') : ''
  };
}

/* 全局状态对象：引用始终不变，加载数据时整体替换属性 */
const state = emptyState();

function replaceState(next) {
  Object.keys(state).forEach(function (k) { delete state[k]; });
  Object.assign(state, next);
}

let persister = null;

function setPersister(fn) {
  persister = fn;
}

function saveState(target) {
  if (!persister) return;
  persister(target || state);
}

/* ADMIN_PASSWORD 变化时重置管理员密码；未设置环境变量时不干预 */
function syncEnvPassword() {
  if (!ENV_PASSWORD) return;
  const hash = crypto.createHash('sha256').update(ENV_PASSWORD).digest('hex');
  if (state.adminEnvHash === hash) return;
  const adm = state.users.find(function (u) { return u.role === 'admin'; });
  if (adm) {
    const p = makeAdmin(ENV_PASSWORD);
    adm.salt = p.salt;
    adm.hash = p.hash;
  }
  state.adminEnvHash = hash;
  saveState();
  if (adm) session.deleteUserSessions(adm.uid);
}

module.exports = {
  state,
  makeAdmin,
  verifyAdmin,
  hmac,
  emptyState,
  replaceState,
  setPersister,
  saveState,
  syncEnvPassword
};
