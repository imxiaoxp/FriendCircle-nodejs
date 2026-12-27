'use strict';

const { csrfInput } = require('../auth');
const { approvedComments, commentForm, commentsHtml } = require('../comments');
const { owoReplace } = require('../emoji');
const { markdownToHtml } = require('../markdown');
const { extractPlayers, images, linkBlank, mediaParse, momentText } = require('../media');
const renderCache = require('../renderCache');
const { extractLinks, linkCardHtml, linkCardsHtml, linkKey } = require('../linkPreview');
const postAccess = require('../postAccess');
const { mailAvatar, opt, siteMailAvatar, userAvatarUrl } = require('../site');
const { state } = require('../state');
const { esc, fmtDate } = require('../utils');

/* 列表正文：已生成长条卡片的 markdown 链接整段移除（连纯文字也不保留），
   内容统一由卡片展示，避免正文与卡片重复。仅删除能匹配到卡片 URL 的 [文字](url)，
   保留脚注、图片与其它超链接；删除后合并产生的新空格。 */
function stripCardLinks(html, links) {
  if (!Array.isArray(links) || !links.length || String(html).indexOf('<a') === -1) return String(html);
  const keys = new Set();
  links.forEach(function (l) { const k = linkKey(l.url); if (k) keys.add(k); });
  if (!keys.size) return String(html);
  const out = String(html).replace(/<a\s[^>]*\bhref="([^"]*)"[^>]*>[\s\S]*?<\/a>/gi, function (m, href) {
    const k = linkKey(href);
    return k && keys.has(k) ? '' : m;
  });
  return out.replace(/[ \t]{2,}/g, ' ');
}

/* 详情正文：把命中长条卡片的 markdown 链接就地替换为单张卡片，卡片出现在原文对应位置，
   其余文字与脚注保持不动。列表页改用 stripCardLinks + 末尾统一追加，互不影响。 */
function inlineCardLinks(html, links) {
  if (!Array.isArray(links) || !links.length || String(html).indexOf('<a') === -1) return String(html);
  const map = new Map();
  links.forEach(function (l) { const k = linkKey(l.url); if (k) map.set(k, l); });
  if (!map.size) return String(html);
  return String(html).replace(/<a\s[^>]*\bhref="([^"]*)"[^>]*>[\s\S]*?<\/a>/gi, function (m, href) {
    const k = linkKey(href);
    const item = k && map.get(k);
    return item ? linkCardHtml(item) : m;
  });
}

/* 正文解析结果按内容指纹缓存，列表/搜索/详情重复渲染时不再重复解析 */
function renderPost(post) {
  return renderCache.get(post, function () {
    const raw = markdownToHtml(mediaParse(post.text));
    const extracted = extractPlayers(raw);
    const links = extractLinks(post.text);
    const listHtml = momentText(extracted[1], true);
    return {
      raw: raw,
      detail: owoReplace(inlineCardLinks(linkBlank(raw), links)),
      players: extracted[0].replace(/<div class="video-tabs">[\s\S]*?<\/div>/g, ''),
      list: owoReplace(stripCardLinks(listHtml, links)),
      search: momentText(mediaParse(post.text), false),
      images: images(raw),
      links: links
    };
  });
}

/* 供搜索使用，避免重复做 mediaParse + momentText */
function postSearchText(post) {
  return renderPost(post).search;
}

function cardHtml(post, detail, ctx) {
  /* 列表中的加密动态：已解锁（或作者/超管）正常渲染，其余只显示标题 + 提示 */
  const unlocked = postAccess.canBypassLock(ctx && ctx.me, post)
    || postAccess.isUnlocked(ctx && ctx.cookies, post.cid);
  const lockedInList = !detail && postAccess.isEncrypted(post) && !unlocked;
  const rendered = renderPost(post);
  const back = (ctx && ctx.path) || '/';
  const text = lockedInList
    ? '<p class="fc-locked-note">' + esc(post.title || ('动态 #' + post.cid)) + '</p>'
      + '<p class="fc-locked-hint">这条动态已加密，请输入访问密码查看</p>'
      + '<form class="fc-unlock-form fc-unlock-inline" method="post" action="/post/' + post.cid + '/unlock">'
      + csrfInput()
      + '<input type="hidden" name="cid" value="' + post.cid + '">'
      + '<input type="hidden" name="back" value="' + esc(back) + '">'
      + '<div class="fc-unlock-row">'
      + '<input type="password" name="password" placeholder="请输入访问密码" autocomplete="current-password" required>'
      + '<button class="fc-unlock-submit" type="submit">解锁查看</button></div>'
      + '<p class="fc-unlock-tip">解锁后 7 天内无需重复输入</p>'
      + '</form>'
    : (detail ? rendered.detail : rendered.list);
  const players = detail || lockedInList ? '' : rendered.players;

  const likeNum = Number(state.likes[String(post.cid)] || 0);
  const total = approvedComments(post.cid).length;
  const permalink = '/post/' + post.cid + '/';
  const owner = state.users.find(function (u) { return Number(u.uid) === Number(post.uid); });
  const author = (owner && (owner.nickname || owner.username)) || post.author || opt('title', 'FriendCircle');
  const authorUrl = '/author/' + encodeURIComponent(author);
  const avatar = userAvatarUrl(owner) || ((owner && owner.mail) ? mailAvatar(owner.mail) : siteMailAvatar());
  const location = post.location || '';

  let html = '<article class="fc-card" data-cid="' + post.cid + '">';
  html += '<div class="fc-card-side"><div class="fc-card-avatar">'
    + '<a href="' + esc(authorUrl) + '" title="' + esc(author) + '"><img src="' + esc(avatar) + '" alt="' + esc(author) + '" loading="lazy" onerror="this.onerror=null;this.src=\'/assets/img/avatar.svg\';"></a>'
    + '</div>';
  if (detail) {
    html += '<a class="fc-back-float" href="/" title="返回" aria-label="返回">'
      + '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6" /></svg>'
      + '</a>';
  }
  html += '</div>';

  html += '<div class="fc-card-body">';
  html += '<div class="fc-card-head">';
  html += '<div class="fc-card-name"><p><a href="' + esc(authorUrl) + '">' + esc(author) + '</a></p></div>';
  html += detail
    ? '<div class="fc-text fc-detail-text">' + text + '</div>'
    : (lockedInList
      ? '<div class="fc-text fc-locked-card">' + text + '</div>'
      : '<div class="fc-text fc-fold">' + text + '</div>');
  if (!detail && !lockedInList) html += '<a class="fc-fulltext" href="' + permalink + '" hidden>全文</a>';
  html += '</div>';

  if (!detail && !lockedInList) html += players;

  /* 九宫格仅用于列表卡片；详情页图片按正文原样顺排展示 */
  if (!detail && !lockedInList) {
    const allImages = rendered.images;
    const shown = allImages.slice(0, 9);
    const more = allImages.length - shown.length;
    if (shown.length) {
      html += '<div class="fc-gallery"';
      /* 九宫格只渲染前 9 张，但灯箱需要浏览全部图片，故把完整列表写入 data 属性 */
      if (more > 0) html += ' data-images="' + esc(JSON.stringify(allImages)) + '"';
      html += '>';
      shown.forEach(function (src, i) {
        html += '<div class="fc-photo"><img src="' + esc(src) + '" alt="" loading="lazy">';
        if (i === 8 && more > 0) html += '<span class="fc-photo-more">+' + more + '</span>';
        html += '</div>';
      });
      html += '</div>';
    }
  }

  if (location) {
    html += '<div class="fc-location"><a>' + esc(location) + '</a></div>';
  }

  /* 列表卡片：正文下方的长条链接卡片（网页占位异步填充，文件直接渲染） */
  if (!detail && !lockedInList) html += linkCardsHtml(rendered.links);

  html += '<div class="fc-card-footer">';
  html += '<div class="fc-card-time"><a href="' + permalink + '"><span data-time="' + post.created + '">' + fmtDate(post.created) + '</span></a></div>';
  html += '<div class="fc-card-actions">';
  html += '<div class="fc-action-capsule">';
  html += '<button class="pill-btn like-btn" type="button" data-cid="' + post.cid + '" data-url="/like.php" aria-label="赞">'
    + '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" /></svg>'
    + '<span class="pill-text">赞</span></button><p></p>';
  html += '<button class="pill-btn comment-btn" type="button" data-cid="' + post.cid + '" aria-label="评论">'
    + '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" /></svg>'
    + '<span class="pill-text">评论</span></button>';
  html += '</div>';
  html += '<div class="fc-action-dots" title="赞、评论"><p class="fc-action-icon"></p><p></p></div>';
  html += '</div></div>';

  const showPanel = likeNum > 0 || total > 0;
  if (!lockedInList) {
    html += '<div class="fc-panel"' + (detail ? ' id="comments"' : '') + (showPanel ? '' : ' hidden') + '>';
    html += '<div class="fc-likes"' + (likeNum <= 0 ? ' hidden' : '') + '>'
      + '<div class="fc-likes-icon"><svg viewBox="0 0 24 24" fill="currentColor" stroke="none"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" /></svg></div>'
      + '<ul class="fc-likes-list"><li><span class="like-count">' + likeNum + '</span>&nbsp;人点赞</li></ul></div>';
    html += '<div class="fc-inline-list">'
      + commentsHtml(post.cid, permalink, total, detail ? null : Math.max(1, Number(opt('inlineComments', 5)) || 5))
      + '</div>';
    html += commentForm(post, ctx, detail);
    html += '</div>';
  }

  html += '</div></article>';
  return html;
}

/* 加密动态的解锁页：只显示标题与密码表单，正文不渲染 */
function unlockPage(post, error, ctx, back) {
  let html = '<div class="fc-detail-bar"><a class="fc-detail-back" href="/">'
    + '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6" /></svg>返回</a>'
    + '<span class="fc-detail-title">加密动态</span></div>';
  html += '<article class="fc-card"><div class="fc-card-body"><div class="fc-card-head">';
  html += '<div class="fc-card-name fc-unlock-name"><p>' + esc(post.title || ('动态 #' + post.cid)) + '</p></div>';
  html += '<div class="fc-unlock-box"><div class="fc-unlock-icon">'
    + '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>'
    + '</div><h2 class="fc-unlock-title">加密动态</h2>'
    + '<p class="fc-unlock-desc">' + esc(post.title || ('动态 #' + post.cid)) + ' 需要访问密码才能查看</p>';
  if (error) html += '<div class="fc-unlock-error">' + esc(error) + '</div>';
  html += '<form class="fc-unlock-form" method="post" action="/post/' + post.cid + '/unlock">'
    + csrfInput()
    + '<input type="hidden" name="cid" value="' + post.cid + '">'
    + (back ? '<input type="hidden" name="back" value="' + esc(back) + '">' : '')
    + '<div class="fc-unlock-row">'
    + '<input type="password" name="password" placeholder="请输入访问密码" autocomplete="current-password" required>'
    + '<button class="fc-unlock-submit" type="submit">解锁查看</button></div>'
    + '<p class="fc-unlock-tip">解锁后 7 天内无需重复输入</p>'
    + '</form></div>';
  html += '</div></div></article>';
  return html;
}

module.exports = {
  cardHtml,
  postSearchText,
  renderPost,
  unlockPage
};
