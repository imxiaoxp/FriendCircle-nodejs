'use strict';

/* 请求级上下文：让 csrfInput() 等无参视图函数能拿到当前 req/res。
   零依赖，随 build.js 原样打包。 */

const { AsyncLocalStorage } = require('node:async_hooks');

const store = new AsyncLocalStorage();

function run(req, res, fn) {
  return store.run({ req: req, res: res }, fn);
}

function current() {
  return store.getStore() || null;
}

module.exports = {
  run,
  current
};
