'use strict';

const crypto = require('node:crypto');
const { csrf, validUsername } = require('../auth');
const { ENV_PASSWORD } = require('../config');
const { htmlSend, readBody, redirect } = require('../http');
const { makeAdmin, state } = require('../state');
const { STORAGE_TYPES, cleanStorage, storageFromEnv, storageTest, relRemoteLoad, installStorage } = require('../storage/index');
const { safeEqual } = require('../utils');
const { installPage } = require('../views/admin/auth');

/* 从安装表单读取存储配置；返回 { cfg } 或 { error } */
function readStorageForm(body) {
  const type = String(body.get('storageType') || 'sqlite').toLowerCase();
  if (type === 'env') {
    const cfg = storageFromEnv();
    if (!cfg) return { error: '未检测到可用的环境变量存储配置' };
    return { cfg: cfg };
  }
  if (STORAGE_TYPES.indexOf(type) === -1) return { error: '未知的存储类型' };
  if (type === 'sqlite') return { cfg: { type: 'sqlite' } };
  if (type === 'supabase') {
    const raw = { type: type, url: body.get('stUrl'), token: body.get('stToken') };
    if (!String(raw.url || '').trim()) return { error: '请填写 Supabase 项目 URL' };
    if (!String(raw.token || '').trim()) return { error: '请填写 Supabase service_role Key' };
    if (!/^https?:\/\//i.test(String(raw.url).trim())) return { error: 'Supabase 项目 URL 需以 https:// 开头' };
    const cfg = cleanStorage(raw);
    if (!cfg) return { error: '存储配置不完整' };
    return { cfg: cfg };
  }
  const raw = {
    type: type,
    host: body.get('stHost'),
    port: body.get('stPort'),
    user: body.get('stUser'),
    password: body.get('stPassword') || '',
    database: body.get('stDatabase'),
    ssl: !!body.get('stSsl')
  };
  if (!String(raw.host || '').trim()) return { error: '请填写数据库主机地址' };
  if (!String(raw.database || '').trim()) return { error: '请填写数据库名' };
  const cfg = cleanStorage(raw);
  if (!cfg) return { error: '存储配置不完整' };
  return { cfg: cfg };
}

function handleInstall(req, res) {
  readBody(req).then(async function (body) {
    if (!safeEqual(body.get('csrf') || '', csrf())) {
      htmlSend(res, installPage('页面已过期，请刷新后重试'));
      return;
    }
    const title = (body.get('title') || '').trim();
    const username = (body.get('username') || '').trim();
    const nickname = (body.get('nickname') || '').trim();
    const mail = (body.get('mail') || '').trim();
    const password = body.get('password') || '';
    const confirm = body.get('password2') || '';
    if (!title) { htmlSend(res, installPage('请填写站点名称')); return; }
    if (!validUsername(username)) { htmlSend(res, installPage('账号需为 2-20 位字母、数字、下划线或中文')); return; }
    if (!nickname) { htmlSend(res, installPage('请填写博主昵称')); return; }
    if (!mail) { htmlSend(res, installPage('请填写博主邮箱')); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) { htmlSend(res, installPage('邮箱格式不正确')); return; }
    if (!password) { htmlSend(res, installPage('请填写管理密码')); return; }
    if (password.length < 8) { htmlSend(res, installPage('管理密码至少 8 位')); return; }
    if (password !== confirm) { htmlSend(res, installPage('两次输入的密码不一致')); return; }

    const read = readStorageForm(body);
    if (read.error) { htmlSend(res, installPage(read.error)); return; }
    const cfg = read.cfg;
    if (cfg.type !== 'sqlite') {
      const test = await storageTest(cfg);
      if (!test.ok) { htmlSend(res, installPage('存储连接失败：' + test.message)); return; }
      try {
        const remote = await relRemoteLoad(cfg);
        if (remote && remote.installed) {
          htmlSend(res, installPage('该存储中已有站点数据，请更换存储'));
          return;
        }
      } catch (e) {
        htmlSend(res, installPage('存储读取失败：' + e.message));
        return;
      }
    }

    state.site.title = title;
    state.site.nickname = nickname;
    state.site.mail = mail;
    state.site.avatar = '';
    state.site.signature = (body.get('signature') || '').trim() || '这家伙很懒，什么都没有留下。';
    state.site.description = state.site.signature;
    const adminUser = {
      uid: 1,
      username: username,
      nickname: nickname,
      mail: mail,
      role: 'admin',
      created: Math.floor(Date.now() / 1000)
    };
    const adminPwd = makeAdmin(password);
    adminUser.salt = adminPwd.salt;
    adminUser.hash = adminPwd.hash;
    state.users = [adminUser];
    state.nextUid = 2;
    state.adminEnvHash = ENV_PASSWORD ? crypto.createHash('sha256').update(ENV_PASSWORD).digest('hex') : '';
    state.storage = cfg;
    /* 初始化一条欢迎动态与博主评论，便于装完立即看到效果 */
    const now = Math.floor(Date.now() / 1000);
    state.posts = [{
      cid: 1,
      uid: 1,
      title: '欢迎来到' + title,
      slug: 'post-1',
      location: '',
      created: now - 60,
      author: nickname,
      mail: mail,
      commentsOpen: true,
      text: '如果你看到这条动态，即表示你的朋友圈已成功安装。{:jodicmhjclep:}'
    }];
    state.comments = [{
      coid: 1,
      cid: 1,
      uid: adminUser.uid,
      author: nickname,
      mail: mail,
      url: '',
      text: '恭喜你已成功安装了朋友圈，尽情享受你孤独的朋友圈吧{:fadkmoefikdo:}',
      created: now,
      parent: 0,
      status: 'approved'
    }];
    state.likes = {};
    state.installed = true;
    try {
      await installStorage(cfg, state);
    } catch (e) {
      htmlSend(res, installPage('存储连接成功但写入失败：' + (e && e.message ? e.message : '请检查账号权限')));
      return;
    }
    redirect(res, '/admin/login');
  });
}

module.exports = {
  readStorageForm,
  handleInstall
};
