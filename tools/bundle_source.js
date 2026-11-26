'use strict';
/* 把所有源码拼成一个 Markdown，方便一次性阅读/打印/交作业 */
const fs = require('fs');
const path = require('path');

const FILES = [
  ['server.js', 'js'],
  ['lib/chat-core.js', 'js'],
  ['functiongraph/index.js', 'js'],
  ['public/index.html', 'html'],
  ['public/css/app.css', 'css'],
  ['public/js/content.js', 'js'],
  ['public/js/engine.js', 'js'],
  ['public/js/speech.js', 'js'],
  ['public/js/records.js', 'js'],
  ['public/js/profile.js', 'js'],
  ['public/js/plan.js', 'js'],
  ['public/js/joy.js', 'js'],
  ['public/js/app.js', 'js'],
  ['public/sw.js', 'js'],
  ['public/manifest.webmanifest', 'json'],
  ['tools/gen_icons.js', 'js'],
  ['test_logic.js', 'js'],
  ['test_40.js', 'js'],
  ['test_plan.js', 'js'],
  ['test_maas.js', 'js'],
  ['cdp_shot.js', 'js'],
  ['.env.example', 'ini'],
  ['README.md', 'md']
];

let out = [];
out.push('# 齐做礼仪小老师 · 全部源码');
out.push('');
out.push('生成时间：' + new Date().toLocaleString('zh-CN'));
out.push('');
out.push('项目结构见 README.md。以下按「后端 → 前端 → 工具 → 测试」顺序列出全部文件，可直接复制使用。');
out.push('');

let total = 0;
FILES.forEach(([f, lang]) => {
  const p = path.join(__dirname, '..', f);
  if (!fs.existsSync(p)) { out.push('> 缺少文件：' + f); return; }
  const src = fs.readFileSync(p, 'utf8');
  total += src.length;
  out.push('---');
  out.push('');
  out.push('## ' + f);
  out.push('');
  out.push('```' + lang);
  out.push(src.replace(/\s+$/, ''));
  out.push('```');
  out.push('');
});

out.push('---');
out.push('');
out.push('合计 ' + FILES.length + ' 个文件，约 ' + Math.round(total / 1000) + ' 千字符。');

const dest = path.join(__dirname, '..', '源码合集.md');
fs.writeFileSync(dest, out.join('\n'), 'utf8');
console.log('bundle:', dest, Math.round(fs.statSync(dest).size / 1024) + 'KB');

