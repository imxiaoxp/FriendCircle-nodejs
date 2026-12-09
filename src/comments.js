'use strict';

const { commentText } = require('./emoji');
const { send } = require('./http');
const { csrf } = require('./auth');
const { mailAvatar, ownerAvatar } = require('./site');
const { state } = require('./state');
const { esc } = require('./utils');

function approvedComments(cid) {
  return state.comments
    .filter(function (c) { return c.cid === cid && c.status === 'approved'; })
    .sort(function (a, b) { return a.created - b.created; });
}

function commentsHtml(cid, permalink, total, limit) {
  const all = approvedComments(cid);
  const list = (limit === null || limit === undefined) ? all : all.slice(-limit);
  if (!list.length) return '';
  const names = {};
  list.forEach(function (c) {
    if (c.parent) {
      const p = state.comments.find(function (x) { return x.coid === c.parent; });
      if (p) names[c.coid] = p.author;
    }
  });
  let html = '<ul class="fc-comments">';
  list.forEach(function (c) {
    const author = esc(c.author);
    let name = author;
    if (c.url && /^https?:\/\//i.test(c.url)) {
      name = '<a href="' + esc(c.url) + '" target="_blank" rel="noopener noreferrer nofollow">' + author + '</a>';
    }
    let reply = '';
    if (c.parent) {
      const p = state.comments.find(function (x) { return x.coid === c.parent; });
      if (p) reply = '&nbsp;回复 <span class="fc-comment-name">' + esc(p.author) + '</span>';
    }
    html += '<li data-coid="' + c.coid + '" data-author="' + esc(c.author) + '" title="回复">'
      + '<div class="fc-comment-body">'
      + '<span class="fc-comment-name">' + name + '</span>' + reply
      + '&nbsp;：<span class="fc-comment-text">' + commentText(c.text) + '</span>'
      + '</div></li>';
  });
  html += '</ul>';
  if (total > list.length) {
    html += '<a class="fc-comments-more" href="' + esc(permalink) + '#comments">查看更多评论</a>';
  }
  return html;
}

function commentForm(post, ctx, listAll) {
  if (!post.commentsOpen) {
    return '<div class="fc-inline-form fc-inline-closed">评论已关闭</div>';
  }
  const me = ctx.me;
  const asOwner = !!me;
  const hasInfo = asOwner || !!(ctx.author && ctx.mail);
  const token = csrf();
  const avatar = asOwner ? (me.mail ? mailAvatar(me.mail) : ownerAvatar()) : (hasInfo ? mailAvatar(ctx.mail) : '');
  let html = '<form class="fc-inline-form" hidden method="post"'
    + ' data-cid="' + post.cid + '"'
    + ' data-permalink="/post/' + post.cid + '/"'
    + ' data-url="/comments-ajax.php"'
    + ' data-has-info="' + (hasInfo ? '1' : '0') + '"'
    + (asOwner ? ' data-owner="1"' : '')
    + (listAll ? ' data-listall="1"' : '') + '>';
  html += '<input type="hidden" name="_" value="' + token + '">';
  html += '<input type="hidden" name="parent" value="">';
  html += '<p class="fc-reply-bar" hidden></p>';
  html += '<input type="hidden" name="author" value="' + esc(asOwner ? (me.nickname || me.username) : ctx.author) + '">';
  html += '<input type="hidden" name="mail" value="' + esc(asOwner ? (me.mail || '') : ctx.mail) + '">';
  html += '<input type="hidden" name="url" value="' + esc(asOwner ? '' : ctx.url) + '">';
  html += '<div class="fc-inline-row">';
  if (avatar) html += '<img class="fc-inline-avatar" src="' + esc(avatar) + '" alt="" onerror="this.onerror=null;this.src=\'/assets/img/avatar.svg\';">';
  html += '<textarea class="fc-inline-input" name="text" rows="1" placeholder="' + esc(asOwner ? '以 ' + (me.nickname || me.username) + ' 身份评论' : '评论') + '"></textarea>';
  html += '<button type="button" class="owo-trigger" aria-label="插入表情" title="插入表情" data-owo="/OwO.json">'
    + '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
    + '<circle cx="12" cy="12" r="9" />'
    + '<path d="M8.5 14.5s1.2 1.8 3.5 1.8 3.5-1.8 3.5-1.8" />'
    + '<line x1="9" y1="9.5" x2="9.01" y2="9.5" />'
    + '<line x1="15" y1="9.5" x2="15.01" y2="9.5" />'
    + '</svg></button>';
  html += '<button type="button" class="fc-inline-send">发送</button>';
  html += '</div>';
  html += '<div class="owo-box" hidden></div>';
  html += '</form>';
  return html;
}

module.exports = {
  approvedComments,
  commentsHtml,
  commentForm
};
