'use strict';

/* 正文渲染缓存：列表页每篇文章的 markdown/media 解析较重，
   同一份正文在列表、搜索、详情间重复出现，按内容指纹缓存。 */

const crypto = require('node:crypto');

const MAX_ENTRIES = 200;
const cache = new Map();

function fingerprint(post) {
  const text = String((post && post.text) || '');
  const key = String((post && (post.updated || post.created)) || '') + ':' + text;
  return crypto.createHash('sha1').update(key).digest('hex');
}

function get(post, build) {
  if (!post) return build();
  const key = fingerprint(post);
  if (cache.has(key)) return cache.get(key);
  const value = build();
  cache.set(key, value);
  if (cache.size > MAX_ENTRIES) {
    const oldest = cache.keys().next();
    if (!oldest.done) cache.delete(oldest.value);
  }
  return value;
}

function clear() {
  cache.clear();
}

module.exports = {
  get,
  clear,
  size: function () { return cache.size; }
};
