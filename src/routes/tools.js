'use strict';

const { csrf } = require('../auth');
const { biliBvid } = require('../bili');
const { jsonSend, readBody } = require('../http');
const { resolve: resolveMeting } = require('../meting');
const { validServer } = require('../metingApi');
const { buildM3u8, detectLinkType, douyinVideoId, extractFirstUrl, m3u8PathEncode, publicOrigin } = require('../parse');
const { safeEqual } = require('../utils');

async function handleToolParse(req, res) {
  let body;
  try { body = await readBody(req); } catch (e) { jsonSend(res, 400, { error: '请求无效' }); return; }
  if (!safeEqual(body.get('csrf') || '', csrf())) {
    jsonSend(res, 403, { error: '页面已过期，请刷新后重试' });
    return;
  }
  const text = String(body.get('text') || '').trim();
  const music = resolveMeting(text);
  if (music && music.server) {
    if (!validServer(music.server)) {
      jsonSend(res, 400, { error: '本站 Meting API 暂不支持' + music.label + '（支持网易云、QQ 音乐、酷我）' });
      return;
    }
    /* 音乐解析只返回本站 API 地址，不返回短代码 */
    jsonSend(res, 200, {
      kind: music.label + (music.typeName ? ' · ' + music.typeName : ''),
      url: publicOrigin(req) + music.api
    });
    return;
  }
  const url = extractFirstUrl(text);
  if (!url) { jsonSend(res, 400, { error: '没有识别到链接' }); return; }
  const kind = detectLinkType(url);
  if (!kind) { jsonSend(res, 400, { error: '暂不支持该链接（支持 B 站、抖音、m3u8 与主流音乐平台）' }); return; }

  try {
    if (kind === 'bilibili') {
      const info = await biliBvid(url);
      if (info.error) { jsonSend(res, 400, { error: info.error }); return; }
      /* 解析结果返回 /b/BVxxxx 短链，打开该链接返回 { videoUrl, audioUrl, mpdUrl } */
      jsonSend(res, 200, { kind: 'B站', url: publicOrigin(req) + '/b/' + encodeURIComponent(info.bvid) });
      return;
    }
    if (kind === 'douyin') {
      const vid = await douyinVideoId(url);
      if (!vid) { jsonSend(res, 502, { error: '解析失败：未取到视频信息，可能被风控或 Cookie 失效' }); return; }
      jsonSend(res, 200, { kind: '抖音', url: 'https://aweme.snssdk.com/aweme/v1/play/?video_id=' + vid + '&ratio=1080p&line=0' });
      return;
    }
    const processed = await buildM3u8(url);
    if (!processed) { jsonSend(res, 502, { error: 'm3u8 处理失败' }); return; }
    jsonSend(res, 200, { kind: 'm3u8', url: publicOrigin(req) + '/hls/' + m3u8PathEncode(url) });
  } catch (e) {
    jsonSend(res, 502, { error: '解析失败：' + (e && e.message ? e.message : '网络错误') });
  }
}

module.exports = {
  handleToolParse
};
