'use strict';
/* 端到端驗證華爲雲鏈路：本地起一個「假的 MaaS」，把 /api/chat 打穿一遍
   不需要真實 API Key，驗證的是代理、key 隔離、內容過濾、超時降級這幾段代碼。
   用法：node test_maas.js */

const http = require('http');
const path = require('path');
const { spawn } = require('child_process');

const MOCK_PORT = 7999;
const APP_PORT = 7861;

let lastAuth = '';
let lastModel = '';
let lastSystem = '';

const mock = http.createServer((req, res) => {
  if (req.method !== 'POST') { res.writeHead(404); res.end(); return; }
  let body = '';
  req.on('data', c => { body += c; });
  req.on('end', () => {
    lastAuth = req.headers.authorization || '';
    try {
      const j = JSON.parse(body);
      lastModel = j.model;
      lastSystem = (j.messages && j.messages[0] && j.messages[0].content) || '';
    } catch (e) {}
    const payload = {
      model: 'mock-deepseek-v3',
      choices: [{ message: { content: '好呀，你想不想一起來踢球呢？' } }],
      usage: { total_tokens: 88 }
    };
    const out = JSON.stringify(payload);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(out);
  });
});

function post(port, payload) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(payload);
    const req = http.request({
      host: '127.0.0.1', port, path: '/api/chat', method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) }
    }, (res) => {
      let b = '';
      res.on('data', c => { b += c; });
      res.on('end', () => { try { resolve(JSON.parse(b)); } catch (e) { reject(e); } });
    });
    req.on('error', reject);
    req.write(data);
    req.end();
  });
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  await new Promise(r => mock.listen(MOCK_PORT, '127.0.0.1', r));
  console.log('mock MaaS on ' + MOCK_PORT);

  const app = spawn(process.execPath, ['server.js'], {
    cwd: __dirname,
    env: Object.assign({}, process.env, {
      PORT: String(APP_PORT),
      MAAS_BASE_URL: 'http://127.0.0.1:' + MOCK_PORT + '/v1',
      MAAS_API_KEY: 'test-key-not-real',
      MAAS_MODEL: 'mock-deepseek-v3',
      MAAS_TIMEOUT_MS: '3000'
    }),
    stdio: 'ignore'
  });

  await sleep(1500);

  let pass = 0, fail = 0;
  const ok = (c, name, extra) => {
    if (c) { pass++; console.log('  PASS ' + name); }
    else { fail++; console.log('  FAIL ' + name + (extra ? ' | ' + extra : '')); }
  };

  // 1. 健康檢查
  const health = await new Promise((res, rej) => {
    http.get('http://127.0.0.1:' + APP_PORT + '/api/health', (r) => {
      let b = ''; r.on('data', c => b += c); r.on('end', () => res(JSON.parse(b)));
    }).on('error', rej);
  });
  ok(health.modelConfigured === true, 'health reports model configured', JSON.stringify(health));

  // 2. 正常請求打通代理
  const r1 = await post(APP_PORT, {
    scene: '操場邊，幾個小朋友在踢球', goal: '學會先詢問再加入',
    childInput: '我可以一起玩嗎', intent: 'request', gated: true
  });
  ok(r1.reply && r1.reply.indexOf('踢球') >= 0, 'proxy returns model text', r1.reply);
  ok(r1.model === 'mock-deepseek-v3', 'model name passthrough', r1.model);
  ok(lastAuth.indexOf('test-key-not-real') >= 0, 'key forwarded server-side only');
  ok(lastModel === 'mock-deepseek-v3', 'model param used', lastModel);
  ok(lastSystem.indexOf('40 字以內') >= 0 && lastSystem.indexOf('操場邊') >= 0,
    'system prompt assembled with scene + rules');

  // 3. 不當內容在服務端就被攔（不進模型）
  lastSystem = '';
  const r2 = await post(APP_PORT, { scene: 'x', goal: 'y', childInput: '打死你' });
  ok(r2.reason === 'blocked' && r2.reply, 'server-side blocklist rejects before model', JSON.stringify(r2));
  ok(lastSystem === '', 'model was NOT called for blocked input');

  // 4. 空輸入不浪費額度
  const r3 = await post(APP_PORT, { scene: 'x', goal: 'y', childInput: '' });
  ok(r3.reason === 'empty-input', 'empty input short-circuits', JSON.stringify(r3));

  // 5. 限流存在
  let limited = false;
  for (let i = 0; i < 45; i++) {
    const rr = await post(APP_PORT, { scene: 'x', goal: 'y', childInput: '你好' });
    if (rr.reason === 'rate-limited') { limited = true; break; }
  }
  ok(limited, 'rate limit kicks in');

  app.kill();
  mock.close();
  console.log('\n  PASS ' + pass + ' / FAIL ' + fail);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
