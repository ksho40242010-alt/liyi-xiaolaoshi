'use strict';
/* 佈局溢出檢查：三種視口 */
const { spawn } = require('child_process');
const path = require('path');
const PORT = 9341;
const BASE = 'http://127.0.0.1:7860';
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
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
    const r = await this.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: false, userGesture: true });
    return r.result && r.result.result ? r.result.result.value : undefined;
  }
}

(async () => {
  const child = spawn(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--mute-audio',
    '--remote-debugging-port=' + PORT, '--user-data-dir=' + path.join(__dirname, '.chrome-prof-' + Date.now()),
    '--window-size=1440,940', 'about:blank'], { stdio: 'ignore' });
  let ok = false;
  for (let i = 0; i < 60; i++) { try { const v = await jget('/json/version'); if (v.webSocketDebuggerUrl) { ok = true; break; } } catch (e) {} await sleep(250); }
  if (!ok) { console.log('chrome not ready'); process.exit(1); }
  const list = await jget('/json/list');
  const p = new Page(list.filter(t => t.type === 'page')[0].webSocketDebuggerUrl);
  await p.send('Page.enable'); await p.send('Runtime.enable');

  for (const [w, h, m, d] of [[1440, 940, false, 1], [1024, 768, false, 1], [820, 1180, false, 1], [390, 844, true, 2], [360, 740, true, 2]]) {
    await p.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: d, mobile: m, screenWidth: w, screenHeight: h });
    await p.send('Page.navigate', { url: BASE + '/' });
    await sleep(1400);
    await p.ev(`(() => { try { localStorage.setItem('liyi.onboard','1'); } catch(e){} 
      const o = document.getElementById('onboard'); if (o && !o.hidden) { const b = document.getElementById('onboardOk'); if (b) b.click(); } return 1; })()`);
    await sleep(300);
    const info = await p.ev(`(() => {
      const de = document.documentElement;
      const over = [];
      document.querySelectorAll('#view-home *').forEach(el => {
        const r = el.getBoundingClientRect();
        if (r.width && (r.right > window.innerWidth + 1 || r.left < -1)) over.push(el.className || el.tagName);
      });
      const hero = document.querySelector('.hero').getBoundingClientRect();
      const art = document.querySelector('.hero-art').getBoundingClientRect();
      const pol = [...document.querySelectorAll('.polaroid')].map(e => { const r = e.getBoundingClientRect(); return Math.round(r.left) + ',' + Math.round(r.top) + ' ' + Math.round(r.width); });
      return { sw: de.scrollWidth, iw: window.innerWidth, sh: de.scrollHeight, over: over.slice(0, 6), heroH: Math.round(hero.height), artH: Math.round(art.height), pol };
    })()`);
    console.log(w + 'x' + h, JSON.stringify(info));
  }
  child.kill(); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
