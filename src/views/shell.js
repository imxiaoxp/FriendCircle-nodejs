'use strict';

const { isAdmin } = require('../auth');
const { APP_VER, STYLE_VER } = require('../config');
const { avatarSourcePair, bgmSongs, friendList, loginAvatar, opt, ownerAvatar, siteLogo } = require('../site');
const { counterStats } = require('../stats');
const { esc, md5 } = require('../utils');

/* 前端静态库统一走国内 npmmirror 源 */
const NPM_CDN = 'https://registry.npmmirror.com';
const PRISM_CDN = NPM_CDN + '/prismjs/1.29.0/files';

function coverHtml(isAdmin) {
  const cover = opt('cover', '/assets/img/cover.jpg');
  const type = opt('coverType', 'auto');
  const video = type === 'video' || (type !== 'image' && /\.(mp4|webm|ogv|mov|m4v)$/i.test(cover));
  let html = '<div class="fc-header"><div class="fc-topbar" id="fc-topbar"><div class="fc-topbar-left">';
  html += '<a class="topbar-icon" href="/admin" title="后台管理"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx="12" cy="7" r="4" /></svg></a>';

  const songs = bgmSongs();
  if (songs.length) {
    html += '<div class="fc-music" id="fc-music" data-songs="' + esc(JSON.stringify(songs)) + '">'
      + '<button class="topbar-icon" id="fc-music-toggle" type="button" aria-label="播放/暂停">'
      + '<svg class="icon-play" viewBox="0 0 24 24" fill="currentColor" stroke="none"><path d="M7 4.5v15l13-7.5z" /></svg>'
      + '<svg class="icon-pause" viewBox="0 0 24 24" fill="currentColor" stroke="none"><rect x="6" y="4" width="4.5" height="16" rx="1" /><rect x="13.5" y="4" width="4.5" height="16" rx="1" /></svg>'
      + '</button>'
      + '<div class="fc-music-info" id="fc-music-info" hidden><span class="fc-music-eq"><i></i><i></i><i></i><i></i></span><span class="fc-music-name" id="fc-music-name"></span></div>'
      + '<button class="topbar-icon" id="fc-music-next" type="button" aria-label="换一首"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l12-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="18" cy="16" r="3" /></svg></button>'
      + '<audio id="fc-bgm" preload="none"></audio></div>';
  }
  html += '</div><div class="fc-topbar-right">';
  if (friendList().length) {
    html += '<button class="topbar-icon" id="fc-flink-open" type="button" aria-label="友情链接"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M23 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" /></svg></button>';
  }
  html += '</div></div>';

  if (video) {
    html += '<div class="fc-cover"><video class="fc-cover-video" src="' + esc(cover) + '" muted autoplay loop playsinline></video></div>';
  } else if (cover) {
    html += '<div class="fc-cover" style="background-image:url(\'' + esc(cover) + '\')"></div>';
  } else {
    html += '<div class="fc-cover fc-cover-gradient"></div>';
  }
  html += '</div>';

  const nick = opt('nickname', opt('title', 'FriendCircle'));
  const avSrc = avatarSourcePair();
  const topAvatar = isAdmin ? loginAvatar() : ownerAvatar();
  html += '<div class="fc-profile"><div class="fc-profile-row"'
    + ' data-default-name="' + esc(nick) + '"'
    + ' data-default-avatar="' + esc(topAvatar) + '"'
    + ' data-avatar-pre="' + esc(avSrc[0]) + '"'
    + ' data-avatar-suf="' + esc(avSrc[1]) + '">'
    + '<h4>' + esc(nick) + '</h4>'
    + '<a href="/admin"><img src="' + esc(topAvatar) + '" alt="' + esc(nick) + '" onerror="this.onerror=null;this.src=\'/assets/img/avatar.svg\';"></a>'
    + '</div>';
  const signature = opt('signature', '') || '这家伙很懒，什么都没有留下。';
  if (signature) html += '<div class="fc-signature"><p>' + esc(signature) + '</p></div>';
  html += '</div>';
  return html;
}

function counterBar() {
  if (opt('counterEnabled', '0') !== '1') return '';
  const stats = counterStats();
  const pos = opt('counterPosition', 'bottom-right').replace(/[^a-z-]/g, '');
  const refresh = Number(opt('counterRefresh', 0)) || 0;
  const attr = refresh > 0
    ? ' data-refresh="' + refresh + '" data-endpoint="/?counter_stats=json"'
    : '';
  return '<div class="fc-vc-bar fc-vc-' + pos + '" id="fc-vc-counter"' + attr + '>'
    + '<span class="fc-vc-dot"></span>'
    + '<div class="fc-vc-item"><span class="fc-vc-label">今日访问</span><span class="fc-vc-number" data-key="today" data-value="' + stats.today + '"></span></div>'
    + '<div class="fc-vc-item"><span class="fc-vc-label">昨日访问</span><span class="fc-vc-number" data-key="yesterday" data-value="' + stats.yesterday + '"></span></div>'
    + '<div class="fc-vc-item"><span class="fc-vc-label">总访问</span><span class="fc-vc-number" data-key="total" data-value="' + stats.total + '"></span></div>'
    + '<div class="fc-vc-pop" aria-hidden="true">'
    + '<div class="fc-vc-pop-row"><span class="fc-vc-label">近 7 天</span><span class="fc-vc-number" data-key="week" data-value="' + stats.week + '"></span></div>'
    + '<div class="fc-vc-pop-row"><span class="fc-vc-label">近 30 天</span><span class="fc-vc-number" data-key="month" data-value="' + stats.month + '"></span></div>'
    + '</div></div>';
}

function flinkModal() {
  const friends = friendList();
  if (!friends.length) return '';
  let html = '<div class="fc-flink-modal" id="fc-flink-modal" hidden><div class="fc-flink-card">'
    + '<div class="fc-flink-head"><span class="fc-flink-title">联系人</span>'
    + '<button class="fc-flink-close" type="button" aria-label="关闭"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg></button></div>'
    + '<div class="fc-flink-list">';
  friends.forEach(function (f) {
    html += '<a class="fc-flink-item" href="' + esc(f.url) + '" target="_blank" rel="noopener noreferrer nofollow">'
      + '<img class="fc-flink-avatar" src="' + esc(f.avatar || '/assets/img/avatar.svg') + '" alt="" loading="lazy" onerror="this.onerror=null;this.src=\'/assets/img/avatar.svg\';">'
      + '<span class="fc-flink-name">' + esc(f.name) + '</span></a>';
  });
  html += '</div><p class="fc-flink-count">共 ' + friends.length + ' 个朋友</p></div></div>';
  return html;
}

function shell(opts) {
  const title = opts.archiveTitle
    ? opts.archiveTitle + ' - ' + opt('title', 'FriendCircle')
    : opt('title', 'FriendCircle');

  return '<!DOCTYPE html>\n<html lang="zh-CN" data-prismjs-copy="复制" data-prismjs-copy-success="已复制" data-prismjs-copy-error="Press Ctrl+C to copy">\n<head>\n'
    + '<meta charset="UTF-8">\n<meta name="referrer" content="same-origin">\n'
    + '<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">\n'
    + '<title>' + esc(title) + '</title>\n'
    + '<link rel="icon" href="' + esc(siteLogo()) + '">\n'
    + '<link rel="stylesheet" href="' + NPM_CDN + '/aplayer/1.10.1/files/dist/APlayer.min.css">\n'
    + '<script>(function(){var mode=' + JSON.stringify(opt('darkMode', 'auto')) + ';try{var saved=localStorage.getItem("fc-theme-mode");var dark;if(mode==="dark"){dark=true;}else if(mode==="light"){dark=false;}else{dark=saved?saved==="dark":(window.matchMedia&&window.matchMedia("(prefers-color-scheme: dark)").matches);}if(dark)document.documentElement.setAttribute("data-theme","dark");}catch(e){}})();</script>\n'
    + '<link rel="stylesheet" href="/style.min.css?v=' + STYLE_VER + '">\n'
    + '<style>.fc-text p{margin:.45em 0}.fc-text>:first-child{margin-top:0}.fc-text>:last-child{margin-bottom:0}'
    + '.fc-text h1,.fc-text h2,.fc-text h3,.fc-text h4,.fc-text h5,.fc-text h6{font-weight:600;line-height:1.4;margin:1em 0 .45em}'
    + '.fc-text h1{font-size:1.4em}.fc-text h2{font-size:1.25em}.fc-text h3{font-size:1.12em}.fc-text h4{font-size:1.02em}.fc-text h5{font-size:.96em}.fc-text h6{font-size:.9em;color:var(--texths)}'
    + '.fc-text ul,.fc-text ol{padding-left:1.45em;margin:.4em 0}.fc-text li{margin:.18em 0}'
    + '.fc-text blockquote{margin:.6em 0;padding:.5em .9em;border-left:3px solid var(--theme);background:var(--fgxys);color:var(--texths);border-radius:0 6px 6px 0}'
    + '.fc-text blockquote p{margin:.2em 0}'
    + '.fc-text code{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:.9em;background:var(--fgxys);padding:1px 5px;border-radius:4px}'
    + '.fc-text pre{margin:.6em 0;padding:12px 14px;background:#282c34;color:#c3cee3;border-radius:8px;overflow:auto;line-height:1.6}'
    + '.fc-text pre code{background:none;color:inherit;padding:0;font-size:12.5px;border-radius:0}'
    + '.fc-text .line-numbers-rows,.fc-page-text .line-numbers-rows{background:#282c34!important;border-right-color:rgba(255,255,255,.1)!important}'
    + '.fc-text .line-numbers-rows>span:before,.fc-page-text .line-numbers-rows>span:before{color:#7f8c9d}'
    + '.fc-table-wrap{margin:.6em 0;overflow-x:auto}.fc-text table{border-collapse:collapse;width:100%;font-size:13.5px}'
    + '.fc-text th,.fc-text td{border:1px solid rgba(127,127,127,.35);padding:6px 10px;text-align:left}.fc-text th{background:var(--fgxys);font-weight:600}'
    + '.fc-text hr{border:0;border-top:1px solid rgba(127,127,127,.35);margin:16px 0}.fc-text img{max-width:100%;height:auto;border-radius:6px}'
    + '.fc-text a:hover{text-decoration:underline}.fc-text .fc-task{list-style:none;margin-left:-1.2em}.fc-text .fc-task input{margin-right:6px;vertical-align:-1px}.fc-text del{opacity:.75}'
    + '.fc-footnotes{margin-top:1.2em;padding-top:.8em;border-top:1px dashed rgba(127,127,127,.35);font-size:.88em;color:var(--texths)}'
    + '.fc-footnotes h4{font-size:.95em;margin:0 0 .4em}.fc-footnotes ol{padding-left:1.4em;margin:0}.fc-footnotes li{margin:.25em 0}'
    + '.fc-fn-ref{font-size:.75em;line-height:0;vertical-align:super}.fc-fn-ref a{text-decoration:none}.fc-fn-back{text-decoration:none;margin-left:4px}</style>\n'
    + '<link rel="stylesheet" href="' + PRISM_CDN + '/plugins/line-numbers/prism-line-numbers.min.css">\n'
    + '<script src="' + PRISM_CDN + '/components/prism-core.min.js"></script>\n'
    + '<script src="' + PRISM_CDN + '/plugins/autoloader/prism-autoloader.min.js"></script>\n'
    + '<script>Prism.plugins.autoloader.languages_path = "' + PRISM_CDN + '/components/";</script>\n'
    + '<script src="' + PRISM_CDN + '/plugins/line-numbers/prism-line-numbers.min.js"></script>\n'
    + '<script src="' + PRISM_CDN + '/plugins/toolbar/prism-toolbar.min.js"></script>\n'
    + '<script src="' + PRISM_CDN + '/plugins/copy-to-clipboard/prism-copy-to-clipboard.min.js"></script>\n'
    + '</head>\n<body>\n<div class="centent">\n<main class="fc-page">\n'
    + coverHtml(!!opts.admin)
    + (opts.body || '')
    + '</main>\n</div>\n'
    + counterBar()
    + '<div class="fc-float">'
    + '<button class="fc-float-btn" id="fc-backtop" type="button" aria-label="返回顶部" hidden><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="18 15 12 9 6 15" /></svg></button>'
    + '<button class="fc-float-btn" id="fc-search-open" type="button" aria-label="搜索"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7" /><line x1="21" y1="21" x2="16.5" y2="16.5" /></svg></button>'
    + '<button class="fc-float-btn" id="fc-theme-toggle" type="button" aria-label="切换暗色模式">'
    + '<svg class="icon-moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" /></svg>'
    + '<svg class="icon-sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" /></svg>'
    + '</button>'
    + (opts.admin ? '' : '<button class="fc-float-btn" id="fc-forget" type="button" aria-label="清除你的个人信息" title="清除你的个人信息" data-forget-url="/forget.php" hidden><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="8.5" cy="7" r="4" /><line x1="18" y1="8" x2="23" y2="13" /><line x1="23" y1="8" x2="18" y2="13" /></svg></button>')
    + '</div>\n'
    + flinkModal()
    + '<div class="fc-search-modal" id="fc-search-modal"><form class="fc-search-bar" method="get" action="/">'
    + '<svg class="fc-search-bar-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" /></svg>'
    + '<input class="fc-search-input" type="text" name="s" placeholder="搜索动态..." autocomplete="off" maxlength="100">'
    + '<button class="fc-search-close" type="button" aria-label="关闭">&times;</button></form></div>\n'
    + '<script>window.fcPjaxEnabled = true;</script>\n'
    + '<script>window.fcVideoAuto = true;</script>\n'
    + '<script src="' + NPM_CDN + '/aplayer/1.10.1/files/dist/APlayer.min.js"></script>\n'
    + '<script src="' + NPM_CDN + '/artplayer/5.2.3/files/dist/artplayer.js"></script>\n'
    + '<script src="' + NPM_CDN + '/blueimp-md5/2.19.0/files/js/md5.min.js"></script>\n'
    + '<script src="/app.min.js?v=' + APP_VER + '"></script>\n'
    + '</body>\n</html>';
}

module.exports = {
  coverHtml,
  counterBar,
  flinkModal,
  shell
};
