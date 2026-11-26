'use strict';
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9334;
const BASE = 'http://127.0.0.1:7860';
const sleep = ms => new Promise(r => setTimeout(r, ms));

class Page {
  constructor(u) {
    this.ws = new WebSocket(u); this.id = 0; this.pend = new Map();
    this.ready = new Promise(r => { this.ws.onopen = () => r(); });
    this.ws.onmessage = e => {
      const m = JSON.parse(e.data);
      if (m.id && this.pend.has(m.id)) { this.pend.get(m.id)(m); this.pend.delete(m.id); }
    };
  }
  async send(method, params) {
    await this.ready; const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params: params || {} }));
    return new Promise(r => this.pend.set(id, r));
  }
  async ev(expr, awaitP) {
    const r = await this.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: !!awaitP, userGesture: true });
    if (r.result && r.result.exceptionDetails) return 'ERR:' + JSON.stringify(r.result.exceptionDetails).slice(0, 150);
    return r.result && r.result.result ? r.result.result.value : undefined;
  }
}

(async () => {
  const prof = path.join(__dirname, '.probe-profile');
  fs.rmSync(prof, { recursive: true, force: true });
  const ch = spawn(CHROME, ['--headless=new', '--disable-gpu', '--remote-debugging-port=' + PORT,
    '--user-data-dir=' + prof, '--window-size=1280,900', 'about:blank'], { stdio: 'ignore' });

  for (let i = 0; i < 40; i++) {
    try { const v = await (await fetch('http://127.0.0.1:' + PORT + '/json/version')).json(); if (v.webSocketDebuggerUrl) break; } catch (e) {}
    await sleep(250);
  }
  const list = await (await fetch('http://127.0.0.1:' + PORT + '/json/list')).json();
  const p = new Page(list.find(t => t.type === 'page').webSocketDebuggerUrl);
  await p.send('Page.enable'); await p.send('Runtime.enable');

  await p.send('Page.navigate', { url: BASE + '/' });
  await sleep(4000);
  console.log('controller:', await p.ev('!!navigator.serviceWorker.controller'));
  console.log('cache names:', await p.ev('caches.keys()', true));
  console.log('cache entries:', await p.ev("caches.keys().then(async ks => { const out = {}; for (const k of ks) { const c = await caches.open(k); out[k] = (await c.keys()).length; } return JSON.stringify(out); })", true));
  console.log('icon in cache:', await p.ev("caches.match('assets/icons/join.svg').then(r => r ? r.status : 'MISS')", true));
  console.log('img ok now:', await p.ev("[...document.querySelectorAll('#cardGrid img')].filter(i => i.complete && i.naturalWidth > 0).length"));
  console.log('img total:', await p.ev('document.querySelectorAll("#cardGrid img").length'));

  // 离线再试
  await p.send('Network.enable');
  await p.send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
  await p.send('Page.navigate', { url: BASE + '/' });
  await sleep(3000);
  console.log('offline cards:', await p.ev('document.querySelectorAll("#cardGrid .card").length'));
  console.log('offline icons:', await p.ev("[...document.querySelectorAll('#cardGrid img')].filter(i => i.complete && i.naturalWidth > 0).length"));
  console.log('offline img srcs sample:', await p.ev("[...document.querySelectorAll('#cardGrid img')].slice(0,3).map(i=>i.src.split('/').pop()+':'+i.complete+':'+i.naturalWidth).join(',')"));

  ch.kill();
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
