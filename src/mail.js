'use strict';

const crypto = require('node:crypto');
const net = require('node:net');
const tls = require('node:tls');
const os = require('node:os');
const { findUser } = require('./auth');
const { opt } = require('./site');
const { state } = require('./state');
const { esc, safeEqual } = require('./utils');

const mailCodes = new Map();

function mailConfigured() {
  return opt('mailEnabled', '0') === '1' && !!String(opt('smtpHost', '') || '').trim()
    && !!(String(opt('smtpFrom', '') || '').trim() || String(opt('smtpUser', '') || '').trim());
}

function smtpFromAddress() {
  return String(opt('smtpFrom', '') || opt('smtpUser', '') || '').trim();
}

function b64(s) {
  return Buffer.from(String(s == null ? '' : s), 'utf8').toString('base64');
}

/* 邮件头中的中文按 RFC2047 编码，避免被邮件客户端识别为乱码 */
function mailHeaderText(s) {
  const v = String(s == null ? '' : s);
  return /^[\x20-\x7E]*$/.test(v) ? v : '=?UTF-8?B?' + b64(v) + '?=';
}

/* 极简 SMTP 会话：按行解析响应，支持多行响应与 STARTTLS 升级 */
function SmtpConn(sock, host) {
  this.host = host;
  this.buf = '';
  this.acc = [];
  this.waiters = [];
  this.ready = [];
  this.error = null;
  this.attach(sock);
}

SmtpConn.prototype.attach = function (sock) {
  const self = this;
  if (this.sock) {
    this.sock.removeAllListeners('data');
    this.sock.removeAllListeners('error');
    this.sock.removeAllListeners('close');
    this.sock.removeAllListeners('timeout');
  }
  this.sock = sock;
  sock.setEncoding('utf8');
  sock.setTimeout(20000);
  sock.on('data', function (chunk) { self.onData(chunk); });
  sock.on('error', function (e) { self.fail(e); });
  sock.on('close', function () { self.fail(new Error('SMTP 连接已关闭')); });
  sock.on('timeout', function () { self.fail(new Error('SMTP 连接超时')); });
};

SmtpConn.prototype.onData = function (chunk) {
  this.buf += chunk;
  let i;
  while ((i = this.buf.indexOf('\n')) >= 0) {
    const line = this.buf.slice(0, i).replace(/\r$/, '');
    this.buf = this.buf.slice(i + 1);
    this.acc.push(line);
    /* 以 "250 " 或 "250" 结尾表示一行响应结束，"250-" 仍属多行响应 */
    if (/^\d{3}(?:\s|$)/.test(line)) {
      const response = this.acc.join('\n');
      this.acc = [];
      const w = this.waiters.shift();
      if (w) w.resolve(response);
      else this.ready.push(response);
    }
  }
};

SmtpConn.prototype.fail = function (e) {
  if (this.error) return;
  this.error = e;
  while (this.waiters.length) this.waiters.shift().reject(e);
};

SmtpConn.prototype.read = function () {
  if (this.ready.length) return Promise.resolve(this.ready.shift());
  if (this.error) return Promise.reject(this.error);
  const self = this;
  return new Promise(function (resolve, reject) { self.waiters.push({ resolve: resolve, reject: reject }); });
};

SmtpConn.prototype.write = function (data) {
  const self = this;
  return new Promise(function (resolve, reject) {
    if (self.error) { reject(self.error); return; }
    self.sock.write(data, function (err) { if (err) reject(err); else resolve(); });
  });
};

SmtpConn.prototype.cmd = function (line) {
  return this.write(line + '\r\n').then(this.read.bind(this));
};

SmtpConn.prototype.close = function () {
  try { this.sock.destroy(); } catch (e) {}
};

function smtpConnect(host, port, secure) {
  return new Promise(function (resolve, reject) {
    let sock;
    function ok() {
      sock.removeListener('error', reject);
      resolve(sock);
    }
    if (secure === 'ssl') sock = tls.connect({ host: host, port: port, servername: host }, ok);
    else sock = net.connect({ host: host, port: port }, ok);
    sock.once('error', reject);
    sock.setTimeout(20000, function () { sock.destroy(new Error('SMTP 连接超时')); });
  });
}

function buildMailData(to, subject, html) {
  const from = smtpFromAddress();
  const name = String(opt('smtpFromName', '') || opt('title', '') || '').trim();
  const domain = (from.split('@')[1] || 'localhost').replace(/[^A-Za-z0-9.-]/g, '') || 'localhost';
  const lines = [
    'From: ' + (name ? mailHeaderText(name) + ' <' + from + '>' : from),
    'To: <' + to + '>',
    'Subject: ' + mailHeaderText(subject),
    'Date: ' + new Date().toUTCString(),
    'Message-ID: <' + crypto.randomBytes(8).toString('hex') + '@' + domain + '>',
    'MIME-Version: 1.0',
    'Content-Type: text/html; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    b64(html).replace(/(.{76})/g, '$1\r\n')
  ];
  return lines.join('\r\n');
}

async function sendMail(to, subject, html) {
  const host = String(opt('smtpHost', '') || '').trim();
  const port = Number(opt('smtpPort', 465)) || 465;
  const secureOpt = String(opt('smtpSecure', 'ssl'));
  const secure = ['ssl', 'starttls', 'none'].indexOf(secureOpt) !== -1 ? secureOpt : 'ssl';
  const user = String(opt('smtpUser', '') || '').trim();
  const pass = String(opt('smtpPass', '') || '');
  const from = smtpFromAddress();
  if (!host) throw new Error('未配置 SMTP 服务器');
  if (!from) throw new Error('未配置发件人邮箱');
  const sock = await smtpConnect(host, port, secure);
  const conn = new SmtpConn(sock, host);
  try {
    let r = await conn.read();
    if (!/^220/.test(r)) throw new Error('SMTP 连接失败：' + r);
    r = await conn.cmd('EHLO ' + (os.hostname() || 'friendcircle'));
    if (!/^2/.test(r)) throw new Error('SMTP 握手失败：' + r);
    if (secure === 'starttls') {
      r = await conn.cmd('STARTTLS');
      if (!/^220/.test(r)) throw new Error('STARTTLS 失败：' + r);
      const secureSock = await new Promise(function (resolve, reject) {
        const s = tls.connect({ socket: conn.sock, servername: host }, function () { resolve(s); });
        s.once('error', reject);
      });
      conn.attach(secureSock);
      r = await conn.cmd('EHLO ' + (os.hostname() || 'friendcircle'));
      if (!/^2/.test(r)) throw new Error('SMTP 握手失败：' + r);
    }
    if (user) {
      r = await conn.cmd('AUTH LOGIN');
      if (!/^334/.test(r)) throw new Error('SMTP 服务器不支持 AUTH LOGIN');
      r = await conn.cmd(b64(user));
      if (!/^334/.test(r)) throw new Error('SMTP 认证失败：' + r);
      r = await conn.cmd(b64(pass));
      if (!/^235/.test(r)) throw new Error('SMTP 登录失败，请检查账号与密码/授权码：' + r);
    }
    r = await conn.cmd('MAIL FROM:<' + from + '>');
    if (!/^250/.test(r)) throw new Error('发件人被拒绝：' + r);
    r = await conn.cmd('RCPT TO:<' + to + '>');
    if (!/^(250|251)/.test(r)) throw new Error('收件人被拒绝：' + r);
    r = await conn.cmd('DATA');
    if (!/^354/.test(r)) throw new Error('SMTP 拒绝发送邮件：' + r);
    await conn.write(buildMailData(to, subject, html) + '\r\n.\r\n');
    r = await conn.read();
    if (!/^250/.test(r)) throw new Error('邮件发送失败：' + r);
    try { await conn.cmd('QUIT'); } catch (e) {}
  } finally {
    conn.close();
  }
}

/* 异步发送，不阻塞评论/注册请求；失败只记录日志 */
function queueMail(to, subject, html) {
  sendMail(to, subject, html).catch(function (e) {
    console.error('邮件发送失败（' + to + '）：' + (e && e.message ? e.message : e));
  });
}

function issueMailCode(scene, mail) {
  const now = Date.now();
  const key = scene + ':' + String(mail).trim().toLowerCase();
  const prev = mailCodes.get(key);
  if (prev && now - prev.sentAt < 60000) return { error: '验证码发送过于频繁，请 1 分钟后再试' };
  mailCodes.forEach(function (v, k) { if (now > v.expires + 3600000) mailCodes.delete(k); });
  const code = String(crypto.randomInt(100000, 1000000));
  mailCodes.set(key, { code: code, expires: now + 10 * 60000, sentAt: now, tries: 0 });
  return { code: code };
}

function dropMailCode(scene, mail) {
  mailCodes.delete(scene + ':' + String(mail).trim().toLowerCase());
}

function checkMailCode(scene, mail, code) {
  const key = scene + ':' + String(mail).trim().toLowerCase();
  const rec = mailCodes.get(key);
  if (!rec) return '请先获取邮箱验证码';
  if (Date.now() > rec.expires) { mailCodes.delete(key); return '验证码已过期，请重新获取'; }
  rec.tries++;
  if (rec.tries > 6) { mailCodes.delete(key); return '验证码错误次数过多，请重新获取'; }
  if (!safeEqual(String(code || '').trim(), rec.code)) return '邮箱验证码不正确';
  mailCodes.delete(key);
  return '';
}

function mailHtmlWrap(inner) {
  return '<div style="max-width:560px;margin:0 auto;padding:26px 24px;border-radius:16px;background:#f5f7fb;'
    + "font:14px/1.7 -apple-system,BlinkMacSystemFont,Segoe UI,Roboto,PingFang SC,Microsoft YaHei,sans-serif;color:#111827\">"
    + inner + '</div>';
}

function codeMailHtml(code, scene) {
  const action = scene === 'reset' ? '重置密码' : '注册账号';
  return mailHtmlWrap(
    '<h2 style="margin:0 0 12px;font-size:18px">邮箱验证码</h2>'
    + '<p style="margin:0 0 10px">你正在' + action + '，本次验证码为：</p>'
    + '<p style="margin:16px 0;font-size:30px;font-weight:700;letter-spacing:8px;color:#4f6ef7">' + code + '</p>'
    + '<p style="margin:0;color:#6b7280;font-size:13px">验证码 10 分钟内有效，请勿泄露给他人。若非本人操作，请忽略本邮件。</p>'
  );
}

function commentMailHtml(kind, post, comment, origin) {
  const site = opt('title', 'FriendCircle');
  const link = origin + '/post/' + post.cid + '/';
  const action = kind === 'reply' ? '回复了你的评论' : '发表了新评论';
  const text = esc(String(comment.text || '').slice(0, 500)).replace(/\n/g, '<br>');
  return mailHtmlWrap(
    '<h2 style="margin:0 0 12px;font-size:18px">' + (kind === 'reply' ? '收到一条新回复' : '收到一条新评论') + '</h2>'
    + '<p style="margin:0 0 10px"><strong>' + esc(comment.author) + '</strong> 在《' + esc(post.title || '无标题动态') + '》下' + action + '：</p>'
    + '<div style="margin:12px 0;padding:12px 14px;border-left:3px solid #4f6ef7;background:#fff;border-radius:8px;color:#374151">' + text + '</div>'
    + '<p style="margin:16px 0 0"><a href="' + esc(link) + '" style="color:#4f6ef7">前往 ' + esc(site) + ' 查看</a></p>'
  );
}

/* 评论/回复邮件提醒：回复优先通知被回复者，否则通知动态作者 */
function notifyCommentMail(post, comment, parentId, origin) {
  if (!mailConfigured()) return;
  const commenterMail = String(comment.mail || '').trim().toLowerCase();
  if (parentId) {
    if (opt('notifyReply', '1') !== '1') return;
    const parent = state.comments.find(function (c) { return c.coid === Number(parentId) && c.cid === post.cid; });
    if (!parent) return;
    const to = String(parent.mail || '').trim();
    if (!to || to.toLowerCase() === commenterMail) return;
    queueMail(to, '【' + opt('title', 'FriendCircle') + '】有人回复了你的评论', commentMailHtml('reply', post, comment, origin));
    return;
  }
  if (opt('notifyComment', '1') !== '1') return;
  const owner = findUser(post.uid) || state.users.find(function (u) { return u.role === 'admin'; });
  const to = owner && owner.mail ? String(owner.mail).trim() : '';
  if (!to || to.toLowerCase() === commenterMail) return;
  queueMail(to, '【' + opt('title', 'FriendCircle') + '】收到一条新评论', commentMailHtml('comment', post, comment, origin));
}

module.exports = {
  mailCodes,
  mailConfigured,
  smtpFromAddress,
  b64,
  mailHeaderText,
  SmtpConn,
  smtpConnect,
  buildMailData,
  sendMail,
  queueMail,
  issueMailCode,
  dropMailCode,
  checkMailCode,
  mailHtmlWrap,
  codeMailHtml,
  commentMailHtml,
  notifyCommentMail
};
