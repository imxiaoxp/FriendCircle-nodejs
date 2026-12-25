'use strict';

const { currentUser, isAdmin } = require('../auth');
const { parseCookies } = require('../http');
const { esc } = require('../utils');
const { cardHtml } = require('./card');

function requestCtx(req) {
  const c = parseCookies(req);
  const me = currentUser(req);
  return {
    author: c.__typecho_remember_author || '',
    mail: c.__typecho_remember_mail || '',
    url: c.__typecho_remember_url || '',
    isAdmin: !!me,
    me: me,
    cookies: c,
    path: req.url || '/'
  };
}

function listBody(posts, page, totalPages, archiveTitle, isIndex, queryString, ctx, basePath) {
  let html = '';
  if (!isIndex) {
    html += '<div class="fc-detail-bar fc-archive-bar"><a class="fc-detail-back" href="/">'
      + '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6" /></svg>主页</a>'
      + '<span class="fc-detail-title">' + esc(archiveTitle) + '</span></div>';
  }
  html += '<div class="fc-list" id="fc-list">';
  posts.forEach(function (p) { html += cardHtml(p, false, ctx); });
  html += '</div>';
  if (!posts.length) html += '<div class="fc-empty">还没有动态，快去发布第一条吧</div>';

  let next = '';
  if (page < totalPages) {
    const params = new URLSearchParams(queryString || '');
    params.set('page', String(page + 1));
    next = basePath + '?page=' + (page + 1) + (queryString ? '&' + queryString : '');
  }

  html += '<div class="footer"><span class="footer-text" id="fc-loadmore" data-next="' + esc(next) + '">'
    + (next ? '加载更多..' : '没有更多了') + '</span></div>';
  return html;
}

module.exports = {
  requestCtx,
  listBody
};
