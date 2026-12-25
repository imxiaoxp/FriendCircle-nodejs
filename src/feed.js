'use strict';

/* RSS 输出：description 为纯文本摘要，content:encoded 为与站内一致的完整正文 HTML */
const { publicOrigin } = require('./parse');
const { opt } = require('./site');
const { state } = require('./state');
const { esc } = require('./utils');
const { renderPost } = require('./views/card');
const postAccess = require('./postAccess');

const FEED_LIMIT = 20;

/* Host 头可被伪造，只保留合法域名/IP 形式，其余回落到 localhost */
function safeOrigin(req) {
  let origin = '';
  try { origin = publicOrigin(req); } catch (e) { /* ignore */ }
  try {
    const u = new URL(origin);
    const host = String((req && req.headers && req.headers.host) || '').trim();
    if (u.username || u.password) return 'http://localhost';
    const domain = /^[A-Za-z0-9.-]+(:\d{1,5})?$/.test(host);
    const ipV6 = /^\[[0-9a-fA-F:]+\](:\d{1,5})?$/.test(host);
    if ((!domain && !ipV6) || !host) return 'http://localhost';
    return origin;
  } catch (e) {
    return 'http://localhost';
  }
}

/* CDATA 中遇到 ]]> 需要拆分，同时剔除 XML 不允许的控制字符 */
function cdata(value) {
  return '<![CDATA[' + String(value == null ? '' : value)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/]]>/g, ']]]]><![CDATA[>') + ']]>';
}

/* 正文中的站内相对地址补全为绝对地址，保证订阅器里图片与链接可用 */
function absoluteUrls(html, origin) {
  return String(html || '').replace(/(src|href|poster)\s*=\s*(["'])\/(?!\/)/g, function (m, attr, quote) {
    return attr + '=' + quote + origin + '/';
  });
}

/* 先解码 HTML 实体再去掉标签，避免 description 出现 &amp;amp; 双重转义 */
function plainText(html) {
  return String(html || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

function authorOf(post) {
  const owner = state.users.find(function (u) { return Number(u.uid) === Number(post.uid); });
  return (owner && (owner.nickname || owner.username)) || post.author || opt('nickname', 'FriendCircle');
}

function feedXml(origin, posts) {
  const list = (posts || state.posts).slice()
    .sort(function (a, b) { return b.created - a.created; })
    .slice(0, FEED_LIMIT);
  const root = String(origin || '').replace(/\/+$/, '') || 'http://localhost';
  let items = '';
  list.forEach(function (p) {
    const rendered = renderPost(p);
    const link = root + '/post/' + p.cid + '/';
    const location = String(p.location || '').trim();
    items += '<item>'
      + '<title>' + esc(p.title || ('动态 #' + p.cid)) + '</title>'
      + '<link>' + esc(link) + '</link>'
      + '<guid isPermaLink="true">' + esc(link) + '</guid>'
      + '<pubDate>' + new Date(p.created * 1000).toUTCString() + '</pubDate>'
      + '<dc:creator>' + esc(authorOf(p)) + '</dc:creator>'
      + (location ? '<category>' + esc(location) + '</category>' : '')
      + '<description>' + esc(plainText(rendered.list)) + '</description>'
      + '<content:encoded>' + cdata(absoluteUrls(rendered.detail, root)) + '</content:encoded>'
      + '</item>';
  });
  const lastBuild = list.length ? new Date(list[0].created * 1000).toUTCString() : new Date().toUTCString();
  return '<?xml version="1.0" encoding="UTF-8"?>'
    + '<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:atom="http://www.w3.org/2005/Atom">'
    + '<channel>'
    + '<title>' + esc(opt('title', 'FriendCircle')) + '</title>'
    + '<link>' + esc(root + '/') + '</link>'
    + '<description>' + esc(opt('description', '')) + '</description>'
    + '<language>zh-CN</language>'
    + '<atom:link href="' + esc(root + '/feed.xml') + '" rel="self" type="application/rss+xml"/>'
    + '<lastBuildDate>' + lastBuild + '</lastBuildDate>'
    + items
    + '</channel></rss>';
}

function buildFeed(req) {
  /* RSS 公开可读：隐藏与加密动态一律排除，避免私密内容经订阅源泄露 */
  const publicPosts = (state.posts || []).filter(function (p) {
    return !postAccess.isHidden(p) && !postAccess.isEncrypted(p);
  });
  return feedXml(safeOrigin(req), publicPosts);
}

module.exports = {
  FEED_LIMIT,
  safeOrigin,
  cdata,
  absoluteUrls,
  plainText,
  feedXml,
  buildFeed
};
