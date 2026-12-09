'use strict';

/* 视频采集：后台编辑器搜索代理，逻辑与 Typecho VideoCollectorData 插件一致 */
const http = require('node:http');
const https = require('node:https');
const { jsonSend } = require('./http');
const { opt } = require('./site');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36';

/* 与 Typecho 插件一致：部分采集 API 的 HTTPS 证书不可用，允许忽略证书校验 */
function requestText(url, redirects) {
  return new Promise(function (resolve, reject) {
    const lib = /^https:/i.test(url) ? https : http;
    const req = lib.get(url, {
      headers: { 'User-Agent': UA, Accept: 'application/json,text/plain,*/*' },
      timeout: 15000,
      rejectUnauthorized: false
    }, function (res) {
      const status = res.statusCode || 0;
      if (status >= 300 && status < 400 && res.headers.location && (redirects || 0) < 3) {
        res.resume();
        resolve(requestText(new URL(res.headers.location, url).toString(), (redirects || 0) + 1));
        return;
      }
      if (status < 200 || status >= 300) {
        res.resume();
        reject(new Error('HTTP ' + status));
        return;
      }
      let body = '';
      res.setEncoding('utf8');
      res.on('data', function (c) { body += c; });
      res.on('end', function () { resolve(body); });
      res.on('error', reject);
    });
    req.on('timeout', function () { req.destroy(new Error('请求超时')); });
    req.on('error', reject);
  });
}

async function requestJson(url) {
  let text;
  try {
    text = await requestText(url, 0);
  } catch (e) {
    /* HTTPS 失败（证书异常、443 被拦截等）时退化为 HTTP */
    if (/^https:/i.test(url)) text = await requestText(url.replace(/^https:/i, 'http:'), 0);
    else throw e;
  }
  try {
    return JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch (e) {
    throw new Error('API 返回内容不是有效 JSON');
  }
}

function appendParam(url, param) {
  return url + (url.indexOf('?') === -1 ? '?' : '&') + param;
}

function buildApiUrl(apiUrl, keyword, page) {
  const wd = encodeURIComponent(keyword);
  let url = String(apiUrl || '').replace(/([?&])ac=list/i, '$1ac=detail');
  if (url.indexOf('ac=') === -1) url = appendParam(url, 'ac=detail');
  if (url.indexOf('wd=') !== -1) url = url.replace(/(wd=)([^&]*)/i, '$1' + wd);
  else url = appendParam(url, 'wd=' + wd);
  if (/[?&]pg=/i.test(url)) url = url.replace(/([?&]pg=)(\d+)/i, '$1' + page);
  else url = appendParam(url, 'pg=' + page);
  return url;
}

async function collectSearch(req, res, u) {
  if (String(opt('collectEnabled', '0')) !== '1') {
    jsonSend(res, { code: 0, msg: '视频采集未开启，请先在站点设置中启用' });
    return;
  }
  const keyword = String(u.searchParams.get('keyword') || '').trim();
  if (!keyword) {
    jsonSend(res, { code: 0, msg: '请输入搜索关键词' });
    return;
  }
  const apiUrl = String(opt('collectApi', '') || '').trim();
  if (!apiUrl) {
    jsonSend(res, { code: 0, msg: '请先在站点设置中填写采集 API 地址' });
    return;
  }
  const page = Math.max(1, Number(u.searchParams.get('page')) || 1);
  try {
    const data = await requestJson(buildApiUrl(apiUrl, keyword, page));
    jsonSend(res, {
      code: 1,
      list: Array.isArray(data.list) ? data.list : [],
      page: data.pg || data.page || page,
      pagecount: data.pagecount || data.totalpages || 1,
      total: data.total || 0
    });
  } catch (e) {
    jsonSend(res, { code: 0, msg: '请求采集 API 失败：' + (e && e.message ? e.message : '网络错误') });
  }
}

module.exports = { collectSearch };
