'use strict';

const os = require('node:os');
const { canManagePost, commentBack, csrfInput, isSuper } = require('../../auth');
const { biliCookie } = require('../../bili');
const { BUILD, PORT } = require('../../config');
const { CDN_DEFAULTS, normalizeFlavor, normalizeSource } = require('../../libCdn');
const { opt, siteLogo } = require('../../site');
const { state } = require('../../state');
const { getStorage, getStorageNote, getStorageReady, storageFromEnv } = require('../../storage/index');
const { esc, fmtDate } = require('../../utils');
const { adminShell } = require('./shell');

/* 编辑器音乐按钮：下拉选择两种插入格式，均对应 src/media.js 已支持的 [Music] 短代码。
   选中文本时按格式自动填入地址或平台标识；url 由渲染层判断是 Meting 链接还是普通音频地址。 */
const MUSIC_INSERT_JS = `
function insertMusic(k) {
  var s = ta.selectionStart, e = ta.selectionEnd, v = ta.value;
  var sel = v.slice(s, e).trim();
  var usable = /^https?:\\/\\//i.test(sel) || /^(netease|tencent|kuwo|baidu|xiami)[\\/:]/i.test(sel);
  if (k === 'meting') {
    var mid = usable ? sel.replace(/"/g, '%22') : '';
    insert('[Music]' + mid + '[/Music]', 7 + mid.length);
    return;
  }
  if (usable) { insert('[Music url="' + sel.replace(/"/g, '%22') + '" title="" author="" pic=""]'); return; }
  var tpl = '[Music url="" title="" author="" pic=""]';
  insert(tpl, tpl.indexOf('url="') + 5);
}
`;

function adminTop(user) {
  const superAdmin = isSuper(user);
  const name = user ? (user.nickname || user.username) : '';
  return '<div class="top"><h1><img class="top-logo" src="' + esc(siteLogo()) + '" alt="Logo">' + esc(opt('title', 'FriendCircle')) + ' · 后台</h1>'
    + '<nav>'
    + '<a href="/admin/new">写动态</a>'
    + '<a href="/admin/posts">' + (superAdmin ? '动态列表' : '我的动态') + '</a>'
    + '<a href="/admin/comments">评论管理</a>'
    + (superAdmin ? '<a href="/admin/users">用户管理</a>' : '')
    + (superAdmin ? '<a href="/admin/settings">站点设置</a>' : '')
    + '<a href="/admin/account">账号设置</a>'
    + '<a href="/tools" target="_blank" rel="noopener">解析工具</a>'
    + '<a href="/" target="_blank" rel="noopener">查看站点</a>'
    + '<span class="who">' + esc(name) + (superAdmin ? '<em>管理员</em>' : '') + '</span>'
    + '<button class="theme-toggle" id="fcThemeBtn" type="button" title="切换明暗主题" aria-label="切换明暗主题">'
    + '<svg class="moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>'
    + '<svg class="sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>'
    + '</button>'
    + '<a href="/admin/logout">退出</a>'
    + '</nav></div>';
}

function adminCommentsPage(notice, user, params) {
  const superAdmin = isSuper(user);
  /* 一次性建立动态索引，避免每条评论都遍历动态列表 */
  const postMap = new Map();
  state.posts.forEach(function (p) { postMap.set(p.cid, p); });
  const all = state.comments.filter(function (c) {
    if (superAdmin) return true;
    return canManagePost(user, postMap.get(c.cid));
  });
  const statusParam = params ? String(params.get('status') || '') : '';
  const statusFilter = statusParam === 'approved' || statusParam === 'pending' ? statusParam : 'all';
  const list = statusFilter === 'all'
    ? all.slice()
    : all.filter(function (c) { return c.status === statusFilter; });
  list.sort(function (a, b) { return b.created - a.created; });

  const pageSize = 20;
  const totalPages = Math.max(1, Math.ceil(list.length / pageSize));
  let page = Math.max(1, parseInt(params && params.get('page'), 10) || 1);
  if (page > totalPages) page = totalPages;
  const slice = list.slice((page - 1) * pageSize, page * pageSize);

  const counts = { all: all.length, approved: 0, pending: 0 };
  all.forEach(function (c) { if (c.status === 'approved') counts.approved++; else counts.pending++; });

  const pageUrl = function (n) {
    const q = [];
    if (statusFilter !== 'all') q.push('status=' + statusFilter);
    if (n > 1) q.push('page=' + n);
    return '/admin/comments' + (q.length ? '?' + q.join('&') : '');
  };
  const back = pageUrl(page);

  let rows = '';
  slice.forEach(function (c) {
    const post = postMap.get(c.cid);
    const ownerUser = post ? state.users.find(function (u) { return Number(u.uid) === Number(post.uid); }) : null;
    const postCell = post
      ? '<a href="/post/' + c.cid + '/" target="_blank">' + esc(post.title) + '</a>'
        + (superAdmin ? '<div class="muted">作者：' + esc(ownerUser ? (ownerUser.nickname || ownerUser.username) : '—') + '</div>' : '')
      : '<span class="muted">动态已删除</span>';
    const text = c.text.length > 140 ? c.text.slice(0, 140) + '…' : c.text;
    const approved = c.status === 'approved';
    rows += '<tr><td><strong>' + esc(c.author) + '</strong><div class="muted">' + esc(c.mail || '') + '</div></td>'
      + '<td>' + esc(text) + (c.parent ? '<div class="muted">回复 #' + c.parent + '</div>' : '') + '</td>'
      + '<td class="muted">' + postCell + '</td>'
      + '<td class="muted">' + fmtDate(c.created) + '</td>'
      + '<td class="muted">' + (approved ? '已显示' : '已隐藏') + '</td>'
      + '<td style="text-align:right;white-space:nowrap">'
      + '<a class="btn gray" href="/admin/comment-edit/' + c.coid + '?back=' + encodeURIComponent(back) + '">编辑</a> '
      + '<form method="post" action="/admin/comment-status" style="display:inline">'
      + csrfInput() + '<input type="hidden" name="coid" value="' + c.coid + '">'
      + '<input type="hidden" name="back" value="' + esc(back) + '">'
      + '<input type="hidden" name="status" value="' + (approved ? 'pending' : 'approved') + '">'
      + '<button class="btn gray" type="submit">' + (approved ? '隐藏' : '显示') + '</button></form> '
      + '<form method="post" action="/admin/comment-delete" style="display:inline" onsubmit="return confirm(\'确定删除这条评论？\')">'
      + csrfInput() + '<input type="hidden" name="coid" value="' + c.coid + '">'
      + '<input type="hidden" name="back" value="' + esc(back) + '">'
      + '<button class="btn danger" type="submit">删除</button></form></td></tr>';
  });
  if (!rows) rows = '<tr><td colspan="6" class="muted">' + (statusFilter === 'all' ? '还没有评论' : '该筛选下还没有评论') + '</td></tr>';

  let pager = '';
  if (totalPages > 1) {
    pager = '<div style="display:flex;gap:10px;align-items:center;justify-content:flex-end;margin-top:14px">'
      + (page > 1
        ? '<a class="btn gray" href="' + pageUrl(page - 1) + '">上一页</a>'
        : '<span class="muted">上一页</span>')
      + '<span class="muted">第 ' + page + ' / ' + totalPages + ' 页</span>'
      + (page < totalPages
        ? '<a class="btn gray" href="' + pageUrl(page + 1) + '">下一页</a>'
        : '<span class="muted">下一页</span>')
      + '</div>';
  }

  let html = adminTop(user);
  if (notice) html += '<div class="msg ok">' + esc(notice) + '</div>';
  html += '<div class="card"><div class="card-head"><h2>评论管理（共 ' + counts.all + ' 条）</h2></div>'
    + (superAdmin ? '' : '<p class="muted">这里只显示你的动态下收到的评论。</p>')
    + '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px">'
    + '<a class="btn' + (statusFilter === 'all' ? '' : ' gray') + '" href="/admin/comments">全部 ' + counts.all + '</a>'
    + '<a class="btn' + (statusFilter === 'approved' ? '' : ' gray') + '" href="/admin/comments?status=approved">已显示 ' + counts.approved + '</a>'
    + '<a class="btn' + (statusFilter === 'pending' ? '' : ' gray') + '" href="/admin/comments?status=pending">已隐藏 ' + counts.pending + '</a>'
    + '</div>'
    + '<div class="table-wrap"><table><thead><tr><th>评论者</th><th>内容</th><th>所属动态</th><th>时间</th><th>状态</th><th></th></tr></thead>'
    + '<tbody>' + rows + '</tbody></table></div>' + pager + '</div>';
  return adminShell('评论管理', html);
}

function adminCommentEditPage(comment, post, error, user, back) {
  const backUrl = commentBack(back);
  let html = adminTop(user);
  if (error) html += '<div class="msg err">' + esc(error) + '</div>';
  html += '<div class="card"><h2>编辑评论</h2>'
    + '<div class="kv"><span>评论者</span><strong>' + esc(comment.author || '匿名') + '</strong></div>'
    + '<div class="kv"><span>邮箱</span><strong>' + esc(comment.mail || '—') + '</strong></div>'
    + '<div class="kv"><span>所属动态</span><strong>'
    + (post ? '<a href="/post/' + post.cid + '/" target="_blank">' + esc(post.title) + '</a>' : '动态已删除')
    + '</strong></div>'
    + '<div class="kv"><span>时间</span><strong>' + fmtDate(comment.created) + '</strong></div>'
    + '<form method="post" action="/admin/comment-update" style="margin-top:16px">'
    + csrfInput()
    + '<input type="hidden" name="coid" value="' + comment.coid + '">'
    + '<input type="hidden" name="back" value="' + esc(backUrl) + '">'
    + '<label>评论内容（支持 Markdown 与表情短代码）<textarea name="text" style="min-height:160px" required>' + esc(comment.text) + '</textarea></label>'
    + '<button class="btn" type="submit">保存修改</button> <a class="btn gray" href="' + esc(backUrl) + '">返回</a>'
    + '</form></div>';
  return adminShell('编辑评论', html);
}

/* ---------- 用户管理（仅管理员） ---------- */
function adminUsersPage(error, ok, me) {
  const list = state.users.slice().sort(function (a, b) { return a.uid - b.uid; });
  let rows = '';
  list.forEach(function (u) {
    const count = state.posts.filter(function (p) { return Number(p.uid) === Number(u.uid); }).length;
    const self = Number(u.uid) === Number(me.uid);
    rows += '<tr><td><strong>' + esc(u.nickname || u.username) + '</strong><div class="muted">' + esc(u.username) + '</div></td>'
      + '<td class="muted">' + esc(u.mail || '—') + '</td>'
      + '<td><span class="badge' + (u.role === 'admin' ? ' badge-admin' : '') + '">' + (u.role === 'admin' ? '管理员' : '普通账号') + '</span></td>'
      + '<td class="muted">' + count + '</td>'
      + '<td class="muted">' + fmtDate(u.created) + '</td>'
      + '<td style="text-align:right;white-space:nowrap">'
      + '<a class="btn gray" href="/admin/user-edit/' + u.uid + '">编辑</a> '
      + (self
        ? '<span class="muted">当前账号</span>'
        : '<form method="post" action="/admin/user-delete" style="display:inline" onsubmit="return confirm(\'确定删除该账号及其全部动态与评论？此操作不可恢复\')">'
          + csrfInput() + '<input type="hidden" name="uid" value="' + u.uid + '">'
          + '<button class="btn danger" type="submit">删除</button></form>')
      + '</td></tr>';
  });
  if (!rows) rows = '<tr><td colspan="6" class="muted">还没有账号</td></tr>';

  let html = adminTop(me);
  if (error) html += '<div class="msg err">' + esc(error) + '</div>';
  if (ok) html += '<div class="msg ok">' + esc(ok) + '</div>';
  html += '<div class="card"><h2>用户管理（' + list.length + '）</h2>'
    + '<p class="muted">管理员可管理全部内容；普通账号只能管理自己的动态和其下评论。删除账号会一并删除其动态与相关评论。</p>'
    + '<div class="table-wrap"><table><thead><tr><th>账号</th><th>邮箱</th><th>角色</th><th>动态</th><th>注册时间</th><th></th></tr></thead>'
    + '<tbody>' + rows + '</tbody></table></div></div>';
  return adminShell('用户管理', html);
}

function adminUserEditPage(target, error, me) {
  const self = Number(target.uid) === Number(me.uid);
  const count = state.posts.filter(function (p) { return Number(p.uid) === Number(target.uid); }).length;
  let html = adminTop(me);
  if (error) html += '<div class="msg err">' + esc(error) + '</div>';
  html += '<div class="card"><h2>编辑账号</h2>'
    + '<div class="kv"><span>账号</span><strong>' + esc(target.username) + '</strong></div>'
    + '<div class="kv"><span>动态数</span><strong>' + count + ' 条</strong></div>'
    + '<div class="kv"><span>注册时间</span><strong>' + fmtDate(target.created) + '</strong></div>'
    + '<form method="post" action="/admin/user-update" style="margin-top:16px">'
    + csrfInput()
    + '<input type="hidden" name="uid" value="' + target.uid + '">'
    + '<div class="row"><label>昵称<input type="text" name="nickname" value="' + esc(target.nickname || '') + '" required></label>'
    + '<label>邮箱<input type="email" name="mail" value="' + esc(target.mail || '') + '" placeholder="用于 Gravatar 头像"></label></div>'
    + '<label>角色'
    + (self
      ? '<input type="text" value="管理员（当前账号不可修改）" disabled>'
      : '<select name="role"><option value="user"' + (target.role === 'admin' ? '' : ' selected') + '>普通账号</option>'
        + '<option value="admin"' + (target.role === 'admin' ? ' selected' : '') + '>管理员</option></select>')
    + '</label>'
    + '<label>重置密码（留空则不修改）<input type="password" name="password" placeholder="至少 8 位" autocomplete="new-password"></label>'
    + '<button class="btn" type="submit">保存</button> <a class="btn gray" href="/admin/users">返回</a>'
    + '</form></div>';
  return adminShell('编辑账号', html);
}

function adminPostsPage(user) {
  const superAdmin = isSuper(user);
  const posts = state.posts.filter(function (p) {
    return superAdmin || Number(p.uid) === Number(user.uid);
  }).sort(function (a, b) { return b.created - a.created; });
  /* 一次遍历统计已显示评论数，避免每条动态都对全部评论过滤一遍 */
  const commentCounts = {};
  state.comments.forEach(function (c) {
    if (c.status === 'approved') commentCounts[c.cid] = (commentCounts[c.cid] || 0) + 1;
  });
  let rows = '';
  posts.forEach(function (p) {
    const flags = (p.hidden ? '<span class="post-flag flag-hidden">隐藏</span>' : '')
      + (p.encSalt && p.encHash ? '<span class="post-flag flag-lock">加密</span>' : '');
    rows += '<tr><td><a href="/post/' + p.cid + '/" target="_blank">' + esc(p.title) + '</a>' + flags
      + '<div class="muted">' + fmtDate(p.created) + '</div></td>'
      + (superAdmin ? '<td class="muted">' + esc(p.author || '') + '</td>' : '')
      + '<td class="muted">' + (commentCounts[p.cid] || 0) + ' 条评论 · ' + Number(state.likes[String(p.cid)] || 0) + ' 赞</td>'
      + '<td style="text-align:right;white-space:nowrap">'
      + '<a class="btn gray" href="/admin/edit/' + p.cid + '">编辑</a> '
      + '<form method="post" action="/admin/delete" style="display:inline" onsubmit="return confirm(\'确定删除这条动态？\')">'
      + csrfInput() + '<input type="hidden" name="cid" value="' + p.cid + '">'
      + '<button class="btn danger" type="submit">删除</button></form></td></tr>';
  });
  if (!rows) rows = '<tr><td colspan="' + (superAdmin ? 4 : 3) + '" class="muted">还没有动态</td></tr>';

  let html = adminTop(user);
  html += '<div class="card"><div class="card-head"><h2>' + (superAdmin ? '动态列表' : '我的动态') + '</h2>'
    + '<a class="btn" href="/admin/new">写动态</a></div>'
    + '<div class="table-wrap"><table><thead><tr><th>标题</th>' + (superAdmin ? '<th>作者</th>' : '') + '<th>数据</th><th></th></tr></thead>'
    + '<tbody>' + rows + '</tbody></table></div></div>';
  return adminShell('动态列表', html);
}

/* 当前运行环境与持久化方案：仅展示非敏感信息（不输出密码与 Token） */
function runtimeInfoCard() {
  const cfg = getStorage() || { type: 'sqlite' };
  const names = { sqlite: '本地 SQLite', mysql: 'MySQL / MariaDB', postgres: 'PostgreSQL', supabase: 'Supabase' };
  const env = storageFromEnv();
  const norm = function (c) {
    return [c.type, c.host || c.url || '', c.port || '', c.database || ''].join('|');
  };
  let origin = '默认';
  if (cfg.type !== 'sqlite') origin = (env && norm(env) === norm(cfg)) ? '环境变量' : '站点设置';
  const pad = function (n) { return String(n).padStart(2, '0'); };
  const fmtMem = function (bytes) {
    return bytes >= 1073741824
      ? (bytes / 1073741824).toFixed(1) + ' GB'
      : Math.max(1, Math.round(bytes / 1048576)) + ' MB';
  };
  const fmtUptime = function (sec) {
    const d = Math.floor(sec / 86400), h = Math.floor(sec % 86400 / 3600), m = Math.floor(sec % 3600 / 60);
    return (d ? d + ' 天 ' : '') + h + ' 小时 ' + m + ' 分钟';
  };
  const sysNames = { win32: 'Windows', linux: 'Linux', darwin: 'macOS', freebsd: 'FreeBSD' };
  const cpus = os.cpus();
  const now = new Date();
  const tz = -now.getTimezoneOffset() / 60;
  const tzStr = 'UTC' + (tz >= 0 ? '+' : '-') + pad(Math.abs(tz));
  const timeStr = now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate())
    + ' ' + pad(now.getHours()) + ':' + pad(now.getMinutes()) + ':' + pad(now.getSeconds()) + ' ' + tzStr;

  const rows = [];
  rows.push(['应用版本', BUILD]);
  /* 打包器把所有模块内联进同一 IIFE，__modules 只在 dist/server.js 中存在，与部署目录名无关 */
  rows.push(['运行模式', typeof __modules !== 'undefined' ? '打包单文件' : '源码模式']);
  rows.push(['Node.js', process.version]);
  rows.push(['操作系统', (sysNames[process.platform] || process.platform) + ' ' + process.arch]);
  rows.push(['CPU', (cpus && cpus.length ? cpus.length + ' 核' : '未知')
    + (cpus && cpus[0] && cpus[0].model ? '（' + cpus[0].model.trim() + '）' : '')]);
  rows.push(['系统内存', '总计 ' + fmtMem(os.totalmem()) + ' / 可用 ' + fmtMem(os.freemem())]);
  rows.push(['服务端口', String(PORT)]);
  rows.push(['进程 PID', String(process.pid)]);
  rows.push(['运行时长', fmtUptime(process.uptime())]);
  rows.push(['服务器时间', timeStr]);

  const storageRows = [];
  storageRows.push(['存储类型', names[cfg.type] || cfg.type]);
  storageRows.push(['配置来源', origin]);
  if (cfg.type === 'sqlite') {
    storageRows.push(['位置', 'data/data.db（服务器本地文件）']);
  } else if (cfg.type === 'supabase') {
    let host = String(cfg.url || '');
    try { host = new URL(cfg.url).host; } catch (e) { /* ignore */ }
    if (host) storageRows.push(['主机', host]);
    storageRows.push(['数据表', 'fc_meta / fc_settings / fc_users / fc_posts / fc_comments / fc_pages / fc_likes / fc_visits']);
  } else {
    storageRows.push(['主机', (cfg.host || '') + ':' + (cfg.port || (cfg.type === 'mysql' ? 3306 : 5432))]);
    storageRows.push(['数据库', cfg.database || '']);
    storageRows.push(['数据表', 'fc_meta / fc_settings / fc_users / fc_posts / fc_comments / fc_pages / fc_likes / fc_visits']);
  }
  storageRows.push(['状态', getStorageNote() || (getStorageReady() ? '正常' : '初始化中')]);

  let html = '<div class="card"><h2>运行环境信息</h2><p class="muted" style="margin:0 0 10px">当前服务运行环境与持久化方案，密码与 Token 不在此显示。</p>';
  rows.forEach(function (r) {
    html += '<p style="margin:6px 0"><span class="muted">' + esc(r[0]) + '：</span>' + esc(r[1]) + '</p>';
  });
  html += '<h3 style="margin:18px 0 8px">数据存储</h3>';
  storageRows.forEach(function (r) {
    html += '<p style="margin:6px 0"><span class="muted">' + esc(r[0]) + '：</span>' + esc(r[1]) + '</p>';
  });
  return html + '</div>';
}

function adminSettingsPage(error, ok, user) {
  const onOff = function (name, def) {
    const v = opt(name, def);
    return '<option value="1"' + (v === '1' ? ' selected' : '') + '>开启</option><option value="0"' + (v === '0' ? ' selected' : '') + '>关闭</option>';
  };
  const hasMailPass = !!String(opt('smtpPass', '') || '');
  let html = adminTop(user);
  if (error) html += '<div class="msg err">' + esc(error) + '</div>';
  if (ok) html += '<div class="msg ok">' + esc(ok === true ? '设置已保存。' : ok) + '</div>';
  html += '<div class="card"><h2>站点设置</h2><form method="post" action="/admin/settings">'
    + csrfInput()
    + '<label>背景音乐（每行：地址|歌名）<textarea name="bgm">' + esc(opt('bgm', '')) + '</textarea></label>'
    + '<label>友情链接（每行：名称|地址|头像）<textarea name="friends">' + esc(opt('friends', '')) + '</textarea></label>'
    + '<label>RSS 订阅入口<select name="rssEnabled">' + onOff('rssEnabled', '0') + '</select></label>'
    + '<div class="row"><label>封面地址（图片或视频）<input type="text" name="cover" value="' + esc(opt('cover', '')) + '"></label>'
    + '<label>封面类型<select name="coverType">'
    + ['auto', 'image', 'video'].map(function (v) {
      return '<option value="' + v + '"' + (opt('coverType', 'auto') === v ? ' selected' : '') + '>' + ({ auto: '自动识别', image: '图片', video: '视频' })[v] + '</option>';
    }).join('') + '</select></label></div>'
    + '<div class="row"><label>顶部显示方式<select name="profileMode">'
    + '<option value="admin"' + (opt('profileMode', 'admin') !== 'site' ? ' selected' : '') + '>管理员头像/昵称</option>'
    + '<option value="site"' + (opt('profileMode', 'admin') === 'site' ? ' selected' : '') + '>站点 LOGO/标题</option>'
    + '</select></label>'
    + '<label>站点 LOGO 地址<input type="text" name="logo" value="' + esc(opt('logo', '')) + '" placeholder="留空则使用默认图标，支持 PNG / SVG / WebP 等图片地址"></label></div>'
    + '<div class="row"><label>站点标题<input type="text" name="title" value="' + esc(opt('title', '')) + '"></label>'
    + '<label>个性签名<input type="text" name="signature" value="' + esc(opt('signature', '')) + '"></label></div>'
    + '<div class="row"><label>首页评论显示条数<input type="text" name="inlineComments" value="' + esc(opt('inlineComments', 5)) + '"></label>'
    + '<label>评论审核<select name="commentReview"><option value="1"' + (opt('commentReview', '1') === '1' ? ' selected' : '') + '>开启（游客评论需审核）</option><option value="0"' + (opt('commentReview', '1') === '0' ? ' selected' : '') + '>关闭（直接显示）</option></select></label>'
    + '<label>开放注册<select name="registerEnabled"><option value="1"' + (opt('registerEnabled', '0') === '1' ? ' selected' : '') + '>开启</option><option value="0"' + (opt('registerEnabled', '0') === '0' ? ' selected' : '') + '>关闭</option></select></label></div>'
    + '<div class="row"><label>暗色模式<select name="darkMode">'
    + ['auto', 'light', 'dark'].map(function (v) {
      return '<option value="' + v + '"' + (opt('darkMode', 'auto') === v ? ' selected' : '') + '>' + ({ auto: '跟随系统', light: '仅亮色', dark: '仅暗色' })[v] + '</option>';
    }).join('') + '</select></label>'
    + '<label>Gravatar 镜像<select name="avatarSource">'
    + [
      ['gravatar', 'Gravatar 官方'],
      ['cravatar', 'Cravatar'],
      ['weavatar', 'WeAvatar'],
      ['gravatarCn', 'Gravatar.CN（国内）'],
      ['sep', 'cdn.sep.cc 镜像'],
      ['qbox', '七牛云镜像'],
      ['helingqi', '和令奇镜像'],
      ['zeruns', 'zeruns.tech 镜像'],
      ['loli', 'gravatar.loli.net 镜像'],
      ['lty', 'api.lty.fun 镜像']
    ].map(function (pair) {
      return '<option value="' + pair[0] + '"' + (opt('avatarSource', 'gravatar') === pair[0] ? ' selected' : '') + '>' + pair[1] + '</option>';
    }).join('') + '</select></label></div>'
    + '<div class="row"><label>访问统计<select name="counterEnabled"><option value="1"' + (opt('counterEnabled', '0') === '1' ? ' selected' : '') + '>开启</option><option value="0"' + (opt('counterEnabled', '0') === '0' ? ' selected' : '') + '>关闭</option></select></label>'
    + '<label>统计位置<select name="counterPosition">'
    + ['bottom-right', 'bottom-left', 'top-right', 'top-left'].map(function (v) {
      return '<option value="' + v + '"' + (opt('counterPosition', 'bottom-right') === v ? ' selected' : '') + '>' + v + '</option>';
    }).join('') + '</select></label>'
    + '<label>自动刷新（秒，0 关闭）<input type="text" name="counterRefresh" value="' + esc(opt('counterRefresh', 0)) + '"></label></div>'
    + '<label>登录页背景图片（URL，留空则不加载）<input type="text" name="loginBg" value="' + esc(opt('loginBg', '')) + '" placeholder="/assets/img/background-image.webp 或 https://..."></label>'
    + '<button class="btn" type="submit">保存站点设置</button></form></div>';

  const libSource = normalizeSource(opt('libSource', 'jsdelivr'));
  const libFlavor = normalizeFlavor(opt('libCdnFlavor', 'jsdelivr'));
  html += '<div class="card"><h2>前端库来源</h2><form method="post" action="/admin/settings">'
    + csrfInput()
    + '<p class="muted" style="margin:0 0 12px">控制 APlayer、ArtPlayer、Prism、md5、hls.js、dash.js 等前端库从何处加载。默认 jsDelivr，也可切换 cdnjs、本地或自定义 CDN；本地读取 /assets/lib/ 下的文件。</p>'
    + '<label>加载方式<select id="fcLibSource" name="libSource">'
    + [
      ['jsdelivr', 'jsDelivr（默认）'],
      ['cdnjs', 'cdnjs'],
      ['local', '本地（/assets/lib/）'],
      ['custom', '自定义 CDN']
    ].map(function (pair) {
      return '<option value="' + pair[0] + '"' + (libSource === pair[0] ? ' selected' : '') + '>' + pair[1] + '</option>';
    }).join('') + '</select></label>'
    + '<div id="fcLibCustom"' + (libSource === 'custom' ? '' : ' hidden') + '>'
    + '<div class="row"><label>路径格式<select id="fcLibFlavor" name="libCdnFlavor">'
    + [
      ['jsdelivr', 'jsDelivr（npm 包路径）'],
      ['cdnjs', 'cdnjs（/ajax/libs 路径）']
    ].map(function (pair) {
      return '<option value="' + pair[0] + '"' + (libFlavor === pair[0] ? ' selected' : '') + '>' + pair[1] + '</option>';
    }).join('') + '</select></label>'
    + '<label>自定义根地址<input type="text" name="libCdnBase" value="' + esc(opt('libCdnBase', '')) + '" placeholder="' + esc(CDN_DEFAULTS[libFlavor]) + '"></label></div>'
    + '<p class="muted" style="margin:-4px 0 12px">根地址不含末尾 /，留空则使用所选格式的默认地址。</p>'
    + '</div>'
    + '<button class="btn" type="submit">保存前端库设置</button></form>'
    + '<script>(function(){var s=document.getElementById("fcLibSource"),b=document.getElementById("fcLibCustom");if(!s||!b)return;s.addEventListener("change",function(){b.hidden=s.value!=="custom";});})();</script></div>';

  html += '<div class="card"><h2>视频与采集</h2><form method="post" action="/admin/settings">'
    + csrfInput()
    + '<label>B 站解析 Cookie（仅用于博客正文的 1080P 音视频 MPD，`SESSDATA` 必须是 已 URL 编码 的原始值 含`%2C` 那种）<textarea name="biliCookie" placeholder="SESSDATA=...; bili_jct=...; DedeUserID=...; buvid3=...">' + esc(opt('biliCookie', '')) + '</textarea></label>'
    + '<h3 style="margin:24px 0 8px">视频采集</h3>'
    + '<p class="muted" style="margin:0 0 12px">开启后，动态编辑器显示“视频采集”面板；采集结果以 [play] 短代码插入正文，解析地址会原样拼接到每个播放地址前。</p>'
    + '<label>视频采集<select name="collectEnabled">' + onOff('collectEnabled', '0') + '</select></label>'
    + '<label>采集 API 地址<input type="text" name="collectApi" value="' + esc(opt('collectApi', '')) + '" placeholder="https://.../?ac=detail&wd="></label>'
    + '<label>解析地址（可选）<input type="text" name="collectParse" value="' + esc(opt('collectParse', '')) + '" placeholder="https://example.com/player/?url="></label>'
    + '<button class="btn" type="submit">保存视频设置</button></form></div>';

  html += '<div class="card"><h2>邮件提醒</h2>'
    + '<form method="post" action="/admin/settings">'
    + csrfInput()
    + '<p class="muted" style="margin:0 0 12px">开启后：动态收到评论时通知动态作者，评论被回复时通知被回复者；注册与找回密码使用邮箱验证码。示例：QQ 邮箱 smtp.qq.com:465（SSL），163 邮箱 smtp.163.com:465（SSL），Gmail smtp.gmail.com:587（STARTTLS）。</p>'
    + '<div class="row"><label>邮件功能<select name="mailEnabled">' + onOff('mailEnabled', '0') + '</select></label>'
    + '<label>评论提醒<select name="notifyComment">' + onOff('notifyComment', '1') + '</select></label>'
    + '<label>回复提醒<select name="notifyReply">' + onOff('notifyReply', '1') + '</select></label>'
    + '<label>人机验证<select name="captchaEnabled">' + onOff('captchaEnabled', '0') + '</select></label></div>'
    + '<p class="muted" style="margin:-4px 0 12px">人机验证默认关闭；开启后获取邮箱验证码（注册、找回密码）需先输入图形验证码，可降低 SMTP 账号被风控的风险。</p>'
    + '<div class="row"><label>SMTP 服务器<input type="text" name="smtpHost" value="' + esc(opt('smtpHost', '')) + '" placeholder="smtp.qq.com"></label>'
    + '<label>端口<input type="text" name="smtpPort" value="' + esc(opt('smtpPort', 465)) + '" placeholder="465 / 587 / 25"></label>'
    + '<label>加密方式<select name="smtpSecure">'
    + [['ssl', 'SSL（通常 465）'], ['starttls', 'STARTTLS（通常 587）'], ['none', '不加密（通常 25）']].map(function (pair) {
      return '<option value="' + pair[0] + '"' + (opt('smtpSecure', 'ssl') === pair[0] ? ' selected' : '') + '>' + pair[1] + '</option>';
    }).join('') + '</select></label></div>'
    + '<div class="row"><label>SMTP 账号<input type="text" name="smtpUser" value="' + esc(opt('smtpUser', '')) + '" placeholder="通常是完整邮箱地址"></label>'
    + '<label>SMTP 密码/授权码<input type="password" name="smtpPass" placeholder="' + (hasMailPass ? '留空则不修改（已设置）' : '邮箱 SMTP 授权码或密码') + '" autocomplete="new-password"></label></div>'
    + '<div class="row"><label>发件人邮箱<input type="email" name="smtpFrom" value="' + esc(opt('smtpFrom', '')) + '" placeholder="留空则使用 SMTP 账号"></label>'
    + '<label>发件人名称<input type="text" name="smtpFromName" value="' + esc(opt('smtpFromName', '')) + '" placeholder="留空则使用站点标题"></label></div>'
    + '<button class="btn" type="submit">保存邮件设置</button></form>'
    + '<h3 style="margin:24px 0 8px">发送测试邮件</h3>'
    + '<p class="muted" style="margin:0 0 12px">保存上方 SMTP 设置后，可发送一封测试邮件验证配置是否可用。</p>'
    + '<form method="post" action="/admin/mail-test">'
    + csrfInput()
    + '<div class="row"><label>收件邮箱<input type="email" name="to" placeholder="接收测试邮件的邮箱" required></label></div>'
    + '<button class="btn gray" type="submit">发送测试邮件</button></form></div>';
  html += runtimeInfoCard();
  return adminShell('站点设置', html);
}

function adminAccountPage(error, ok, user) {
  let html = adminTop(user);
  if (error) html += '<div class="msg err">' + esc(error) + '</div>';
  if (ok) html += '<div class="msg ok">' + esc(ok) + '</div>';
  const mine = state.posts.filter(function (p) { return Number(p.uid) === Number(user.uid); }).length;
  html += '<div class="card"><div class="card-head"><h2>账号资料</h2>'
    + '<span class="badge' + (isSuper(user) ? ' badge-admin' : '') + '">' + (isSuper(user) ? '管理员' : '普通账号') + '</span></div>'
    + '<div class="kv"><span>账号</span><strong>' + esc(user.username) + '</strong></div>'
    + '<div class="kv"><span>我的动态</span><strong>' + mine + ' 条</strong></div>'
    + '<form method="post" action="/admin/profile">'
    + csrfInput()
    + '<div class="row"><label>昵称<input type="text" name="nickname" value="' + esc(user.nickname || '') + '" required></label>'
    + '<label>邮箱<input type="email" name="mail" value="' + esc(user.mail || '') + '" placeholder="未设置自定义头像时用于 Gravatar 头像"></label></div>'
    + '<label>自定义头像地址<input type="text" name="avatar" value="' + esc(user.avatar || '') + '" placeholder="站内路径（如 /assets/img/...）或 http(s) 图片地址；留空则按邮箱使用 Gravatar"></label>'
    + '<button class="btn" type="submit">保存资料</button></form></div>';
  html += '<div class="card"><h2>修改密码</h2>'
    + '<form method="post" action="/admin/password">'
    + csrfInput()
    + '<label>当前密码<input type="password" name="current" autocomplete="current-password" required></label>'
    + '<label>新密码（至少 8 位，建议大小写字母 + 数字）<input type="password" name="next" autocomplete="new-password" required></label>'
    + '<label>确认新密码<input type="password" name="confirm" autocomplete="new-password" required></label>'
    + '<button class="btn" type="submit">更新密码</button></form></div>';
  return adminShell('账号设置', html);
}

function adminEditor(post, error, user) {
  const isNew = !post;
  const p = post || {
    cid: '', title: '', slug: '', location: '',
    text: '', commentsOpen: true, hidden: false, encPassword: ''
  };
  let html = adminTop(user);
  if (error) html += '<div class="msg err">' + esc(error) + '</div>';
  const collectEnabled = String(opt('collectEnabled', '0')) === '1';
  html += '<div class="card"><h2>' + (isNew ? '写动态' : '编辑动态') + '</h2>'
    + '<form method="post" action="/admin/save">'
    + csrfInput()
    + (isNew ? '' : '<input type="hidden" name="cid" value="' + p.cid + '">')
    + '<label>标题<input type="text" id="title" name="title" value="' + esc(p.title) + '" required></label>'
    + '<div class="row"><label>位置<input type="text" name="location" value="' + esc(p.location || '') + '"></label></div>'
    + '<label>正文（支持 Markdown、HTML 与 [Music]/[Video]/[play] 短代码；[Music] 支持音频直链与 Meting API）</label>'
    + '<div class="md-editor"><div class="md-bar">'
    + '<button type="button" data-md="bold" title="粗体"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 4h6a4 4 0 0 1 0 8H7zM7 12h7a4 4 0 0 1 0 8H7z"/></svg></button>'
    + '<button type="button" data-md="italic" title="斜体"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="19" y1="4" x2="10" y2="4"/><line x1="14" y1="20" x2="5" y2="20"/><line x1="15" y1="4" x2="9" y2="20"/></svg></button>'
    + '<button type="button" data-md="underline" title="下划线"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 4v6a6 6 0 0 0 12 0V4"/><line x1="4" y1="20" x2="20" y2="20"/></svg></button>'
    + '<button type="button" data-md="strike" title="删除线"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 4H9a3 3 0 0 0-2.83 4"/><path d="M14 12a4 4 0 0 1 0 8H6"/><line x1="4" y1="12" x2="20" y2="12"/></svg></button>'
    + '<span class="md-drop"><button type="button" data-md="h" title="标题（点击选择级别）" aria-haspopup="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 4v16M18 4v16M6 12h12"/></svg><svg class="md-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg></button>'
    + '<div class="md-menu" id="fcMdHeadingMenu">'
    + '<button type="button" data-h="1">一级标题 H1</button>'
    + '<button type="button" data-h="2">二级标题 H2</button>'
    + '<button type="button" data-h="3">三级标题 H3</button>'
    + '<button type="button" data-h="4">四级标题 H4</button>'
    + '<button type="button" data-h="5">五级标题 H5</button>'
    + '<button type="button" data-h="6">六级标题 H6</button>'
    + '</div></span>'
    + '<span class="md-sep"></span>'
    + '<button type="button" data-md="quote" title="引用"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 21c3 0 7-1 7-8V5H3v7h4"/><path d="M14 21c3 0 7-1 7-8V5h-7v7h4"/></svg></button>'
    + '<button type="button" data-md="ul" title="无序列表"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="9" y1="6" x2="20" y2="6"/><line x1="9" y1="12" x2="20" y2="12"/><line x1="9" y1="18" x2="20" y2="18"/><circle cx="5" cy="6" r="1"/><circle cx="5" cy="12" r="1"/><circle cx="5" cy="18" r="1"/></svg></button>'
    + '<button type="button" data-md="ol" title="有序列表"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="10" y1="6" x2="20" y2="6"/><line x1="10" y1="12" x2="20" y2="12"/><line x1="10" y1="18" x2="20" y2="18"/><path d="M4 5h1v4M3.5 18c.5-1 2.5-1 2.5 0s-2.5 1.5-2.5 3h2.5"/></svg></button>'
    + '<button type="button" data-md="task" title="任务列表"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6l2 2 3-3"/><line x1="12" y1="6" x2="21" y2="6"/><path d="M4 16l2 2 3-3"/><line x1="12" y1="16" x2="21" y2="16"/></svg></button>'
    + '<span class="md-sep"></span>'
    + '<button type="button" data-md="code" title="行内代码"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg></button>'
    + '<button type="button" data-md="codeblock" title="代码块"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 10l-2 2 2 2M15 10l2 2-2 2"/></svg></button>'
    + '<button type="button" data-md="link" title="链接"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/></svg></button>'
    + '<button type="button" data-md="image" title="图片"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/></svg></button>'
    + '<button type="button" data-md="table" title="表格"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><line x1="3" y1="10" x2="21" y2="10"/><line x1="9" y1="10" x2="9" y2="20"/></svg></button>'
    + '<button type="button" data-md="hr" title="分割线"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="4" y1="12" x2="20" y2="12"/></svg></button>'
    + '<span class="md-sep"></span>'
    + '<span class="md-drop"><button type="button" data-md="music" title="插入音乐（选择格式）" aria-haspopup="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg><svg class="md-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg></button>'
    + '<div class="md-menu" id="fcMdMusicMenu" style="left:auto;right:0;min-width:200px">'
    + '<button type="button" data-music="url">音频直链 / 自动识别</button>'
    + '<button type="button" data-music="meting">Meting 平台链接</button>'
    + '</div></span>'
    + '<button type="button" data-md="video" title="插入视频"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="5" width="20" height="14" rx="2"/><path d="M10 9l5 3-5 3z"/></svg></button>'
    + '<span class="md-sep"></span>'
    + '<span class="md-drop"><button type="button" data-md="emoji" title="插入表情" aria-haspopup="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M8 14s1.5 2 4 2 4-2 4-2"/><line x1="9" y1="9" x2="9.01" y2="9"/><line x1="15" y1="9" x2="15.01" y2="9"/></svg></button>'
    + '<div class="md-emoji" id="fcMdEmojiMenu"></div></span>'
    + '<span class="md-sep"></span>'
    + '<button type="button" data-md="undo" title="撤回"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13"/></svg></button>'
    + '<button type="button" data-md="redo" title="恢复"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 7v6h-6"/><path d="M3 17a9 9 0 0 1 9-9 9 9 0 0 1 6 2.3L21 13"/></svg></button>'
    + '</div>'
    + '<textarea id="fcMdText" name="text">' + esc(p.text) + '</textarea></div>'
    + (collectEnabled ? '<div class="collect-panel">'
      + '<div style="font-size:13px;font-weight:600;margin-bottom:8px">视频采集</div>'
      + '<div style="display:flex;gap:8px">'
      + '<input type="text" id="fcCollectKeyword" placeholder="输入影片关键词" style="margin-top:0;flex:1">'
      + '<button type="button" class="btn" id="fcCollectBtn" style="padding:8px 16px">搜索</button></div>'
      + '<div id="fcCollectResults" style="margin-top:10px;font-size:13px"></div></div>' : '')
    + '<label><span><input type="checkbox" name="commentsOpen" value="1"' + (p.commentsOpen ? ' checked' : '') + '> 允许评论</span></label>'
    + '<label><span><input type="checkbox" name="hidden" value="1"' + (p.hidden ? ' checked' : '') + '> 隐藏动态（仅登录用户可见，公开访问返回 404）</span></label>'
    + '<label>加密访问密码<input type="password" name="encPassword" value="" autocomplete="new-password" placeholder="'
      + (isNew ? '设置密码后访客需输入密码查看' : '留空表示不修改；勾选下方可清除') + '"></label>'
    + (isNew ? '' : '<label><span><input type="checkbox" name="clearEnc" value="1"> 清除已设置的密码</span></label>')
    + '<button class="btn" type="submit">保存</button> <a class="btn gray" href="/admin/posts">返回</a>'
    + '</form></div>'
    + '<script>(function(){var ta=document.getElementById("fcMdText"),bar=document.querySelector(".md-bar"),menu=document.getElementById("fcMdHeadingMenu"),emoji=document.getElementById("fcMdEmojiMenu"),music=document.getElementById("fcMdMusicMenu");if(!ta||!bar)return;'
    + 'function surround(a,b,ph){var s=ta.selectionStart,e=ta.selectionEnd,v=ta.value,sel=v.slice(s,e)||ph;ta.value=v.slice(0,s)+a+sel+b+v.slice(e);ta.focus();ta.selectionStart=s+a.length;ta.selectionEnd=s+a.length+sel.length;rec();}'
    + 'function each(pre){var s=ta.selectionStart,e=ta.selectionEnd,v=ta.value;var ls=v.lastIndexOf("\\n",s-1)+1,le=v.indexOf("\\n",e);if(le<0)le=v.length;var block=v.slice(ls,le).split("\\n").map(function(l){return pre+l;}).join("\\n");ta.value=v.slice(0,ls)+block+v.slice(le);ta.focus();ta.selectionStart=ls+pre.length;ta.selectionEnd=ls+block.length;rec();}'
    + 'function link(img){var s=ta.selectionStart,e=ta.selectionEnd,v=ta.value,sel=v.slice(s,e)||(img?"图片描述":"链接文字");var t=(img?"![":"[")+sel+"]()";ta.value=v.slice(0,s)+t+v.slice(e);ta.focus();var p=s+t.length-1;ta.selectionStart=p;ta.selectionEnd=p;rec();}'
    + 'function insert(txt,pos){var s=ta.selectionStart,e=ta.selectionEnd,v=ta.value;ta.value=v.slice(0,s)+txt+v.slice(e);ta.focus();var p=s+(pos==null?txt.length:pos);ta.selectionStart=p;ta.selectionEnd=p;rec();}'
    + 'var hist=[ta.value],hi=0;'
    + 'function rec(){var v=ta.value;if(hist[hi]===v)return;hist=hist.slice(0,hi+1);hist.push(v);if(hist.length>120)hist.shift();hi=hist.length-1;}'
    + 'function applyHistory(v){ta.value=v;ta.focus();ta.selectionStart=ta.selectionEnd=v.length;}'
    + 'function undo(){rec();if(hi>0){hi-=1;applyHistory(hist[hi]);}}'
    + 'function redo(){if(hi<hist.length-1){hi+=1;applyHistory(hist[hi]);}}'
    + 'ta.addEventListener("input",rec);'
    + 'function closeMenu(){if(menu)menu.classList.remove("open");if(emoji)emoji.classList.remove("open");if(music)music.classList.remove("open");}'
    + MUSIC_INSERT_JS
    + 'var owoLoaded=false,owoLoading=false;'
    + 'function owoRender(d){var gs=Object.keys(d).filter(function(n){var g=d[n];return g&&Array.isArray(g.container)&&g.container.length;});if(!gs.length){emoji.innerHTML="<div class=\\"md-owo-msg\\">暂无表情</div>";return;}var tabs="",pages="";gs.forEach(function(n,i){tabs+="<button type=\\"button\\" class=\\"md-owo-tab"+(i?"":" active")+"\\" data-idx=\\""+i+"\\">"+n.replace(/[<>&"]/g,"")+"</button>";pages+="<div class=\\"md-owo-page"+(i?"":" active")+"\\" data-idx=\\""+i+"\\">"+d[n].container.map(function(it){if(!it||!it.text||!it.icon)return "";return "<button type=\\"button\\" class=\\"md-owo-item\\" data-text=\\""+String(it.text).replace(/"/g,"&quot;")+"\\" data-raw=\\""+(d[n].type!=="image"?"1":"0")+"\\">"+it.icon+"</button>";}).join("")+"</div>";});emoji.innerHTML=(gs.length>1?"<div class=\\"md-owo-tabs\\">"+tabs+"</div>":"")+"<div class=\\"md-owo-pages\\">"+pages+"</div>";}'
    + 'function owoLoad(){if(owoLoaded||owoLoading)return;owoLoading=true;emoji.innerHTML="<div class=\\"md-owo-msg\\">加载中…</div>";fetch("/OwO.json",{credentials:"same-origin"}).then(function(r){if(!r.ok)throw 0;return r.json();}).then(function(d){owoLoaded=true;owoLoading=false;owoRender(d);}).catch(function(){owoLoading=false;emoji.innerHTML="<div class=\\"md-owo-msg\\">表情加载失败，请重试</div>";});}'
    + 'bar.addEventListener("click",function(ev){'
    + 'var mb=ev.target.closest("button[data-music]");if(mb){ev.preventDefault();closeMenu();insertMusic(mb.getAttribute("data-music"));return;}'
    + 'var ob=ev.target.closest(".md-owo-item");if(ob){ev.preventDefault();var raw=ob.getAttribute("data-raw")==="1",t=ob.getAttribute("data-text")||"";insert(raw?t:"{:"+t+":}");return;}'
    + 'var tb=ev.target.closest(".md-owo-tab");if(tb){ev.preventDefault();var ix=tb.getAttribute("data-idx");emoji.querySelectorAll(".md-owo-tab").forEach(function(x){x.classList.toggle("active",x.getAttribute("data-idx")===ix);});emoji.querySelectorAll(".md-owo-page").forEach(function(x){x.classList.toggle("active",x.getAttribute("data-idx")===ix);});return;}'
    + 'var hb=ev.target.closest("button[data-h]");if(hb){ev.preventDefault();each("######".slice(0,Number(hb.getAttribute("data-h")))+" ");closeMenu();return;}'
    + 'var b=ev.target.closest("button[data-md]");if(!b)return;ev.preventDefault();var k=b.getAttribute("data-md");'
    + 'if(k==="h"){var o1=menu&&menu.classList.contains("open");closeMenu();if(menu&&!o1)menu.classList.add("open");return;}'
    + 'if(k==="emoji"){var o2=emoji&&emoji.classList.contains("open");closeMenu();if(emoji&&!o2){emoji.classList.add("open");owoLoad();}return;}'
    + 'if(k==="music"){var o3=music&&music.classList.contains("open");closeMenu();if(music&&!o3)music.classList.add("open");return;}closeMenu();'
    + 'switch(k){case "undo":undo();break;case "redo":redo();break;case "bold":surround("**","**","粗体");break;case "italic":surround("*","*","斜体");break;case "underline":surround("<u>","</u>","下划线");break;case "strike":surround("~~","~~","删除线");break;case "code":surround("`","`","代码");break;case "quote":each("> ");break;case "ul":each("- ");break;case "ol":each("1. ");break;case "task":each("- [ ] ");break;case "codeblock":insert("```\\n\\n```",4);break;case "table":insert("\\n| 列1 | 列2 |\\n| --- | --- |\\n| 内容 | 内容 |\\n");break;case "hr":insert("\\n---\\n");break;case "link":link(false);break;case "image":link(true);break;case "music":insertMusic("url");break;case "video":insert("[play]\\n\\n[/play]",7);break;}});'
    + 'document.addEventListener("click",function(ev){if(!bar.contains(ev.target))closeMenu();});'
    + '})();</script>';
  const collectParse = JSON.stringify(String(opt('collectParse', '') || '')).replace(/</g, '\\u003c');
  html += '<script>(function(){'
    + 'var btn=document.getElementById("fcCollectBtn"),kw=document.getElementById("fcCollectKeyword"),box=document.getElementById("fcCollectResults"),ta=document.getElementById("fcMdText");'
    + 'if(!btn||!kw||!box||!ta)return;'
    + 'var parseUrl=' + collectParse + ';'
    + 'function eh(s){var d=document.createElement("div");d.textContent=s==null?"":String(s);return d.innerHTML;}'
    + 'function insertVideo(v,i){var groups=String(v.vod_play_url||"").split("$$$"),g=groups[i||0]||groups[0];if(!g){alert("未能解析出有效的播放地址");return;}var lines=[];g.split("#").forEach(function(ep){var p=ep.split("$");if(p.length>=2){var u=p[p.length-1];if(u&&u.indexOf("http")===0)lines.push(p[0]+"|"+(parseUrl?parseUrl+u:u));}});if(!lines.length){alert("未能解析出有效的播放地址");return;}var nl=String.fromCharCode(10);var content="[play]"+nl+lines.join(nl)+nl+"[/play]"+nl+nl+"## 简介"+nl+nl+(v.vod_content||"");var s=ta.selectionStart,e=ta.selectionEnd,val=ta.value;ta.value=val.slice(0,s)+content+val.slice(e);var pos=s+content.length;ta.setSelectionRange(pos,pos);ta.focus();ta.dispatchEvent(new Event("input",{bubbles:true}));var ti=document.getElementById("title");if(ti&&!ti.value)ti.value=v.vod_name||"";alert("已插入 "+lines.length+" 个播放地址");}'
    + 'function showPlatforms(v){if(!v)return;var from=String(v.vod_play_from||""),urls=String(v.vod_play_url||"");if(!urls){alert("该视频没有播放地址");return;}var ps=from.split("$$$"),us=urls.split("$$$");if(ps.length<=1){insertVideo(v,0);return;}var html=`<div style="padding:8px 0"><div style="margin-bottom:8px"><strong>${eh(v.vod_name)}</strong> - 选择平台</div>`;ps.forEach(function(p,i){if(p&&us[i])html+=`<button type="button" class="btn gray" data-plat="${i}" style="margin:2px;padding:6px 10px;font-size:12px">${eh(p)}</button>`;});html+="</div>";box.innerHTML=html;box.currentVideo=v;box.querySelectorAll("button[data-plat]").forEach(function(b){b.addEventListener("click",function(){insertVideo(box.currentVideo,parseInt(this.getAttribute("data-plat"))||0);});});}'
    + 'function search(page){var keyword=kw.value.trim();if(!keyword){alert("请输入搜索关键词");return;}btn.disabled=true;btn.textContent="搜索中...";box.innerHTML=`<p class="muted">正在搜索...</p>`;fetch("/admin/collect?keyword="+encodeURIComponent(keyword)+"&page="+(page||1),{credentials:"same-origin"}).then(function(r){return r.json();}).then(function(d){btn.disabled=false;btn.textContent="搜索";if(d.code!==1){box.innerHTML=`<p class="msg err">${eh(d.msg||"搜索失败")}</p>`;return;}if(!d.list||!d.list.length){box.innerHTML=`<p class="muted">未找到相关视频</p>`;return;}var html="<div>";d.list.forEach(function(it,i){html+=`<div class="fc-collect-item" data-idx="${i}"><strong>${eh(it.vod_name)}</strong>${it.vod_remarks?` <span style="color:#8a8f99;font-size:12px">(${eh(it.vod_remarks)})</span>`:""}</div>`;});html+="</div>";var cp=parseInt(d.page)||1,tp=parseInt(d.pagecount)||1;if(tp>1){html+=`<div style="margin-top:10px;text-align:center">`;if(cp>1)html+=`<button type="button" class="btn gray" data-page="${cp-1}" style="padding:6px 10px;font-size:12px">上一页</button>`;html+=`<span class="muted" style="margin:0 10px">第 ${cp} / ${tp} 页</span>`;if(cp<tp)html+=`<button type="button" class="btn gray" data-page="${cp+1}" style="padding:6px 10px;font-size:12px">下一页</button>`;html+="</div>";}box.innerHTML=html;box.videoData=d.list;box.querySelectorAll(".fc-collect-item").forEach(function(el){el.addEventListener("click",function(){showPlatforms(box.videoData[parseInt(this.getAttribute("data-idx"))]);});});box.querySelectorAll("button[data-page]").forEach(function(b){b.addEventListener("click",function(){search(parseInt(this.getAttribute("data-page"))||1);});});}).catch(function(e){btn.disabled=false;btn.textContent="搜索";box.innerHTML=`<p style="color:#d93025">搜索失败：${eh(e&&e.message?e.message:"网络错误")}</p>`;});}'
    + 'btn.addEventListener("click",function(){search(1);});'
    + 'kw.addEventListener("keypress",function(e){if(e.key==="Enter"){e.preventDefault();search(1);}});'
    + '})();</script>';
  return adminShell(isNew ? '写动态' : '编辑动态', html);
}

module.exports = {
  adminTop,
  adminCommentsPage,
  adminCommentEditPage,
  adminUsersPage,
  adminUserEditPage,
  adminPostsPage,
  runtimeInfoCard,
  adminSettingsPage,
  adminAccountPage,
  adminEditor
};
