'use strict';
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const PORT = 9353;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const OUT = path.join(__dirname, 'shots', 'views');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const jget = async p => (await fetch('http://127.0.0.1:' + PORT + p)).json();

class Page {
  constructor(u) {
    this.ws = new WebSocket(u); this.id = 0; this.pend = new Map();
    this.ready = new Promise(r => { this.ws.onopen = () => r(); });
    this.ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && this.pend.has(m.id)) { this.pend.get(m.id)(m); this.pend.delete(m.id); } };
  }
  async send(m, p) { await this.ready; const id = ++this.id; this.ws.send(JSON.stringify({ id, method: m, params: p || {} })); return new Promise(r => this.pend.set(id, r)); }
  async ev(x) { const r = await this.send('Runtime.evaluate', { expression: x, returnByValue: true, userGesture: true }); return r.result && r.result.result ? r.result.result.value : undefined; }
}

(async () => {
  const child = spawn(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--mute-audio',
    '--remote-debugging-port=' + PORT, '--user-data-dir=' + path.join(__dirname, '.chrome-prof-' + Date.now()),
    '--window-size=1200,1000', 'about:blank'], { stdio: 'ignore' });
  let ok = false;
  for (let i = 0; i < 60; i++) { try { const v = await jget('/json/version'); if (v.webSocketDebuggerUrl) { ok = true; break; } } catch (e) {} await sleep(250); }
  if (!ok) process.exit(1);
  const list = await jget('/json/list');
  const p = new Page(list.filter(t => t.type === 'page')[0].webSocketDebuggerUrl);
  await p.send('Page.enable'); await p.send('Runtime.enable');
  await p.send('Emulation.setDeviceMetricsOverride', { width: 1200, height: 1000, deviceScaleFactor: 1, mobile: false, screenWidth: 1200, screenHeight: 1000 });
  await p.send('Page.navigate', { url: 'http://127.0.0.1:7860/_icons.html' });
  await sleep(1500);
  const broken = await p.ev('[...document.images].filter(i => !i.complete || i.naturalWidth === 0).map(i => i.src)');
  console.log('broken images:', JSON.stringify(broken));
  console.log('height:', await p.ev('document.documentElement.scrollHeight'));
  const r = await p.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
  fs.writeFileSync(path.join(OUT, 'icons_sheet.png'), Buffer.from(r.result.data, 'base64'));
  child.kill(); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
