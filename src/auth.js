'use strict';

const context = require('./context');
const session = require('./session');
const { state } = require('./state');

function findUser(id) {
  return state.users.find(function (u) { return Number(u.uid) === Number(id); }) || null;
}

/* 支持账号或邮箱登录（不区分大小写） */
function findUserByLogin(name) {
  const k = String(name || '').trim().toLowerCase();
  if (!k) return null;
  return state.users.find(function (u) { return String(u.username).toLowerCase() === k; })
    || state.users.find(function (u) { return String(u.mail || '').trim().toLowerCase() === k; })
    || null;
}

/* 按邮箱查找账号（用于找回密码） */
function findUserByMail(mail) {
  const k = String(mail || '').trim().toLowerCase();
  if (!k) return null;
  return state.users.find(function (u) { return String(u.mail || '').trim().toLowerCase() === k; }) || null;
}

function isSuper(user) {
  return !!(user && user.role === 'admin');
}

function currentUser(req) {
  const sess = session.getSession(req);
  if (!sess) return null;
  return findUser(sess.uid);
}

function isAdmin(req) {
  return !!currentUser(req);
}

/* 权限判断：管理员可管理全部，普通账号仅限自己的动态 */
function canManagePost(user, post) {
  return !!user && !!post && (isSuper(user) || Number(post.uid) === Number(user.uid));
}

/* 评论管理页返回地址：只允许回到分页/筛选后的列表，防止开放跳转 */
function commentBack(value) {
  const m = /^\/admin\/comments(?:\?([^#]*))?$/.exec(String(value || ''));
  if (!m) return '/admin/comments';
  const q = new URLSearchParams(m[1] || '');
  const parts = [];
  const status = q.get('status');
  if (status === 'approved' || status === 'pending') parts.push('status=' + status);
  const page = Math.floor(Number(q.get('page') || 0));
  if (page > 1) parts.push('page=' + page);
  return '/admin/comments' + (parts.length ? '?' + parts.join('&') : '');
}

function validUsername(name) {
  return /^[A-Za-z0-9_\u4e00-\u9fa5]{2,20}$/.test(String(name || ''));
}

/* 账号或昵称是否已被占用 */
function nameTaken(name, exceptUid) {
  const k = String(name || '').trim().toLowerCase();
  if (!k) return false;
  return state.users.some(function (u) {
    if (exceptUid != null && Number(u.uid) === Number(exceptUid)) return false;
    return String(u.username).toLowerCase() === k || String(u.nickname || '').toLowerCase() === k;
  });
}

/* 每个会话/匿名访客独立 token；没有请求上下文时返回空串，避免退化为全局固定值 */
function csrf() {
  const ctx = context.current();
  if (!ctx || !ctx.req) return '';
  return session.csrfFor(ctx.req, ctx.res);
}

/* 表单里的 CSRF 隐藏域（13 处表单共用，避免重复拼接） */
function csrfInput() {
  return '<input type="hidden" name="csrf" value="' + csrf() + '">';
}

/* 邮箱是否已被其他账号使用（不区分大小写；空邮箱不占用） */
function mailTaken(mail, exceptUid) {
  const k = String(mail || '').trim().toLowerCase();
  if (!k) return false;
  return state.users.some(function (u) {
    if (exceptUid != null && Number(u.uid) === Number(exceptUid)) return false;
    return String(u.mail || '').trim().toLowerCase() === k;
  });
}

module.exports = {
  findUser,
  findUserByLogin,
  findUserByMail,
  isSuper,
  currentUser,
  isAdmin,
  canManagePost,
  commentBack,
  validUsername,
  nameTaken,
  csrf,
  csrfInput,
  mailTaken
};
