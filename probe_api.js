'use strict';
const fs = require('fs');
const out = [];

async function post(path, body) {
  const res = await fetch('http://127.0.0.1:7860' + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  return res.json();
}

(async () => {
  // 1. KB 分數
  for (const q of ['同學搶我的玩具怎麼辦', '我今天很生氣', '我可以一起玩嗎', '我想借鉛筆']) {
    const r = await fetch('http://127.0.0.1:7860/api/kb/ask?limit=2&q=' + encodeURIComponent(q));
    const d = await r.json();
    out.push('Q: ' + q);
    (d.answers || []).forEach(a => out.push('   score=' + a.score + ' | ' + String(a.q || '').slice(0, 20) + ' -> ' + String(a.a || '').slice(0, 60)));
  }

  // 2. rewrite 模式
  const rw = await post('/api/chat', { mode: 'rewrite', childInput: '同學搶我的玩具怎麼辦', kb: '先把手收回來，看着對方說「這是我正在用的，請還給我」。如果對方不聽，就去找老師或大人幫忙，不要動手。' });
  out.push('\nrewrite -> ' + JSON.stringify(rw));

  // 3. free 模式
  const fr = await post('/api/chat', { mode: 'free', childInput: '我今天很生氣' });
  out.push('free -> ' + JSON.stringify(fr));

  fs.writeFileSync('C:\\Users\\lenovo\\.openclaw\\workspace\\tmp\\api_probe.txt', out.join('\n'), 'utf8');
})();
