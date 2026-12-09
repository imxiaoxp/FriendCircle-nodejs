'use strict';

const fs = require('node:fs');
const path = require('node:path');

/* 源码模式（src/config.js）取项目根目录；打包后（dist/server.js）取产物目录 */
const ROOT = path.basename(__dirname) === 'src' ? path.join(__dirname, '..') : __dirname;
const PUBLIC = path.join(ROOT, 'public');
const DATA_DIR = path.join(ROOT, 'data');
const DATA_DB = path.join(DATA_DIR, 'data.db');
const PORT = Number(process.env.PORT || 8000);
const PAGE_SIZE = 4;
const ENV_PASSWORD = process.env.ADMIN_PASSWORD || '';
const BUILD = '2.1.0';
const APP_VER = (() => {
  try { return String(Math.floor(fs.statSync(path.join(PUBLIC, 'app.min.js')).mtimeMs)); } catch (e) { return '1'; }
})();
const STYLE_VER = (() => {
  try { return String(Math.floor(fs.statSync(path.join(PUBLIC, 'style.min.css')).mtimeMs)); } catch (e) { return '1'; }
})();

module.exports = {
  ROOT,
  PUBLIC,
  DATA_DIR,
  DATA_DB,
  PORT,
  PAGE_SIZE,
  ENV_PASSWORD,
  BUILD,
  APP_VER,
  STYLE_VER
};
