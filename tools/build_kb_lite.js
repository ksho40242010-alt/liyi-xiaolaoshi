'use strict';
/* 把 data/kb.json + tools/kb-lite.tmpl.js 打包成 public/js/kb-lite.js
   用途：PWA 完全离线（连本机服务器都没有）时，小老师仍然能回答常见问题。
   用法：node tools/build_kb_lite.js  （改了 kb.json 之后要重跑） */

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'data', 'kb.json');
const TMPL = path.join(__dirname, 'kb-lite.tmpl.js');
const OUT = path.join(ROOT, 'public', 'js', 'kb-lite.js');

const rows = JSON.parse(fs.readFileSync(SRC, 'utf8'))
  .filter((r) => (r.q || '').trim() && (r.a || '').trim())
  .map((r) => [r.topic || '', r.q.trim(), r.a.trim(), r.k || r.keywords || '']);

const json = JSON.stringify(rows);
const tmpl = fs.readFileSync(TMPL, 'utf8');
if (tmpl.indexOf('__ROWS__') < 0) throw new Error('template placeholder missing');
fs.writeFileSync(OUT, tmpl.replace('__ROWS__', json), 'utf8');
console.log('written', OUT, 'entries', rows.length);
