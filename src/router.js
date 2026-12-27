'use strict';

const { canManagePost, commentBack, csrf, currentUser, findUser, findUserByLogin, findUserByMail, isAdmin, isSuper, mailTaken, nameTaken, validUsername } = require('./auth');
const { biliCookie, biliMpd, handleBili, handleBiliShort } = require('./bili');
const { checkCaptcha, issueCaptcha } = require('./captcha');
const { collectSearch } = require('./collect');
const { approvedComments, commentsHtml } = require('./comments');
const { PAGE_SIZE } = require('./config');
const context = require('./context');
const { owoReplace } = require('./emoji');
const { buildFeed } = require('./feed');
const { htmlSend, jsonSend, parseCookies, readBody, redirect, send } = require('./http');
const { CDN_DEFAULTS, normalizeBase, normalizeFlavor, normalizeSource } = require('./libCdn');
const { checkMailCode, codeMailHtml, dropMailCode, issueMailCode, mailConfigured, mailHtmlWrap, notifyCommentMail, sendMail } = require('./mail');
const { markdownToHtml } = require('./markdown');
const { syncUserContent } = require('./nickname');
const { linkBlank, mediaParse } = require('./media');
const postAccess = require('./postAccess');
const { resolve: resolveMeting } = require('./meting');
const { handleMetingApi } = require('./metingApi');
const { handleM3u8, publicOrigin, serveM3u8Raw, serveSegmentRedirect } = require('./parse');
const rateLimit = require('./rateLimit');
const { handleInstall } = require('./routes/install');
const { handleToolParse } = require('./routes/tools');
const { fetchLinkMeta } = require('./linkPreview');
const { mailAvatar, opt, ownerAvatar, userAvatarUrl } = require('./site');
const session = require('./session');
const { makeAdmin, saveState, state, verifyAdmin } = require('./state');
const { isRemoteBootFailed } = require('./storage');
const { serveStatic } = require('./static');
const { counterStats, recordVisit } = require('./stats');
const { esc, fmtDate, safeEqual } = require('./utils');
const { voterId } = require('./voter');
const { forgotPage, installPage, loginPage } = require('./views/admin/auth');
const { adminAccountPage, adminCommentEditPage, adminCommentsPage, adminEditor, adminPostsPage, adminSettingsPage, adminTop, adminUserEditPage, adminUsersPage } = require('./views/admin/pages');
const { adminShell } = require('./views/admin/shell');
const { adminToolsPage } = require('./views/admin/tools');
const { cardHtml, postSearchText, unlockPage } = require('./views/card');
const { listBody, requestCtx } = require('./views/list');
const { shell } = require('./views/shell');

async function handleRequest(req, res) {
  return context.run(req, res, function () { return handleRequestInner(req, res); });
}

/* 限流命中：JSON 接口返回 429 + Retry-After，页面接口返回简短文本 */
function tooMany(res, result, json) {
  const sec = result.retryAfter || 60;
  if (json) {
    jsonSend(res, 429, { error: '操作过于频繁，请 ' + sec + ' 秒后重试' }, { 'Retry-After': String(sec) });
  } else {
    send(res, 429, '操作过于频繁，请 ' + sec + ' 秒后重试', {
      'Content-Type': 'text/plain; charset=utf-8',
      'Retry-After': String(sec)
    });
  }
}

async function handleRequestInner(req, res) {
  let u;
  try {
    u = new URL(req.url, 'http://localhost');
  } catch (e) {
    send(res, 400, 'Bad Request');
    return;
  }

  let pathname;
  try { pathname = decodeURIComponent(u.pathname); } catch (e) { pathname = u.pathname; }
  if (pathname.length > 1 && pathname.charAt(pathname.length - 1) === '/') {
    pathname = pathname.slice(0, -1);
  }

  if (serveStatic(req, res, pathname)) return;

  /* 远程存储 configured 但暂时不可用：不要进入安装流程，避免空状态覆盖已有数据 */
  if (!state.installed && isRemoteBootFailed()) {
    htmlSend(res, [
      '<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8">',
      '<meta name="viewport" content="width=device-width,initial-scale=1">',
      '<title>数据库未就绪</title>',
      '<style>body{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;max-width:680px;margin:48px auto;padding:0 20px;color:#2b2b2b;line-height:1.75}',
      'h1{font-size:22px;margin-bottom:8px}code{background:#f2f3f5;padding:2px 6px;border-radius:4px;font-size:.92em}',
      '.tip{background:#f6ffed;border-left:4px solid #52c41a;padding:12px 16px;margin:18px 0}',
      '.warn{background:#fff7e6;border-left:4px solid #fa8c16;padding:12px 16px;margin:18px 0}',
      'ol{padding-left:22px;margin:8px 0}li{margin:6px 0}small{color:#888}</style></head><body>',
      '<h1>数据库未就绪</h1>',
      '<div class="tip"><strong>数据仍在数据库中</strong>，只是当前无法连接。安装流程被临时关闭，是为了防止空数据覆盖原有内容。数据库恢复后，刷新页面即可。</div>',
      '<div class="warn"><strong>如果你确实要重新安装</strong>（会新建空白站点，请先确认不再需要原有数据）：',
      '<ol>',
      '<li>删除 <code>/data/storage.json</code></li>',
      '<li>重启 node 项目</li>',
      '<li>访问站点，进入安装页</li>',
      '</ol>',
      '</div></body></html>'
    ].join(''), 503);
    return;
  }

  /* 首次安装：完成前整站只开放 /install */
  if (!state.installed) {
    if (pathname === '/install' && req.method === 'GET') { htmlSend(res, installPage('')); return; }
    if (pathname === '/install' && req.method === 'POST') {
      const l = rateLimit.consume(req, 'install');
      if (!l.ok) { tooMany(res, l, false); return; }
      handleInstall(req, res);
      return;
    }
    redirect(res, '/install');
    return;
  }
  if (pathname === '/install') { redirect(res, '/'); return; }

  if (req.method === 'GET' && (pathname === '/b' || pathname === '/bili')) {
    handleBili(req, res);
    return;
  }
  if (req.method === 'GET' && pathname === '/m3u8') {
    handleM3u8(req, res);
    return;
  }
  /* /hls/ 路由内 http→https 跳转：只回 302 Location，不转发视频字节 */
  if (req.method === 'GET' && pathname === '/hls/seg') {
    await serveSegmentRedirect(req, res, u.searchParams.get('url') || '');
    return;
  }
  /* 路径形式：/hls/https://host/path/index.m3u8（: 与 / 不转码） */
  const hlsPath = pathname.match(/^\/hls\/(.+)$/);
  if (req.method === 'GET' && hlsPath) {
    let rawUrl = hlsPath[1];
    try { rawUrl = decodeURIComponent(rawUrl); } catch (e) { /* 含非法百分号时按原样处理 */ }
    rawUrl = rawUrl.replace(/^(https?):\/+/i, '$1://');
    await serveM3u8Raw(res, rawUrl.trim());
    return;
  }
  /* 短链：/b/BVxxxx 返回 DASH JSON（video / audio / mpd） */
  const biliShort = pathname.match(/^\/b\/(BV[0-9A-Za-z]+)$/);
  if (req.method === 'GET' && biliShort) {
    await handleBiliShort(req, res, biliShort[1]);
    return;
  }


  if (req.method === 'POST' && pathname === '/like.php') {
    const l = rateLimit.consume(req, 'like');
    if (!l.ok) { tooMany(res, l, true); return; }
    handleLike(req, res);
    return;
  }
  if (req.method === 'POST' && pathname === '/comments-ajax.php') {
    const l = rateLimit.consume(req, 'comment');
    if (!l.ok) { tooMany(res, l, true); return; }
    handleComment(req, res);
    return;
  }
  if ((req.method === 'POST' || req.method === 'GET') && pathname === '/forget.php') {
    redirect(res, '/', [
      '__typecho_remember_author=; Path=/; Max-Age=0; SameSite=Lax',
      '__typecho_remember_mail=; Path=/; Max-Age=0; SameSite=Lax',
      '__typecho_remember_url=; Path=/; Max-Age=0; SameSite=Lax'
    ]);
    return;
  }

  /* 后台 */
  if (pathname === '/admin/login') {
    if (req.method === 'GET') {
      if (isAdmin(req)) { redirect(res, '/admin'); return; }
      const resetOk = u.searchParams.get('reset') === '1' ? '密码已重置，请使用新密码登录' : '';
      htmlSend(res, loginPage('', '', resetOk));
      return;
    }
    if (req.method === 'POST') {
      const l = rateLimit.consume(req, 'login');
      if (!l.ok) { tooMany(res, l, false); return; }
      readBody(req).then(function (body) {
        if (!safeEqual(body.get('csrf') || '', csrf())) {
          htmlSend(res, loginPage('页面已过期，请重试'), 400);
          return;
        }
        const loginName = String(body.get('username') || '').trim().toLowerCase();
        const lock = rateLimit.blocked(req, 'loginFail', loginName);
        if (!lock.ok) { tooMany(res, lock, false); return; }
        const user = findUserByLogin(loginName);
        if (!user || !verifyAdmin(body.get('password') || '', user)) {
          rateLimit.consume(req, 'loginFail', loginName);
          htmlSend(res, loginPage('账号或密码不正确'), 401);
          return;
        }
        rateLimit.clear(req, 'loginFail', loginName);
        const sess = session.createSession(user.uid);
        redirect(res, '/admin', [session.sessionCookie(sess.token)]);
      });
      return;
    }
  }

  /* 注册：成功后直接登录（需在站点设置中开启注册） */
  if (pathname === '/admin/register') {
    if (opt('registerEnabled', '0') !== '1') { redirect(res, '/admin/login'); return; }
    if (req.method === 'GET') { redirect(res, '/admin/login'); return; }
    if (req.method === 'POST') {
      const l = rateLimit.consume(req, 'register');
      if (!l.ok) { tooMany(res, l, false); return; }
      readBody(req).then(function (body) {
        if (!safeEqual(body.get('csrf') || '', csrf())) {
          htmlSend(res, loginPage('页面已过期，请重试', 'register'), 400);
          return;
        }
        const username = (body.get('username') || '').trim();
        const nickname = (body.get('nickname') || '').trim() || username;
        const mail = (body.get('mail') || '').trim();
        const password = body.get('password') || '';
        const confirm = body.get('password2') || '';
        const mailOn = mailConfigured();
        if (!validUsername(username)) { htmlSend(res, loginPage('账号需为 2-20 位字母、数字、下划线或中文', 'register'), 400); return; }
        if (nameTaken(username)) {
          htmlSend(res, loginPage('该账号已被注册', 'register'), 400);
          return;
        }
        if (nickname !== username && nameTaken(nickname)) {
          htmlSend(res, loginPage('该昵称已被其他账号使用', 'register'), 400);
          return;
        }
        if (mailOn && !mail) { htmlSend(res, loginPage('请填写邮箱以接收验证码', 'register'), 400); return; }
        if (mail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) { htmlSend(res, loginPage('邮箱格式不正确', 'register'), 400); return; }
        if (mailTaken(mail)) { htmlSend(res, loginPage('该邮箱已被其他账号使用', 'register'), 400); return; }
        if (password.length < 8) { htmlSend(res, loginPage('密码至少 8 位', 'register'), 400); return; }
        if (password !== confirm) { htmlSend(res, loginPage('两次输入的密码不一致', 'register'), 400); return; }
        if (mailOn) {
          const badCode = checkMailCode('register', mail, body.get('code') || '');
          if (badCode) { htmlSend(res, loginPage(badCode, 'register'), 400); return; }
        }
        const pwd = makeAdmin(password);
        const user = {
          uid: state.nextUid++,
          username: username,
          nickname: nickname,
          mail: mail,
          salt: pwd.salt,
          hash: pwd.hash,
          role: 'user',
          created: Math.floor(Date.now() / 1000)
        };
        state.users.push(user);
        saveState();
        const sess = session.createSession(user.uid);
        redirect(res, '/admin', [session.sessionCookie(sess.token)]);
      });
      return;
    }
  }

  /* 人机验证图形验证码（获取邮箱验证码前必须通过） */
  if (req.method === 'GET' && pathname === '/admin/captcha') {
    const l = rateLimit.consume(req, 'captcha');
    if (!l.ok) { tooMany(res, l, true); return; }
    jsonSend(res, issueCaptcha());
    return;
  }

  /* 发送邮箱验证码（注册 / 找回密码） */
  if (req.method === 'POST' && pathname === '/admin/mail-code') {
    const l = rateLimit.consume(req, 'mailCode');
    if (!l.ok) { tooMany(res, l, true); return; }
    readBody(req).then(function (body) {
      if (!safeEqual(body.get('csrf') || '', csrf())) { jsonSend(res, { error: '页面已过期，请刷新后重试' }); return; }
      if (opt('captchaEnabled', '0') === '1') {
        const badCaptcha = checkCaptcha(body.get('captchaId'), body.get('captcha'));
        if (badCaptcha) { jsonSend(res, { error: badCaptcha }); return; }
      }
      const scene = body.get('scene') === 'reset' ? 'reset' : 'register';
      const mail = String(body.get('mail') || '').trim();
      if (!mailConfigured()) { jsonSend(res, { error: '站点尚未开启邮件功能' }); return; }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) { jsonSend(res, { error: '请填写正确的邮箱地址' }); return; }
      if (scene === 'register') {
        if (opt('registerEnabled', '0') !== '1') { jsonSend(res, { error: '站点未开放注册' }); return; }
        if (mailTaken(mail)) { jsonSend(res, { error: '该邮箱已被其他账号使用' }); return; }
      } else if (!findUserByMail(mail)) {
        jsonSend(res, { error: '该邮箱未注册' });
        return;
      }
      const issued = issueMailCode(scene, mail);
      if (issued.error) { jsonSend(res, { error: issued.error }); return; }
      sendMail(mail, '【' + opt('title', 'FriendCircle') + '】邮箱验证码', codeMailHtml(issued.code, scene))
        .then(function () { jsonSend(res, { ok: 1, message: '验证码已发送，请查收邮件（含垃圾箱）' }); })
        .catch(function (e) {
          dropMailCode(scene, mail);
          console.error('验证码邮件发送失败：' + (e && e.message ? e.message : e));
          jsonSend(res, { error: '邮件发送失败：' + (e && e.message ? e.message : '请检查 SMTP 配置') });
        });
    });
    return;
  }

  /* 找回密码页面 */
  if (pathname === '/admin/forgot') {
    if (req.method === 'GET') {
      if (isAdmin(req)) { redirect(res, '/admin'); return; }
      htmlSend(res, forgotPage(''));
      return;
    }
  }

  /* 邮箱验证码重置密码 */
  if (req.method === 'POST' && pathname === '/admin/reset') {
    const l = rateLimit.consume(req, 'reset');
    if (!l.ok) { tooMany(res, l, false); return; }
    readBody(req).then(function (body) {
      if (!safeEqual(body.get('csrf') || '', csrf())) { htmlSend(res, forgotPage('页面已过期，请重试'), 400); return; }
      const mail = String(body.get('mail') || '').trim();
      const code = String(body.get('code') || '').trim();
      const password = body.get('password') || '';
      const confirm = body.get('password2') || '';
      if (!mailConfigured()) { htmlSend(res, forgotPage('站点未开启邮件功能，请联系管理员重置密码'), 400); return; }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) { htmlSend(res, forgotPage('邮箱格式不正确'), 400); return; }
      const target = findUserByMail(mail);
      if (!target) { htmlSend(res, forgotPage('该邮箱未注册'), 400); return; }
      if (!code) { htmlSend(res, forgotPage('请填写邮箱验证码'), 400); return; }
      if (password.length < 8) { htmlSend(res, forgotPage('新密码至少 8 位'), 400); return; }
      if (password !== confirm) { htmlSend(res, forgotPage('两次输入的密码不一致'), 400); return; }
      const badCode = checkMailCode('reset', mail, code);
      if (badCode) { htmlSend(res, forgotPage(badCode), 400); return; }
      const pwd = makeAdmin(password);
      target.salt = pwd.salt;
      target.hash = pwd.hash;
      saveState();
      session.deleteUserSessions(target.uid);
      redirect(res, '/admin/login?reset=1');
    });
    return;
  }

  /* 本站 Meting API：公开 GET，供 APlayer data-api 实时拉取 */
  if (pathname === '/meting/api') {
    handleMetingApi(req, res, u);
    return;
  }

  /* 解析工具：公开访问，不校验登录 */
  if (req.method === 'GET' && pathname === '/tools') {
    htmlSend(res, adminToolsPage());
    return;
  }
  if (req.method === 'GET' && pathname === '/tools/mpd') {
    try {
      const xml = await biliMpd(req);
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/dash+xml; charset=utf-8');
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Cache-Control', 'no-store');
      res.end(xml);
    } catch (e) {
      res.statusCode = 502;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Cache-Control', 'no-store');
      res.end('MPD 生成失败：' + (e && e.message ? e.message : '网络错误'));
    }
    return;
  }
  if (req.method === 'POST' && pathname === '/tools/parse') {
    handleToolParse(req, res);
    return;
  }
  /* 链接预览：公开只读，服务端代为抓取 og 信息（含 SSRF 防护与限流） */
  if (req.method === 'GET' && pathname === '/tools/link-preview') {
    const rate = rateLimit.consume(req, 'linkPreview');
    if (!rate.ok) { tooMany(res, rate, true); return; }
    const meta = await fetchLinkMeta(u.searchParams.get('url') || '');
    jsonSend(res, 200, meta, { 'Cache-Control': 'public, max-age=3600' });
    return;
  }
  if (pathname === '/admin/logout') {
    session.deleteSession(req);
    redirect(res, '/admin', [session.clearSessionCookie()]);
    return;
  }

  if (pathname.indexOf('/admin') === 0) {
    const user = currentUser(req);
    if (!user) {
      redirect(res, '/admin/login');
      return;
    }

    if (pathname === '/admin/comments' && req.method === 'GET') {
      htmlSend(res, adminCommentsPage('', user, u.searchParams));
      return;
    }
    const commentEditMatch = pathname.match(/^\/admin\/comment-edit\/(\d+)$/);
    if (commentEditMatch && req.method === 'GET') {
      const me = currentUser(req);
      const c = state.comments.find(function (x) { return x.coid === Number(commentEditMatch[1]); });
      const post = c ? state.posts.find(function (p) { return p.cid === c.cid; }) : null;
      if (!c) { htmlSend(res, adminShell('未找到', adminTop(me) + '<div class="card">评论不存在</div>'), 404); return; }
      if (!canManagePost(me, post)) {
        htmlSend(res, adminShell('无权访问', adminTop(me) + '<div class="card">你只能编辑自己动态下的评论</div>'), 403);
        return;
      }
      htmlSend(res, adminCommentEditPage(c, post, '', me, u.searchParams.get('back')));
      return;
    }
    if (pathname === '/admin/users' && req.method === 'GET') {
      if (!isSuper(user)) { redirect(res, '/admin'); return; }
      htmlSend(res, adminUsersPage(
        u.searchParams.get('err') === 'last' ? '至少需要保留一个管理员账号' : '',
        u.searchParams.get('ok') === '1' ? '已保存' : '',
        user
      ));
      return;
    }
    const userEditMatch = pathname.match(/^\/admin\/user-edit\/(\d+)$/);
    if (userEditMatch && req.method === 'GET') {
      if (!isSuper(user)) { redirect(res, '/admin'); return; }
      const target = findUser(userEditMatch[1]);
      if (!target) { htmlSend(res, adminShell('未找到', adminTop(user) + '<div class="card">账号不存在</div>'), 404); return; }
      htmlSend(res, adminUserEditPage(target, '', user));
      return;
    }
    if (pathname === '/admin/posts' && req.method === 'GET') {
      htmlSend(res, adminPostsPage(user));
      return;
    }
    if (pathname === '/admin' && req.method === 'GET') {
      htmlSend(res, adminEditor(null, '', user));
      return;
    }
    if (pathname === '/admin/settings' && req.method === 'GET') {
      if (!isSuper(user)) { redirect(res, '/admin/account'); return; }
      htmlSend(res, adminSettingsPage('', u.searchParams.get('ok') === '1', user));
      return;
    }
    if (pathname === '/admin/collect' && req.method === 'GET') {
      collectSearch(req, res, u);
      return;
    }
    if (pathname === '/admin/account' && req.method === 'GET') {
      htmlSend(res, adminAccountPage('', u.searchParams.get('ok') === '1' ? '资料已更新' : '', user));
      return;
    }
    if (pathname === '/admin/new' && req.method === 'GET') {
      htmlSend(res, adminEditor(null, '', user));
      return;
    }
    if (pathname === '/admin/password' && req.method === 'GET') {
      redirect(res, '/admin/account');
      return;
    }
    if (pathname === '/admin/password' && req.method === 'POST') {
      readBody(req).then(function (body) {
        const me = currentUser(req);
        if (!me) { redirect(res, '/admin/login'); return; }
        if (!safeEqual(body.get('csrf') || '', csrf())) {
          htmlSend(res, adminAccountPage('页面已过期，请重试', '', me));
          return;
        }
        if (!verifyAdmin(body.get('current') || '', me)) {
          htmlSend(res, adminAccountPage('当前密码不正确', '', me));
          return;
        }
        const next = body.get('next') || '';
        if (next.length < 8) {
          htmlSend(res, adminAccountPage('新密码至少 8 位', '', me));
          return;
        }
        if (next !== (body.get('confirm') || '')) {
          htmlSend(res, adminAccountPage('两次输入的新密码不一致', '', me));
          return;
        }
        const pwd = makeAdmin(next);
        me.salt = pwd.salt;
        me.hash = pwd.hash;
        saveState();
        session.deleteUserSessions(me.uid, session.currentToken(req));
        redirect(res, '/admin/account?ok=1');
      });
      return;
    }
    if (pathname === '/admin/profile' && req.method === 'POST') {
      readBody(req).then(function (body) {
        const me = currentUser(req);
        if (!me) { redirect(res, '/admin/login'); return; }
        if (!safeEqual(body.get('csrf') || '', csrf())) {
          htmlSend(res, adminAccountPage('页面已过期，请重试', '', me));
          return;
        }
        const nickname = (body.get('nickname') || '').trim();
        const mail = (body.get('mail') || '').trim();
        const avatar = (body.get('avatar') || '').trim();
        if (!nickname) { htmlSend(res, adminAccountPage('昵称不能为空', '', me)); return; }
        if (nameTaken(nickname, me.uid)) { htmlSend(res, adminAccountPage('该昵称已被其他账号使用', '', me)); return; }
        if (mail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) {
          htmlSend(res, adminAccountPage('邮箱格式不正确', '', me));
          return;
        }
        if (mailTaken(mail, me.uid)) { htmlSend(res, adminAccountPage('该邮箱已被其他账号使用', '', me)); return; }
        if (avatar && !userAvatarUrl({ avatar: avatar })) {
          htmlSend(res, adminAccountPage('自定义头像地址需为站内路径或 http(s) 图片地址', '', me));
          return;
        }
        const oldMail = me.mail;
        me.nickname = nickname;
        me.mail = mail;
        me.avatar = avatar;
        syncUserContent(state, me, nickname, mail, [oldMail]);
        saveState();
        redirect(res, '/admin/account?ok=1');
      });
      return;
    }
    const editMatch = pathname.match(/^\/admin\/edit\/(\d+)$/);
    if (editMatch && req.method === 'GET') {
      const me = currentUser(req);
      const post = state.posts.find(function (p) { return p.cid === Number(editMatch[1]); });
      if (!post) { htmlSend(res, adminShell('未找到', adminTop(me) + '<div class="card">动态不存在</div>'), 404); return; }
      if (!canManagePost(me, post)) {
        htmlSend(res, adminShell('无权访问', adminTop(me) + '<div class="card">你只能编辑自己的动态</div>'), 403);
        return;
      }
      htmlSend(res, adminEditor(post, '', me));
      return;
    }
    if (pathname === '/admin/save' && req.method === 'POST') {
      readBody(req).then(function (body) {
        const me = currentUser(req);
        if (!me) { redirect(res, '/admin/login'); return; }
        if (!safeEqual(body.get('csrf') || '', csrf())) {
          htmlSend(res, adminEditor(null, '页面已过期，请重试', me));
          return;
        }
        const title = (body.get('title') || '').trim();
        const text = body.get('text') || '';
        if (!title) { htmlSend(res, adminEditor(null, '标题不能为空', me)); return; }
        const cid = Number(body.get('cid') || 0);
        if (cid) {
          const post = state.posts.find(function (p) { return p.cid === cid; });
          if (!post) { htmlSend(res, adminEditor(null, '动态不存在', me)); return; }
          if (!canManagePost(me, post)) { htmlSend(res, adminEditor(null, '你只能编辑自己的动态', me), 403); return; }
          post.title = title;
          post.text = text;
          post.location = (body.get('location') || '').trim();
          post.commentsOpen = body.get('commentsOpen') === '1';
          post.hidden = body.get('hidden') === '1';
          const clearEnc = body.get('clearEnc') === '1';
          const newPwd = body.get('encPassword') || '';
          if (clearEnc || newPwd) {
            if (!clearEnc && newPwd) {
              const h = postAccess.hashPassword(newPwd);
              post.encSalt = h.salt;
              post.encHash = h.hash;
            } else {
              delete post.encSalt;
              delete post.encHash;
            }
          }
        } else {
          const nextCid = state.posts.reduce(function (m, p) { return Math.max(m, p.cid); }, 0) + 1;
          const newPost = {
            cid: nextCid,
            uid: me.uid,
            title: title,
            slug: 'post-' + nextCid,
            location: (body.get('location') || '').trim(),
            created: Math.floor(Date.now() / 1000),
            author: me.nickname || me.username,
            mail: me.mail || '',
            commentsOpen: body.get('commentsOpen') === '1',
            hidden: body.get('hidden') === '1',
            text: text
          };
          const newPwd = body.get('encPassword') || '';
          if (newPwd) {
            const h = postAccess.hashPassword(newPwd);
            newPost.encSalt = h.salt;
            newPost.encHash = h.hash;
          }
          state.posts.push(newPost);
        }
        saveState();
        redirect(res, '/admin/posts');
      });
      return;
    }
    if (pathname === '/admin/delete' && req.method === 'POST') {
      readBody(req).then(function (body) {
        const me = currentUser(req);
        if (!safeEqual(body.get('csrf') || '', csrf())) { redirect(res, '/admin/posts'); return; }
        if (!me) { redirect(res, '/admin/login'); return; }
        const cid = Number(body.get('cid') || 0);
        const post = state.posts.find(function (p) { return p.cid === cid; });
        if (!canManagePost(me, post)) { redirect(res, '/admin/posts'); return; }
        state.posts = state.posts.filter(function (p) { return p.cid !== cid; });
        state.comments = state.comments.filter(function (c) { return c.cid !== cid; });
        delete state.likes[String(cid)];
        if (state.likeVoters) delete state.likeVoters[String(cid)];
        saveState();
        redirect(res, '/admin/posts');
      });
      return;
    }
    if (pathname === '/admin/comment-update' && req.method === 'POST') {
      readBody(req).then(function (body) {
        const me = currentUser(req);
        const back = commentBack(body.get('back'));
        if (!me) { redirect(res, '/admin/login'); return; }
        if (!safeEqual(body.get('csrf') || '', csrf())) { redirect(res, back); return; }
        const coid = Number(body.get('coid') || 0);
        const c = state.comments.find(function (x) { return x.coid === coid; });
        const post = c ? state.posts.find(function (p) { return p.cid === c.cid; }) : null;
        if (!c || !canManagePost(me, post)) { redirect(res, back); return; }
        const text = (body.get('text') || '').trim();
        if (!text) {
          htmlSend(res, adminCommentEditPage(c, post, '评论内容不能为空', me, back));
          return;
        }
        if (text.length > 2000) {
          htmlSend(res, adminCommentEditPage(c, post, '评论内容不能超过 2000 字', me, back));
          return;
        }
        c.text = text;
        saveState();
        redirect(res, back);
      });
      return;
    }
    if (pathname === '/admin/user-update' && req.method === 'POST') {
      readBody(req).then(function (body) {
        const me = currentUser(req);
        if (!me || !isSuper(me)) { redirect(res, '/admin'); return; }
        if (!safeEqual(body.get('csrf') || '', csrf())) { redirect(res, '/admin/users'); return; }
        const target = findUser(Number(body.get('uid') || 0));
        if (!target) { redirect(res, '/admin/users'); return; }
        const nickname = (body.get('nickname') || '').trim();
        const mail = (body.get('mail') || '').trim();
        const password = body.get('password') || '';
        if (!nickname) { htmlSend(res, adminUserEditPage(target, '昵称不能为空', me)); return; }
        if (nameTaken(nickname, target.uid)) { htmlSend(res, adminUserEditPage(target, '该昵称已被其他账号使用', me)); return; }
        if (mail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) { htmlSend(res, adminUserEditPage(target, '邮箱格式不正确', me)); return; }
        if (mailTaken(mail, target.uid)) { htmlSend(res, adminUserEditPage(target, '该邮箱已被其他账号使用', me)); return; }
        if (password && password.length < 8) { htmlSend(res, adminUserEditPage(target, '密码至少 8 位', me)); return; }
        let role = target.role;
        if (Number(target.uid) !== Number(me.uid)) {
          role = body.get('role') === 'admin' ? 'admin' : 'user';
          if (target.role === 'admin' && role !== 'admin' && state.users.filter(function (x) { return x.role === 'admin'; }).length <= 1) {
            htmlSend(res, adminUserEditPage(target, '至少需要保留一个管理员账号', me));
            return;
          }
        }
        const oldMail = target.mail;
        target.nickname = nickname;
        target.mail = mail;
        const prevRole = target.role;
        target.role = role;
        if (password) {
          const pwd = makeAdmin(password);
          target.salt = pwd.salt;
          target.hash = pwd.hash;
        }
        syncUserContent(state, target, nickname, mail, [oldMail]);
        saveState();
        if (password || (Number(target.uid) !== Number(me.uid) && prevRole !== role)) {
          session.deleteUserSessions(target.uid, Number(target.uid) === Number(me.uid) ? session.currentToken(req) : '');
        }
        redirect(res, '/admin/users?ok=1');
      });
      return;
    }
    if (pathname === '/admin/user-delete' && req.method === 'POST') {
      readBody(req).then(function (body) {
        const me = currentUser(req);
        if (!me || !isSuper(me)) { redirect(res, '/admin'); return; }
        if (!safeEqual(body.get('csrf') || '', csrf())) { redirect(res, '/admin/users'); return; }
        const target = findUser(Number(body.get('uid') || 0));
        if (!target || Number(target.uid) === Number(me.uid)) { redirect(res, '/admin/users'); return; }
        if (target.role === 'admin' && state.users.filter(function (x) { return x.role === 'admin'; }).length <= 1) {
          redirect(res, '/admin/users?err=last');
          return;
        }
        const cids = state.posts.filter(function (p) { return Number(p.uid) === Number(target.uid); })
          .map(function (p) { return p.cid; });
        state.users = state.users.filter(function (x) { return Number(x.uid) !== Number(target.uid); });
        state.posts = state.posts.filter(function (p) { return Number(p.uid) !== Number(target.uid); });
        state.comments = state.comments.filter(function (c) { return cids.indexOf(c.cid) === -1; });
        cids.forEach(function (cid) {
          delete state.likes[String(cid)];
          if (state.likeVoters) delete state.likeVoters[String(cid)];
        });
        saveState();
        session.deleteUserSessions(target.uid);
        redirect(res, '/admin/users?ok=1');
      });
      return;
    }
    if (pathname === '/admin/comment-status' && req.method === 'POST') {
      readBody(req).then(function (body) {
        const back = commentBack(body.get('back'));
        if (!safeEqual(body.get('csrf') || '', csrf())) { redirect(res, back); return; }
        const me = currentUser(req);
        const coid = Number(body.get('coid') || 0);
        const status = body.get('status') === 'pending' ? 'pending' : 'approved';
        const c = state.comments.find(function (x) { return x.coid === coid; });
        const post = c ? state.posts.find(function (p) { return p.cid === c.cid; }) : null;
        if (c && canManagePost(me, post)) {
          const was = c.status;
          c.status = status;
          saveState();
          /* 审核通过时补发提醒；此前 pending 不通知，避免绕过审核 */
          if (was !== 'approved' && status === 'approved' && post) {
            notifyCommentMail(post, c, c.parent, publicOrigin(req));
          }
        }
        redirect(res, back);
      });
      return;
    }
    if (pathname === '/admin/comment-delete' && req.method === 'POST') {
      readBody(req).then(function (body) {
        const back = commentBack(body.get('back'));
        if (!safeEqual(body.get('csrf') || '', csrf())) { redirect(res, back); return; }
        const me = currentUser(req);
        const coid = Number(body.get('coid') || 0);
        const c = state.comments.find(function (x) { return x.coid === coid; });
        const post = c ? state.posts.find(function (p) { return p.cid === c.cid; }) : null;
        if (c && canManagePost(me, post)) {
          state.comments = state.comments.filter(function (x) { return x.coid !== coid; });
          saveState();
        }
        redirect(res, back);
      });
      return;
    }
    if (pathname === '/admin/settings' && req.method === 'POST') {
      readBody(req).then(function (body) {
        const me = currentUser(req);
        if (!me || !isSuper(me)) { redirect(res, '/admin'); return; }
        if (!safeEqual(body.get('csrf') || '', csrf())) { redirect(res, '/admin/settings'); return; }
        /* 分容器提交：只更新当前表单实际包含的字段，避免互相覆盖 */
        const has = function (k) { return body.has(k); };
        ['title', 'signature', 'cover', 'logo', 'bgm', 'friends'].forEach(function (k) {
          if (has(k)) state.site[k] = String(body.get(k) || '').trim();
        });
        /* 订阅源频道描述跟随后台个性签名 */
        if (has('signature')) state.site.description = state.site.signature;
        if (has('profileMode')) state.site.profileMode = body.get('profileMode') === 'site' ? 'site' : 'admin';
        if (has('avatarSource')) {
          const src = String(body.get('avatarSource') || '').trim();
          state.site.avatarSource = ['gravatar', 'cravatar', 'weavatar', 'loli', 'lty', 'gravatarCn', 'sep', 'zeruns', 'qbox', 'helingqi'].indexOf(src) !== -1 ? src : 'gravatar';
        }
        if (has('coverType')) {
          state.site.coverType = ['auto', 'image', 'video'].indexOf(body.get('coverType')) !== -1 ? body.get('coverType') : 'auto';
        }
        if (has('darkMode')) {
          state.site.darkMode = ['auto', 'light', 'dark'].indexOf(body.get('darkMode')) !== -1 ? body.get('darkMode') : 'auto';
        }
        if (has('inlineComments')) state.site.inlineComments = Math.max(1, Number(body.get('inlineComments')) || 5);
        if (has('counterEnabled')) state.site.counterEnabled = body.get('counterEnabled') === '0' ? '0' : '1';
        if (has('rssEnabled')) state.site.rssEnabled = body.get('rssEnabled') === '1' ? '1' : '0';
        if (has('registerEnabled')) state.site.registerEnabled = body.get('registerEnabled') === '1' ? '1' : '0';
        if (has('commentReview')) state.site.commentReview = body.get('commentReview') === '1' ? '1' : '0';
        if (has('loginBg')) state.site.loginBg = String(body.get('loginBg') || '').trim();
        if (has('biliCookie')) state.site.biliCookie = String(body.get('biliCookie') || '').trim();
        if (has('collectEnabled')) state.site.collectEnabled = body.get('collectEnabled') === '1' ? '1' : '0';
        if (has('collectApi')) state.site.collectApi = String(body.get('collectApi') || '').trim();
        if (has('collectParse')) state.site.collectParse = String(body.get('collectParse') || '').trim();
        if (has('counterPosition')) {
          const pos = body.get('counterPosition');
          state.site.counterPosition = ['bottom-right', 'bottom-left', 'top-right', 'top-left'].indexOf(pos) !== -1 ? pos : 'bottom-right';
        }
        if (has('counterRefresh')) state.site.counterRefresh = Math.max(0, Number(body.get('counterRefresh')) || 0);
        /* 前端库来源：jsDelivr / cdnjs / 本地 / 自定义 CDN（自定义只需一个根地址 + 路径格式） */
        if (has('libSource')) state.site.libSource = normalizeSource(body.get('libSource'));
        if (has('libCdnFlavor')) state.site.libCdnFlavor = normalizeFlavor(body.get('libCdnFlavor'));
        if (has('libCdnBase')) {
          state.site.libCdnBase = normalizeBase(body.get('libCdnBase'), CDN_DEFAULTS[normalizeFlavor(state.site.libCdnFlavor)]);
        }
        /* 邮件通知（SMTP）：先用待写入的值校验，避免校验失败时已改动内存状态 */
        if (has('mailEnabled')) {
          const mailOn = body.get('mailEnabled') === '1' ? '1' : '0';
          const nextHost = has('smtpHost') ? String(body.get('smtpHost') || '').trim() : state.site.smtpHost;
          const nextUser = has('smtpUser') ? String(body.get('smtpUser') || '').trim() : state.site.smtpUser;
          const nextFrom = has('smtpFrom') ? String(body.get('smtpFrom') || '').trim() : state.site.smtpFrom;
          if (mailOn === '1' && !nextHost) {
            htmlSend(res, adminSettingsPage('已开启邮件功能，请填写 SMTP 服务器', '', me));
            return;
          }
          if (mailOn === '1' && !(nextFrom || nextUser)) {
            htmlSend(res, adminSettingsPage('已开启邮件功能，请填写发件人邮箱或 SMTP 账号', '', me));
            return;
          }
        }
        if (has('mailEnabled')) state.site.mailEnabled = body.get('mailEnabled') === '1' ? '1' : '0';
        if (has('captchaEnabled')) state.site.captchaEnabled = body.get('captchaEnabled') === '1' ? '1' : '0';
        if (has('notifyComment')) state.site.notifyComment = body.get('notifyComment') === '0' ? '0' : '1';
        if (has('notifyReply')) state.site.notifyReply = body.get('notifyReply') === '0' ? '0' : '1';
        if (has('smtpHost')) state.site.smtpHost = String(body.get('smtpHost') || '').trim();
        if (has('smtpPort')) state.site.smtpPort = Math.max(1, Number(body.get('smtpPort')) || 465);
        if (has('smtpSecure')) {
          state.site.smtpSecure = ['ssl', 'starttls', 'none'].indexOf(body.get('smtpSecure')) !== -1 ? body.get('smtpSecure') : 'ssl';
        }
        if (has('smtpUser')) state.site.smtpUser = String(body.get('smtpUser') || '').trim();
        if (has('smtpFrom')) state.site.smtpFrom = String(body.get('smtpFrom') || '').trim();
        if (has('smtpFromName')) state.site.smtpFromName = String(body.get('smtpFromName') || '').trim();
        const newMailPass = String(body.get('smtpPass') || '');
        if (newMailPass) state.site.smtpPass = newMailPass;
        saveState();
        redirect(res, '/admin/settings?ok=1');
      });
      return;
    }

    /* 发送测试邮件 */
    if (pathname === '/admin/mail-test' && req.method === 'POST') {
      readBody(req).then(function (body) {
        const me = currentUser(req);
        if (!me || !isSuper(me)) { redirect(res, '/admin'); return; }
        if (!safeEqual(body.get('csrf') || '', csrf())) { redirect(res, '/admin/settings'); return; }
        const to = String(body.get('to') || '').trim();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
          htmlSend(res, adminSettingsPage('测试收件邮箱格式不正确', '', me));
          return;
        }
        if (!mailConfigured()) {
          htmlSend(res, adminSettingsPage('请先开启邮件功能并填写 SMTP 服务器、发件人邮箱', '', me));
          return;
        }
        sendMail(to, '【测试】' + opt('title', 'FriendCircle') + ' 邮件配置正常',
          mailHtmlWrap('<h2 style="margin:0 0 12px;font-size:18px">邮件配置正常</h2>'
            + '<p style="margin:0">这是一封来自 ' + esc(opt('title', 'FriendCircle')) + ' 的测试邮件，说明 SMTP 配置可用。</p>'))
          .then(function () { htmlSend(res, adminSettingsPage('', '测试邮件已发送至 ' + to, me)); })
          .catch(function (e) { htmlSend(res, adminSettingsPage('邮件发送失败：' + (e && e.message ? e.message : e), '', me)); });
      });
      return;
    }

    htmlSend(res, adminShell('404', adminTop(user) + '<div class="card">页面不存在</div>'), 404);
    return;
  }

  /* 统计 JSON */
  if (u.searchParams.get('counter_stats') === 'json') {
    jsonSend(res, counterStats(), { 'Cache-Control': 'no-store' });
    return;
  }

  /* RSS */
  if (pathname === '/feed.xml') {
    send(res, 200, buildFeed(req), { 'Content-Type': 'text/xml; charset=utf-8' });
    return;
  }

  /* 加密动态解锁 */
  const unlockMatch = pathname.match(/^\/post\/(\d+)\/unlock$/);
  if (unlockMatch && req.method === 'POST') {
    const l = rateLimit.consume(req, 'unlock');
    if (!l.ok) { tooMany(res, l); return; }
    readBody(req).then(function (body) {
      const cid = Number(unlockMatch[1]);
      const post = state.posts.find(function (p) { return p.cid === cid; });
      if (!post || Number(body.get('cid') || 0) !== cid) { notFound(req, res); return; }
      const back = postAccess.safeBack(body.get('back'), '/post/' + cid + '/');
      const ajax = body.get('ajax') === '1' || String(req.headers['x-requested-with'] || '') === 'XMLHttpRequest';
      if (!safeEqual(body.get('csrf') || '', csrf())) {
        const msg = '页面已过期，请重试';
        if (ajax) { jsonSend(res, 400, { ok: false, error: msg }); return; }
        htmlSend(res, shell({ archiveTitle: '加密动态', body: unlockPage(post, msg, requestCtx(req), back), user: currentUser(req) }), 400);
        return;
      }
      if (!postAccess.verifyPassword(post, body.get('password') || '')) {
        const msg = '密码不正确，请重试';
        if (ajax) { jsonSend(res, 403, { ok: false, error: msg }); return; }
        htmlSend(res, shell({ archiveTitle: '加密动态', body: unlockPage(post, msg, requestCtx(req), back), user: currentUser(req) }), 403);
        return;
      }
      if (ajax) { jsonSend(res, { ok: true, back: back }, { 'Set-Cookie': postAccess.unlockCookie(cid) }); return; }
      redirect(res, back, [postAccess.unlockCookie(cid)]);
    });
    return;
  }

  /* 详情 */
  const postMatch = pathname.match(/^\/post\/(\d+)$/);
  if (postMatch) {
    const post = state.posts.find(function (p) { return p.cid === Number(postMatch[1]); });
    if (!post) { notFound(req, res); return; }
    const me = currentUser(req);
    /* 隐藏动态：未登录访客一律 404，不泄露存在 */
    if (postAccess.isHidden(post) && !postAccess.canBypassHidden(me)) { notFound(req, res); return; }
    /* 加密动态：未解锁且非作者/超管时显示解锁表单，不渲染正文 */
    const ctx = requestCtx(req);
    if (postAccess.isEncrypted(post) && !postAccess.canBypassLock(me, post)
      && !postAccess.isUnlocked(parseCookies(req), post.cid)) {
      const body = unlockPage(post, '', ctx);
      htmlSend(res, shell({ archiveTitle: '加密动态', body: body, user: currentUser(req) }));
      return;
    }
    recordVisit(req);
    const body = '<div class="fc-detail-bar"><a class="fc-detail-back" href="/">'
      + '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6" /></svg>返回</a>'
      + '<span class="fc-detail-title">详情</span></div>'
      + cardHtml(post, true, ctx)
      + '<div class="footer"><span class="footer-text">没有更多了</span></div>';
    htmlSend(res, shell({ archiveTitle: post.title, body: body, user: currentUser(req) }));
    return;
  }

  /* 独立页面 */
  const pageMatch = pathname.match(/^\/page\/([^/]+)$/);
  if (pageMatch) {
    const slug = pageMatch[1];
    const page = state.pages.find(function (p) { return p.slug === slug; });
    if (!page) { notFound(req, res); return; }
    recordVisit(req);
    const content = owoReplace(linkBlank(markdownToHtml(mediaParse(page.text))));
    const body = '<div class="fc-detail-bar"><a class="fc-detail-back" href="/">'
      + '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6" /></svg>返回</a>'
      + '<span class="fc-detail-title">' + esc(page.title) + '</span></div>'
      + '<article class="fc-card fc-page-card"><div class="fc-card-body"><div class="fc-card-head">'
      + '<div class="fc-card-name"><p>' + esc(page.title) + '</p></div>'
      + '<span class="fc-text fc-page-text">' + content + '</span>'
      + '</div></div></article>'
      + '<div class="footer"><span class="footer-text">没有更多了</span></div>';
    htmlSend(res, shell({ archiveTitle: page.title, body: body, user: currentUser(req) }));
    return;
  }

  /* 归档 / 首页 / 搜索：隐藏动态对未登录访客不可见 */
  let posts = postAccess.visiblePosts(state.posts, currentUser(req));
  let archiveTitle = '';
  let isIndex = true;
  const search = u.searchParams.get('s') || '';
  let filterQuery = '';

  if (search) {
    isIndex = false;
    archiveTitle = '搜索：' + search;
    const kw = search.toLowerCase();
    const me = currentUser(req);
    const cookies = parseCookies(req);
    posts = posts.filter(function (p) {
      /* 未解锁的加密动态仅按标题匹配，避免正文关键词侧信道泄露 */
      const body = postAccess.canReadBody(me, cookies, p) ? postSearchText(p) : '';
      return (p.title + ' ' + body).toLowerCase().indexOf(kw) !== -1;
    });
    filterQuery = 's=' + encodeURIComponent(search);
  } else if (pathname.indexOf('/date/') === 0) {
    isIndex = false;
    const parts = pathname.slice('/date/'.length).split('/');
    const ym = parts[0] + (parts[1] ? '-' + parts[1] : '');
    archiveTitle = ym;
    posts = posts.filter(function (p) { return fmtDate(p.created).indexOf(ym) === 0; });
  } else if (pathname.indexOf('/author/') === 0) {
    isIndex = false;
    const name = pathname.slice('/author/'.length);
    archiveTitle = name + ' 的动态';
    posts = posts.filter(function (p) { return (p.author || '') === name; });
  } else if (pathname !== '/' && pathname !== '') {
    notFound(req, res);
    return;
  }

  if (!pathname.match(/^\/date\//) && !pathname.match(/^\/author\//) && pathname !== '/' && pathname !== '') {
    notFound(req, res);
    return;
  }

  recordVisit(req);

  posts.sort(function (a, b) { return b.created - a.created; });
  const totalPages = Math.max(1, Math.ceil(posts.length / PAGE_SIZE));
  let page = Math.max(1, parseInt(u.searchParams.get('page'), 10) || 1);
  if (page > totalPages) page = totalPages;
  const slice = posts.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const ctx = requestCtx(req);
  const basePath = isIndex ? '/' : pathname;
  const body = listBody(slice, page, totalPages, archiveTitle, isIndex, filterQuery, ctx, basePath);
  htmlSend(res, shell({ archiveTitle: archiveTitle, body: body, user: currentUser(req) }));
}

function notFound(req, res) {
  const body = '<div class="fc-detail-bar"><a class="fc-detail-back" href="/">返回</a><span class="fc-detail-title">404</span></div>'
    + '<div class="fc-empty">页面不存在</div>';
  htmlSend(res, shell({ archiveTitle: '404', body: body, user: currentUser(req) }), 404);
}

/* ==================== 点赞 / 评论接口 ==================== */

function handleLike(req, res) {
  readBody(req).then(function (body) {
    const cid = Number(body.get('cid') || 0);
    const cancel = body.get('cancel') === '1';
    const key = String(cid);
    const target = state.posts.find(function (p) { return p.cid === cid; });
    if (!cid || !target) {
      jsonSend(res, { error: '动态不存在' });
      return;
    }
    const me = currentUser(req);
    if (postAccess.isHidden(target) && !postAccess.canBypassHidden(me)
      || postAccess.isEncrypted(target) && !postAccess.canBypassLock(me, target)
        && !postAccess.isUnlocked(parseCookies(req), cid)) {
      jsonSend(res, { error: '动态不存在' });
      return;
    }
    if (!state.likeVoters) state.likeVoters = {};
    if (!state.likeVoters[key]) state.likeVoters[key] = {};
    const voter = voterId(req, res);
    const voted = !!state.likeVoters[key][voter];
    let count = Number(state.likes[key] || 0);
    if (cancel) {
      /* 幂等：未赞或已取消时不再减计数 */
      if (!voted) { jsonSend(res, { count: count, liked: false }); return; }
      delete state.likeVoters[key][voter];
      count = Math.max(0, count - 1);
    } else {
      /* 同一身份重复点赞不累加 */
      if (voted) { jsonSend(res, { count: count, liked: true }); return; }
      state.likeVoters[key][voter] = 1;
      count = count + 1;
    }
    state.likes[key] = count;
    saveState();
    jsonSend(res, { count: count, liked: !cancel });
  });
}

function handleComment(req, res) {
  readBody(req).then(function (body) {
    const cid = Number(body.get('cid') || 0);
    const post = state.posts.find(function (p) { return p.cid === cid; });
    if (!post) { jsonSend(res, { error: '动态不存在' }); return; }
    const viewer = currentUser(req);
    if (postAccess.isHidden(post) && !postAccess.canBypassHidden(viewer)
      || postAccess.isEncrypted(post) && !postAccess.canBypassLock(viewer, post)
        && !postAccess.isUnlocked(parseCookies(req), cid)) {
      jsonSend(res, { error: '动态不存在' });
      return;
    }
    if (!post.commentsOpen) { jsonSend(res, { error: '评论已关闭' }); return; }
    if (!safeEqual(body.get('_') || '', csrf())) {
      jsonSend(res, { error: '页面已过期，请刷新后重试' });
      return;
    }
    const text = (body.get('text') || '').trim();
    const me = currentUser(req);
    const asOwner = !!me;
    let author = (body.get('author') || '').trim();
    let mail = (body.get('mail') || '').trim();
    let url = (body.get('url') || '').trim();
    const parent = Number(body.get('parent') || 0) || 0;
    if (!text) { jsonSend(res, { error: '请输入评论内容' }); return; }
    if (text.length > 2000) { jsonSend(res, { error: '评论内容过长' }); return; }
    if (me) {
      author = me.nickname || me.username;
      mail = me.mail || '';
      url = '';
    } else {
      if (!author) { jsonSend(res, { error: '请填写昵称' }); return; }
      if (!mail) { jsonSend(res, { error: '请填写邮箱' }); return; }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) { jsonSend(res, { error: '邮箱格式不正确' }); return; }
      if (url && !/^https?:\/\//i.test(url)) { jsonSend(res, { error: '网站地址需以 http(s):// 开头' }); return; }
    }

    /* 登录用户（博主/注册账号）发言直接显示；游客评论按站点设置进入审核 */
    const needReview = !asOwner && opt('commentReview', '1') === '1';
    const coid = state.comments.reduce(function (m, c) { return Math.max(m, c.coid); }, 0) + 1;
    const comment = {
      coid: coid,
      cid: cid,
      uid: me ? me.uid : 0,
      author: author.slice(0, 40),
      mail: mail.slice(0, 120),
      url: url.slice(0, 200),
      text: text,
      created: Math.floor(Date.now() / 1000),
      parent: parent,
      status: needReview ? 'pending' : 'approved'
    };
    state.comments.push(comment);
    saveState();
    /* 待审核评论不触发邮件，避免垃圾评论绕过审核直接通知 */
    if (!needReview) notifyCommentMail(post, comment, parent, publicOrigin(req));

    const listAll = body.get('listall') === '1';
    const total = approvedComments(cid).length;
    const limit = listAll ? null : Math.max(1, Number(opt('inlineComments', 5)) || 5);
    const list = commentsHtml(cid, '/post/' + cid + '/', total, limit);

    const cookies = asOwner ? [] : [
      '__typecho_remember_author=' + encodeURIComponent(author) + '; Path=/; Max-Age=2592000; SameSite=Lax',
      '__typecho_remember_mail=' + encodeURIComponent(mail) + '; Path=/; Max-Age=2592000; SameSite=Lax',
      '__typecho_remember_url=' + encodeURIComponent(url) + '; Path=/; Max-Age=2592000; SameSite=Lax'
    ];
    const avatarOut = me ? (userAvatarUrl(me) || (me.mail ? mailAvatar(me.mail) : ownerAvatar())) : mailAvatar(mail);
    jsonSend(res, {
      list: list,
      avatar: avatarOut,
      total: total,
      waiting: needReview ? 1 : 0
    }, cookies.length ? { 'Set-Cookie': cookies } : undefined);
  });
}

module.exports = {
  handleRequest,
  notFound,
  handleLike,
  handleComment
};
