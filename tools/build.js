'use strict';

/* 零依赖打包：把 server.js 与 src/ 下的相对 require 合并为单文件 dist/server.js */

const fs = require('node:fs');
const path = require('node:path');
const { buildPublic } = require('./minify');

const ROOT = path.join(__dirname, '..');
const ENTRY = path.join(ROOT, 'server.js');
const OUT = path.join(ROOT, 'dist', 'server.js');

const modules = new Map();
const maps = new Map();

function resolveModule(fromFile, spec) {
  const base = path.resolve(path.dirname(fromFile), spec);
  const candidates = [base, base + '.js', path.join(base, 'index.js')];
  for (let i = 0; i < candidates.length; i += 1) {
    try {
      if (fs.statSync(candidates[i]).isFile()) return candidates[i];
    } catch (e) { /* 继续尝试 */ }
  }
  throw new Error('无法解析模块 ' + spec + '（来自 ' + path.relative(ROOT, fromFile) + '）');
}

function moduleId(file) {
  return path.relative(ROOT, file).split(path.sep).join('/');
}

function collect(file) {
  const id = moduleId(file);
  if (modules.has(id)) return;
  const code = fs.readFileSync(file, 'utf8');
  modules.set(id, code);
  const map = {};
  const re = /require\(\s*['"]([^'"]+)['"]\s*\)/g;
  let m;
  while ((m = re.exec(code)) !== null) {
    const spec = m[1];
    if (spec.charAt(0) !== '.') continue;
    const target = resolveModule(file, spec);
    map[spec] = moduleId(target);
    collect(target);
  }
  maps.set(id, map);
}

collect(ENTRY);

const chunks = [];
chunks.push("'use strict';");
chunks.push('/* 由 tools/build.js 打包生成，请勿直接修改 */');
chunks.push('(function () {');
chunks.push('const __modules = {');
Array.from(modules.keys()).forEach(function (id, i, arr) {
  chunks.push(JSON.stringify(id) + ': function (module, exports, require) {');
  chunks.push(modules.get(id));
  chunks.push('}' + (i < arr.length - 1 ? ',' : ''));
});
chunks.push('};');
chunks.push('const __maps = ' + JSON.stringify(Object.fromEntries(maps)) + ';');
chunks.push('const __cache = {};');
chunks.push('function __load(id) {');
chunks.push('  if (__cache[id]) return __cache[id].exports;');
chunks.push('  const module = { exports: {} };');
chunks.push('  __cache[id] = module;');
chunks.push('  const map = __maps[id] || {};');
chunks.push('  __modules[id](module, module.exports, function (spec) {');
chunks.push('    if (spec.charAt(0) === "." && map[spec]) return __load(map[spec]);');
chunks.push('    return require(spec);');
chunks.push('  });');
chunks.push('  return module.exports;');
chunks.push('}');
chunks.push('__load(' + JSON.stringify(moduleId(ENTRY)) + ');');
chunks.push('})();');

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, chunks.join('\n'), 'utf8');
console.log('built ' + path.relative(ROOT, OUT) + ' (' + modules.size + ' modules, ' + fs.statSync(OUT).size + ' bytes)');
buildPublic(ROOT).forEach(function (line) { console.log('minified ' + line); });
