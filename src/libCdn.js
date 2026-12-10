'use strict';

/* 前端静态库来源：默认 npmmirror + BootCDN，可切换为站点本地文件或自定义 CDN */
const { opt } = require('./site');

const NPM_DEFAULT = 'https://registry.npmmirror.com';
const BOOT_DEFAULT = 'https://cdn.bootcdn.net/ajax/libs';
const LOCAL_BASE = '/assets/lib';
const SOURCES = ['cdn', 'local', 'custom'];

/* path 均不含协议与主机，便于整体替换根地址；bootFirst 的库默认走 BootCDN */
const LIBS = {
  aplayerCss: { npm: '/aplayer/1.10.1/files/dist/APlayer.min.css', local: '/aplayer.min.css' },
  aplayerJs: { npm: '/aplayer/1.10.1/files/dist/APlayer.min.js', local: '/aplayer.min.js' },
  artplayer: { npm: '/artplayer/5.2.3/files/dist/artplayer.js', local: '/artplayer.min.js' },
  md5: { npm: '/blueimp-md5/2.19.0/files/js/md5.min.js', local: '/md5.min.js' },
  prismCss: { npm: '/prismjs/1.29.0/files/plugins/line-numbers/prism-line-numbers.min.css', local: '/prism/plugins/line-numbers/prism-line-numbers.min.css' },
  prismCore: { npm: '/prismjs/1.29.0/files/components/prism-core.min.js', local: '/prism/components/prism-core.min.js' },
  prismAutoloader: { npm: '/prismjs/1.29.0/files/plugins/autoloader/prism-autoloader.min.js', local: '/prism/plugins/autoloader/prism-autoloader.min.js' },
  prismLanguages: { npm: '/prismjs/1.29.0/files/components/', local: '/prism/components/' },
  prismLineNumbers: { npm: '/prismjs/1.29.0/files/plugins/line-numbers/prism-line-numbers.min.js', local: '/prism/plugins/line-numbers/prism-line-numbers.min.js' },
  prismToolbar: { npm: '/prismjs/1.29.0/files/plugins/toolbar/prism-toolbar.min.js', local: '/prism/plugins/toolbar/prism-toolbar.min.js' },
  prismCopy: { npm: '/prismjs/1.29.0/files/plugins/copy-to-clipboard/prism-copy-to-clipboard.min.js', local: '/prism/plugins/copy-to-clipboard/prism-copy-to-clipboard.min.js' },
  hls: { npm: '/hls.js/1.6.15/files/dist/hls.min.js', local: '/hls.min.js' },
  dash: { npm: '/dashjs/4.7.4/files/dist/dash.all.min.js', boot: '/dashjs/4.7.4/dash.all.min.js', local: '/dash.all.min.js', bootFirst: true }
};

/* 只接受 http(s) 绝对地址或同源相对路径，避免把恶意内容拼进页面脚本 */
function normalizeBase(value, fallback) {
  let s = String(value == null ? '' : value).trim();
  if (!s) return fallback;
  if (!/^(https?:\/\/[^\s"'<>\\]+|\/[^\s"'<>\\]*)$/i.test(s)) return fallback;
  return s.replace(/\/+$/, '');
}

function normalizeSource(value) {
  const v = String(value == null ? '' : value).trim();
  return SOURCES.indexOf(v) !== -1 ? v : 'cdn';
}

function libUrl(key) {
  const item = LIBS[key];
  if (!item) return '';
  const source = normalizeSource(opt('libSource', 'cdn'));
  if (source === 'local') return LOCAL_BASE + (item.local || '');
  const useBoot = !!item.bootFirst;
  const root = source === 'custom'
    ? (useBoot
      ? normalizeBase(opt('libBootBase', ''), BOOT_DEFAULT)
      : normalizeBase(opt('libNpmBase', ''), NPM_DEFAULT))
    : (useBoot ? BOOT_DEFAULT : NPM_DEFAULT);
  const path = useBoot && item.boot ? item.boot : item.npm;
  return root + path;
}

/* 供 app.min.js 按需加载 hls.js / dash.js 使用 */
function libUrls() {
  return { hls: libUrl('hls'), dash: libUrl('dash') };
}

module.exports = {
  NPM_DEFAULT,
  BOOT_DEFAULT,
  LOCAL_BASE,
  SOURCES,
  LIBS,
  normalizeBase,
  normalizeSource,
  libUrl,
  libUrls
};
