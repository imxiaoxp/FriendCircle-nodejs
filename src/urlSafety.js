'use strict';

/* 出站 URL 安全校验：阻止内网/保留地址、凭据、非 http(s) 协议与恶意重定向。
   零依赖，build.js 打包时会把 node: 内置模块原样保留。 */

const dns = require('node:dns');
const net = require('node:net');

const BLOCKED_HOSTS = new Set([
  'localhost',
  'metadata',
  'metadata.google.internal',
  'metadata.google.com',
  'metadata.goog',
  'instance-data',
  'instance-data.ec2.internal',
  '169.254.169.254'
]);

function ipv4Value(ip) {
  const parts = String(ip).split('.');
  if (parts.length !== 4) return -1;
  let n = 0;
  for (let i = 0; i < 4; i += 1) {
    const p = Number(parts[i]);
    if (!Number.isInteger(p) || p < 0 || p > 255) return -1;
    n = n * 256 + p;
  }
  return n;
}

function isBlockedIpv4(ip) {
  const n = ipv4Value(ip);
  if (n < 0) return true;
  const blocked = [
    [0, 0x00ffffff],                 // 0.0.0.0/8
    [0x0a000000, 0x0affffff],        // 10/8
    [0x64400000, 0x644fffff],        // 100.64/10 (CGNAT)
    [0x7f000000, 0x7fffffff],        // 127/8
    [0xa9fe0000, 0xa9feffff],        // 169.254/16 (含云元数据)
    [0xac100000, 0xac1fffff],        // 172.16/12
    [0xc0000000, 0xc00000ff],        // 192.0.0/24
    [0xc0000200, 0xc00002ff],        // 192.0.2/24 (TEST-NET-1)
    [0xc0a80000, 0xc0a8ffff],        // 192.168/16
    [0xc6120000, 0xc613ffff],        // 198.18/15
    [0xc6336400, 0xc63364ff],        // 198.51.100/24
    [0xcb007100, 0xcb0071ff],        // 203.0.113/24
    [0xe0000000, 0xffffffff]         // 224/4 组播及保留
  ];
  return blocked.some(function (range) { return n >= range[0] && n <= range[1]; });
}

function isBlockedIpv6(ip) {
  const s = String(ip).toLowerCase().split('%')[0];
  if (s === '::' || s === '::1') return true;
  /* IPv4 映射/兼容形式：::ffff:127.0.0.1 / ::127.0.0.1 */
  const mapped = /^::(?:ffff:)?(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/.exec(s);
  if (mapped) return isBlockedIpv4(mapped[1]);
  /* Node URL 会把映射地址归一化为十六进制：::ffff:7f00:1 */
  const hexMapped = /^::(?:ffff:)?([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(s);
  if (hexMapped) {
    const hi = parseInt(hexMapped[1], 16);
    const lo = parseInt(hexMapped[2], 16);
    return isBlockedIpv4([(hi >> 8) & 255, hi & 255, (lo >> 8) & 255, lo & 255].join('.'));
  }
  if (/^fc/.test(s) || /^fd/.test(s)) return true;   // fc00::/7 唯一本地
  if (/^fe[89ab]/.test(s)) return true;              // fe80::/10 链路本地
  if (/^ff/.test(s)) return true;                    // ff00::/8 组播
  return false;
}

function isBlockedIp(ip) {
  const kind = net.isIP(ip);
  if (kind === 4) return isBlockedIpv4(ip);
  if (kind === 6) return isBlockedIpv6(ip);
  return true;
}

function lookupHost(host) {
  return new Promise(function (resolve) {
    dns.lookup(host, { all: true }, function (err, addresses) {
      if (err || !Array.isArray(addresses) || !addresses.length) { resolve(null); return; }
      resolve(addresses.map(function (a) { return a.address; }));
    });
  });
}

/* 校验并归一化 URL；返回 URL 对象，失败时抛出可直接展示的错误 */
async function assertPublicUrl(rawUrl, label) {
  const name = label || '链接';
  let u;
  try {
    u = new URL(String(rawUrl == null ? '' : rawUrl).trim());
  } catch (e) {
    throw new Error(name + '格式不正确');
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error(name + '仅支持 http/https');
  if (u.username || u.password) throw new Error(name + '不允许包含账号或密码');

  const host = String(u.hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) throw new Error(name + '缺少主机地址');
  if (BLOCKED_HOSTS.has(host)
    || host === '::1'
    || host.endsWith('.localhost')
    || host.endsWith('.local')
    || host.endsWith('.internal')) {
    throw new Error('不允许访问该主机');
  }

  if (net.isIP(host)) {
    if (isBlockedIp(host)) throw new Error('不允许访问内网或保留地址');
  } else {
    const ips = await lookupHost(host);
    if (!ips) throw new Error('无法解析主机地址');
    if (ips.some(isBlockedIp)) throw new Error('主机解析到内网或保留地址');
  }
  return u;
}

/* 逐跳校验重定向的 fetch：避免 fetch 自动跟随到内网地址 */
async function fetchGuarded(rawUrl, options, maxRedirects, label) {
  let current = await assertPublicUrl(rawUrl, label);
  const limit = Number.isFinite(maxRedirects) ? Math.max(0, maxRedirects) : 5;
  const opts = Object.assign({}, options || {}, { redirect: 'manual' });

  for (let hop = 0; hop <= limit; hop += 1) {
    const r = await fetch(current.toString(), opts);
    const loc = r.headers.get('location');
    if (r.status >= 300 && r.status < 400 && loc) {
      if (hop === limit) throw new Error('重定向次数过多');
      let next;
      try { next = new URL(loc, current); } catch (e) { throw new Error('重定向地址无效'); }
      current = await assertPublicUrl(next.toString(), label);
      continue;
    }
    return r;
  }
  throw new Error('重定向次数过多');
}

module.exports = {
  assertPublicUrl,
  fetchGuarded,
  isBlockedIp
};
