'use strict';
/* 生成 15 个主题配图（统一风格 SVG 卡片）
   以后要换插画：把同名文件替换成 240x240 的 SVG/PNG 即可，代码不用改。 */

const fs = require('fs');
const path = require('path');

const OUT = path.join(__dirname, '..', 'public', 'assets', 'icons');
fs.mkdirSync(OUT, { recursive: true });

const T = [
  ['turn', '🔄', '#E8F0F8', '#C9DCEE'],
  ['wait', '⏳', '#F1EEF8', '#D8D0EC'],
  ['join', '🙋', '#FFF3D6', '#F3DFA8'],
  ['sorry', '🤝', '#FDE8E4', '#F5CDC4'],
  ['thanks', '🌟', '#FFF7DC', '#EFE0A8'],
  ['interrupt', '🤫', '#EAF3EC', '#CBE2CF'],
  ['share', '🍎', '#FDEBE4', '#F5D2C2'],
  ['quiet', '🔉', '#E8F1F5', '#C7DDE7'],
  ['listen', '👂', '#EEF2FA', '#D2DCEE'],
  ['need', '💬', '#EDF5F0', '#CEE4D6'],
  ['refuse', '✋', '#FBE9ED', '#EFCAD3'],
  ['comfort', '🫂', '#F6EDF7', '#E2CFE6'],
  ['queue', '🚶', '#EFF3F7', '#D3DDE8'],
  ['greet', '👋', '#FFF4E2', '#F2DDBB'],
  ['help', '🆘', '#FDEFE7', '#F2D3C1']
];

function svg(id, emoji, bg1, bg2) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240" width="240" height="240" role="img">
  <defs>
    <linearGradient id="g-${id}" x1="0" y1="0" x2="0.6" y2="1">
      <stop offset="0%" stop-color="${bg1}"/>
      <stop offset="100%" stop-color="${bg2}"/>
    </linearGradient>
    <filter id="s-${id}" x="-20%" y="-20%" width="140%" height="140%">
      <feDropShadow dx="0" dy="4" stdDeviation="6" flood-color="#102030" flood-opacity="0.10"/>
    </filter>
  </defs>
  <rect x="12" y="12" width="216" height="216" rx="56" fill="url(#g-${id})"/>
  <circle cx="120" cy="120" r="74" fill="#FFFFFF" opacity="0.72" filter="url(#s-${id})"/>
  <text x="120" y="120" font-size="104" text-anchor="middle" dominant-baseline="central"
        font-family="Segoe UI Emoji, Apple Color Emoji, Noto Color Emoji, sans-serif">${emoji}</text>
</svg>
`;
}

T.forEach(([id, emoji, c1, c2]) => {
  fs.writeFileSync(path.join(OUT, id + '.svg'), svg(id, emoji, c1, c2), 'utf8');
});

/* 站点图标 */
const fav = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64">
  <rect width="64" height="64" rx="16" fill="#FFC94D"/>
  <circle cx="24" cy="27" r="4" fill="#3A2C00"/>
  <circle cx="40" cy="27" r="4" fill="#3A2C00"/>
  <path d="M22 40c4 5 16 5 20 0" fill="none" stroke="#3A2C00" stroke-width="4" stroke-linecap="round"/>
</svg>
`;
fs.writeFileSync(path.join(__dirname, '..', 'public', 'favicon.svg'), fav, 'utf8');

/* 给替换插画的人看的说明 */
fs.writeFileSync(path.join(OUT, 'README.md'),
  '# 主题配图\n\n每个主题一张 240×240 的 SVG。\n\n要换成手绘/矢量插画时：\n\n1. 文件名保持不变（如 `join.svg`），直接覆盖\n2. 画面尺寸建议 240×240，边距留 12，圆角 56，和现有风格一致\n3. 也可以是 PNG，把 `content.js` 里的路径后缀改成 `.png`\n\n代码读取的是 `public/assets/icons/<主题id>.svg`，不需要改逻辑。\n', 'utf8');

console.log('icons:', T.length);
