'use strict';

/**
 * FriendCircle 动态版 —— 零依赖 Node.js 服务入口
 * 业务模块位于 src/，构建时由 tools/build.js 打包为单文件 dist/server.js。
 */

const http = require('node:http');
const { PORT, DATA_DB } = require('./src/config');
const { bootStorage, getStorage, getStorageNote } = require('./src/storage');
const { syncEnvPassword } = require('./src/state');
const { handleRequest } = require('./src/router');

const server = http.createServer(handleRequest);

bootStorage()
  .then(function () {
    syncEnvPassword();
  })
  .catch(function (e) {
    console.error('持久化初始化失败:', e && e.message ? e.message : e);
  })
  .then(function () {
    server.listen(PORT, '0.0.0.0', function () {
      console.log('FriendCircle node app listening on ' + PORT);
      const st = getStorage() || { type: 'sqlite' };
      if (st.type === 'sqlite') {
        console.log('storage: 本地 SQLite (' + DATA_DB + ')');
      } else {
        const target = [st.host || st.url || '', st.port ? ':' + st.port : '', st.database ? '/' + st.database : ''].join('');
        console.log('storage: ' + st.type + (target ? ' (' + target + ')' : ''));
      }
      const note = getStorageNote();
      if (note) console.log('storage status: ' + note);
    });
  });
