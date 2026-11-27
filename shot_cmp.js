'use strict';
/* 與參考圖同尺寸截圖：1672x941 */
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const PORT = 9343;
const BASE = 'http://127.0.0.1:7860';
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const OUT = path.join(__dirname, 'shots', 'skin');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const jget = async p => (await fetch('http://127.0.0.1:' + PORT + p)).json();

class Page {
  constructor(u) {
    this.ws = new WebSocket(u); this.id = 0; this.pend = new Map();
    this.ready = new Promise(r => { this.ws.onopen = () => r(); });
    this.ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && this.pend.has(m.id)) { this.pend.get(m.id)(m); this.pend.delete(m.id); } };
  }
  async send(method, params) {
    await this.ready; const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params: params || {} }));
    return new Promise(r => this.pend.set(id, r));
  }
  async ev(expr) {
    const r = await this.send('Runtime.evaluate', { expression: expr, returnByValue: true, userGesture: true });
    return r.result && r.result.result ? r.result.result.value : undefined;
  }
  async shot(file) {
    const r = await this.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(OUT, file), Buffer.from(r.result.data, 'base64'));
  }
}

(async () => {
  const child = spawn(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--mute-audio',
    '--remote-debugging-port=' + PORT, '--user-data-dir=' + path.join(__dirname, '.chrome-prof-' + Date.now()),
    '--window-size=1672,941', 'about:blank'], { stdio: 'ignore' });
  let ok = false;
  for (let i = 0; i < 60; i++) { try { const v = await jget('/json/version'); if (v.webSocketDebuggerUrl) { ok = true; break; } } catch (e) {} await sleep(250); }
  if (!ok) { console.log('chrome not ready'); process.exit(1); }
  const list = await jget('/json/list');
  const p = new Page(list.filter(t => t.type === 'page')[0].webSocketDebuggerUrl);
  await p.send('Page.enable'); await p.send('Runtime.enable');
  await p.send('Emulation.setDeviceMetricsOverride', { width: 1672, height: 941, deviceScaleFactor: 1, mobile: false, screenWidth: 1672, screenHeight: 941 });
  await p.send('Page.navigate', { url: BASE + '/' });
  await sleep(1600);
  await p.ev(`(() => { try { localStorage.setItem('liyi.onboard','1'); } catch(e){}
    const o = document.getElementById('onboard'); if (o && !o.hidden) { const b = document.getElementById('onboardOk'); if (b) b.click(); } return 1; })()`);
  await sleep(600);
  await p.shot('h_1672.png');
  console.log('scrollHeight', await p.ev('document.documentElement.scrollHeight'));
  child.kill(); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
