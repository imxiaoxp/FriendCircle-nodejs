'use strict';

/* 前端静态库来源：统一 CDN（jsDelivr / cdnjs）、本地文件或自定义 CDN */
const { opt } = require('./site');

const CDN_DEFAULTS = {
  jsdelivr: 'https://cdn.jsdelivr.net/npm',
  cdnjs: 'https://cdnjs.cloudflare.com/ajax/libs'
};
const FLAVORS = ['jsdelivr', 'cdnjs'];
const SOURCES = ['jsdelivr', 'cdnjs', 'local', 'custom'];
const LOCAL_BASE = '/assets/lib';

/* 每种 CDN 只需一个根地址；路径按各自的包目录格式书写 */
const LIBS = {
  aplayerCss: {
    jsdelivr: '/aplayer@1.10.1/dist/APlayer.min.css',
    cdnjs: '/aplayer/1.10.1/APlayer.min.css',
    local: '/aplayer.min.css'
  },
  aplayerJs: {
    jsdelivr: '/aplayer@1.10.1/dist/APlayer.min.js',
    cdnjs: '/aplayer/1.10.1/APlayer.min.js',
    local: '/aplayer.min.js'
  },
  artplayer: {
    jsdelivr: '/artplayer@5.2.3/dist/artplayer.js',
    cdnjs: '/artplayer/5.2.3/artplayer.js',
    local: '/artplayer.min.js'
  },
  md5: {
    jsdelivr: '/blueimp-md5@2.19.0/js/md5.min.js',
    cdnjs: '/blueimp-md5/2.19.0/js/md5.min.js',
    local: '/md5.min.js'
  },
  prismCss: {
    jsdelivr: '/prismjs@1.29.0/plugins/line-numbers/prism-line-numbers.min.css',
    cdnjs: '/prism/1.29.0/plugins/line-numbers/prism-line-numbers.min.css',
    local: '/prism/plugins/line-numbers/prism-line-numbers.min.css'
  },
  prismCore: {
    jsdelivr: '/prismjs@1.29.0/components/prism-core.min.js',
    cdnjs: '/prism/1.29.0/components/prism-core.min.js',
    local: '/prism/components/prism-core.min.js'
  },
  prismAutoloader: {
    jsdelivr: '/prismjs@1.29.0/plugins/autoloader/prism-autoloader.min.js',
    cdnjs: '/prism/1.29.0/plugins/autoloader/prism-autoloader.min.js',
    local: '/prism/plugins/autoloader/prism-autoloader.min.js'
  },
  prismLanguages: {
    jsdelivr: '/prismjs@1.29.0/components/',
    cdnjs: '/prism/1.29.0/components/',
    local: '/prism/components/'
  },
  prismLineNumbers: {
    jsdelivr: '/prismjs@1.29.0/plugins/line-numbers/prism-line-numbers.min.js',
    cdnjs: '/prism/1.29.0/plugins/line-numbers/prism-line-numbers.min.js',
    local: '/prism/plugins/line-numbers/prism-line-numbers.min.js'
  },
  prismToolbar: {
    jsdelivr: '/prismjs@1.29.0/plugins/toolbar/prism-toolbar.min.js',
    cdnjs: '/prism/1.29.0/plugins/toolbar/prism-toolbar.min.js',
    local: '/prism/plugins/toolbar/prism-toolbar.min.js'
  },
  prismCopy: {
    jsdelivr: '/prismjs@1.29.0/plugins/copy-to-clipboard/prism-copy-to-clipboard.min.js',
    cdnjs: '/prism/1.29.0/plugins/copy-to-clipboard/prism-copy-to-clipboard.min.js',
    local: '/prism/plugins/copy-to-clipboard/prism-copy-to-clipboard.min.js'
  },
  hls: {
    jsdelivr: '/hls.js@1.6.15/dist/hls.min.js',
    cdnjs: '/hls.js/1.6.15/hls.min.js',
    local: '/hls.min.js'
  },
  dash: {
    jsdelivr: '/dashjs@4.7.4/dist/dash.all.min.js',
    cdnjs: '/dashjs/4.7.4/dash.all.min.js',
    local: '/dash.all.min.js'
  }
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
  /* 兼容旧配置：原 cdn（npmmirror + BootCDN）迁移到统一的 jsDelivr */
  if (v === 'cdn') return 'jsdelivr';
  return SOURCES.indexOf(v) !== -1 ? v : 'jsdelivr';
}

function normalizeFlavor(value) {
  const v = String(value == null ? '' : value).trim();
  return FLAVORS.indexOf(v) !== -1 ? v : 'jsdelivr';
}

function libUrl(key) {
  const item = LIBS[key];
  if (!item) return '';
  const source = normalizeSource(opt('libSource', 'jsdelivr'));
  if (source === 'local') return LOCAL_BASE + item.local;
  const flavor = source === 'cdnjs' ? 'cdnjs' : (source === 'custom' ? normalizeFlavor(opt('libCdnFlavor', 'jsdelivr')) : 'jsdelivr');
  const root = source === 'custom'
    ? normalizeBase(opt('libCdnBase', ''), CDN_DEFAULTS[flavor])
    : CDN_DEFAULTS[flavor];
  return root + item[flavor];
}

/* 供 app.min.js 按需加载 hls.js / dash.js 使用 */
function libUrls() {
  return { hls: libUrl('hls'), dash: libUrl('dash') };
}

module.exports = {
  CDN_DEFAULTS,
  FLAVORS,
  LOCAL_BASE,
  SOURCES,
  LIBS,
  normalizeBase,
  normalizeSource,
  normalizeFlavor,
  libUrl,
  libUrls
};
