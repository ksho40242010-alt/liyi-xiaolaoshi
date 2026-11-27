'use strict';
const { spawn } = require('child_process');
const path = require('path');
const PORT = 9349;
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
  async send(m, p) { await this.ready; const id = ++this.id; this.ws.send(JSON.stringify({ id, method: m, params: p || {} })); return new Promise(r => this.pend.set(id, r)); }
  async ev(x) { const r = await this.send('Runtime.evaluate', { expression: x, returnByValue: true, userGesture: true }); return r.result && r.result.result ? r.result.result.value : undefined; }
}

(async () => {
  const child = spawn(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--mute-audio',
    '--remote-debugging-port=' + PORT, '--user-data-dir=' + path.join(__dirname, '.chrome-prof-' + Date.now()),
    '--window-size=1440,940', 'about:blank'], { stdio: 'ignore' });
  let ok = false;
  for (let i = 0; i < 60; i++) { try { const v = await jget('/json/version'); if (v.webSocketDebuggerUrl) { ok = true; break; } } catch (e) {} await sleep(250); }
  if (!ok) process.exit(1);
  const list = await jget('/json/list');
  const p = new Page(list.filter(t => t.type === 'page')[0].webSocketDebuggerUrl);
  await p.send('Page.enable'); await p.send('Runtime.enable');

  for (const [w, h, m, d] of [[1440, 940, false, 1], [820, 1180, false, 1], [390, 844, true, 2], [360, 740, true, 2]]) {
    await p.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: d, mobile: m, screenWidth: w, screenHeight: h });
    await p.send('Page.navigate', { url: BASE + '/?view=cards' });
    await sleep(1400);
    await p.ev(`(() => { try { localStorage.setItem('liyi.onboard','1'); } catch(e){} 
      const o=document.getElementById('onboard'); if(o&&!o.hidden){const b=document.getElementById('onboardOk'); if(b)b.click();} return 1; })()`);
    await sleep(300);
    const res = [];
    for (const v of ['home', 'cards', 'story', 'draw', 'grow']) {
      await p.ev(`document.querySelector('#tabs .tab[data-view="${v}"]').click()`);
      await sleep(400);
      const r = await p.ev(`(() => {
        const de = document.documentElement;
        const over = [];
        const sec = document.getElementById('view-${v}');
        if (sec) sec.querySelectorAll('*').forEach(el => {
          const b = el.getBoundingClientRect();
          if (b.width && (b.right > window.innerWidth + 1.5)) over.push(el.className || el.tagName);
        });
        const card = sec && sec.querySelector('.card');
        return { sw: de.scrollWidth, iw: window.innerWidth, over: over.slice(0, 3), cardH: card ? Math.round(card.getBoundingClientRect().height) : 0 };
      })()`);
      res.push(v + ':' + JSON.stringify(r));
    }
    console.log(w + 'x' + h, res.join(' | '));
  }
  child.kill(); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
