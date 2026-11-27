'use strict';
/* 擐??賢???+ ?飛瑼Ｘ */
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9339;
const BASE = 'http://127.0.0.1:7860';
const OUT = path.join(__dirname, 'shots', 'skin');
fs.mkdirSync(OUT, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const jget = async p => (await fetch('http://127.0.0.1:' + PORT + p)).json();
const errors = [];

class Page {
  constructor(url) {
    this.ws = new WebSocket(url); this.id = 0; this.pend = new Map();
    this.ready = new Promise(res => { this.ws.onopen = () => res(); });
    this.ws.onmessage = e => {
      const m = JSON.parse(e.data);
      if (m.method === 'Runtime.exceptionThrown') {
        const d = m.params.exceptionDetails;
        errors.push('EXCEPTION: ' + ((d.exception && d.exception.description) || d.text));
      }
      if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
        errors.push('CONSOLE: ' + m.params.args.map(a => a.value || a.description || '').join(' '));
      }
      if (m.id && this.pend.has(m.id)) { this.pend.get(m.id)(m); this.pend.delete(m.id); }
    };
  }
  async send(method, params) {
    await this.ready;
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params: params || {} }));
    return new Promise(res => this.pend.set(id, res));
  }
  async ev(expr, awaitPromise) {
    const r = await this.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: !!awaitPromise, userGesture: true });
    if (r.result && r.result.exceptionDetails) errors.push('EVAL: ' + JSON.stringify(r.result.exceptionDetails).slice(0, 200));
    return r.result && r.result.result ? r.result.result.value : undefined;
  }
  async shot(file) {
    const r = await this.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(OUT, file), Buffer.from(r.result.data, 'base64'));
  }
  async viewport(w, h, mobile, dpr) {
    await this.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: dpr || 1, mobile: !!mobile, screenWidth: w, screenHeight: h });
  }
  async goto(url) { await this.send('Page.navigate', { url }); await sleep(1400); }
}

(async () => {
  const userDir = path.join(__dirname, '.chrome-prof-' + Date.now());
  const child = spawn(CHROME, [
    '--headless=new', '--disable-gpu', '--hide-scrollbars', '--mute-audio',
    '--remote-debugging-port=' + PORT, '--user-data-dir=' + userDir,
    '--window-size=1440,940', 'about:blank'
  ], { stdio: 'ignore' });

  let ok = false;
  for (let i = 0; i < 60; i++) {
    try { const v = await jget('/json/version'); if (v.webSocketDebuggerUrl) { ok = true; break; } } catch (e) {}
    await sleep(250);
  }
  if (!ok) { console.log('chrome not ready'); process.exit(1); }
  const list = await jget('/json/list');
  const p = new Page(list.filter(t => t.type === 'page')[0].webSocketDebuggerUrl);
  await p.send('Page.enable');
  await p.send('Runtime.enable');

  const clearOnboard = async () => {
    await p.ev(`(() => { try { localStorage.setItem('liyi.onboard','1'); } catch(e){}
      const o = document.getElementById('onboard'); if (o && !o.hidden) { const b = document.getElementById('onboardOk'); if (b) b.click(); }
      return true; })()`);
    await sleep(300);
  };

  // 獢擐?
  await p.viewport(1440, 940, false, 1);
  await p.goto(BASE + '/');
  await clearOnboard();
  await sleep(600);
  console.log('default view:', await p.ev('(document.querySelector("#view-home")||{}).hidden === false'));
  await p.shot('h_desktop.png');

  console.log('hero h1:', await p.ev('document.querySelector("#view-home h1").innerText.replace(/\\n/g," | ")'));
  console.log('entries:', await p.ev('document.querySelectorAll(".entry").length'));
  console.log('tabs:', await p.ev('[...document.querySelectorAll("#tabs .tab")].map(t=>t.textContent).join("/")'));

  // 暺洵銝撘萄??
  await p.ev('document.querySelectorAll(".entry")[1].click()');
  await sleep(500);
  console.log('after entry click -> story visible:', await p.ev('!document.getElementById("view-story").hidden'));
  await p.shot('h_after_entry.png');

  // ????  await p.ev('document.querySelector(\'#tabs .tab[data-view="cards"]\').click()');
  await sleep(400);
  await p.shot('h_cards.png');

  // 撟單
  await p.viewport(820, 1180, false, 1);
  await p.goto(BASE + '/');
  await clearOnboard();
  await sleep(500);
  await p.shot('h_tablet.png');

  // ??
  await p.viewport(390, 844, true, 2);
  await p.goto(BASE + '/');
  await clearOnboard();
  await sleep(500);
  await p.shot('h_phone.png');
  console.log('phone tabs cols:', await p.ev('getComputedStyle(document.getElementById("tabs")).gridTemplateColumns'));

  console.log('console errors:', errors.length ? errors.join(' | ') : 'none');
  child.kill();
  process.exit(0);
})().catch(e => { console.error('FATAL', e); process.exit(1); });

