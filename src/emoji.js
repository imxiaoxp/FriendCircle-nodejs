'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { PUBLIC } = require('./config');
const { esc } = require('./utils');

let owoMap = null;
function loadOwo() {
  const map = {};
  try {
    const data = JSON.parse(fs.readFileSync(path.join(PUBLIC, 'OwO.json'), 'utf8'));
    Object.keys(data).forEach(function (k) {
      const group = data[k];
      if (!group || !Array.isArray(group.container)) return;
      group.container.forEach(function (item) {
        if (!item || !item.text || !item.icon) return;
        map[item.text] = String(item.icon).replace(/<img\b/i, '<img class="fc-owo-emoji"');
      });
    });
  } catch (e) {}
  return map;
}

function owoReplace(html) {
  if (null === owoMap) owoMap = loadOwo();
  return String(html).replace(/\{:([^:{}\s]{1,100}):\}/g, function (m, code) {
    return owoMap[code] || m;
  });
}

function commentText(text) {
  return owoReplace(esc(text).replace(/\r\n|\r|\n/g, '<br>'));
}

module.exports = {
  owoMap,
  loadOwo,
  owoReplace,
  commentText
};
