'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { PUBLIC } = require('./config');
const { send } = require('./http');

const MIME = {
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.map': 'application/json; charset=utf-8'
};

const ROOT_FILES = ['/style.min.css', '/app.min.js', '/OwO.json'];

function serveStatic(req, res, pathname) {
  let rel = null;
  if (ROOT_FILES.indexOf(pathname) !== -1) rel = pathname.slice(1);
  else if (pathname.indexOf('/assets/') === 0) rel = pathname.slice(1);
  else if (pathname.indexOf('/img/') === 0) rel = pathname.slice(1);
  if (!rel) return false;

  const file = path.normalize(path.join(PUBLIC, rel));
  const relFile = path.relative(PUBLIC, file);
  if (!relFile || relFile === '..' || relFile.startsWith('..' + path.sep) || path.isAbsolute(relFile)) {
    send(res, 403, 'Forbidden'); return true;
  }
  fs.readFile(file, function (err, buf) {
    if (err) { send(res, 404, 'Not Found'); return; }
    const ext = path.extname(file).toLowerCase();
    const etag = '"' + crypto.createHash('sha1').update(buf).digest('hex').slice(0, 24) + '"';
    const headers = {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': 'public, max-age=86400',
      'ETag': etag
    };
    if (req && req.headers && req.headers['if-none-match'] === etag) {
      res.writeHead(304, { 'ETag': etag, 'Cache-Control': headers['Cache-Control'] });
      res.end();
      return;
    }
    send(res, 200, buf, headers);
  });
  return true;
}

module.exports = {
  MIME,
  ROOT_FILES,
  serveStatic
};
