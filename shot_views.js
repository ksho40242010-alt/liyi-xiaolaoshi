'use strict';
/* 各頁面截圖：圖卡 / 彈窗 / 情境 / 繪畫 / 成長 / 教師端 / 手機 */
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9347;
const BASE = process.env.BASE || 'http://127.0.0.1:7860';
const OUT = path.join(__dirname, 'shots', 'views');
fs.mkdirSync(OUT, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const jget = async p => (await fetch('http://127.0.0.1:' + PORT + p)).json();
const errors = [];

class Page {
  constructor(u) {
    this.ws = new WebSocket(u); this.id = 0; this.pend = new Map();
    this.ready = new Promise(r => { this.ws.onopen = () => r(); });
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
    await this.ready; const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params: params || {} }));
    return new Promise(r => this.pend.set(id, r));
  }
  async ev(expr, awaitPromise) {
    const r = await this.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: !!awaitPromise, userGesture: true });
    if (r.result && r.result.exceptionDetails) errors.push('EVAL: ' + JSON.stringify(r.result.exceptionDetails).slice(0, 160));
    return r.result && r.result.result ? r.result.result.value : undefined;
  }
  async shot(file) {
    const r = await this.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(OUT, file), Buffer.from(r.result.data, 'base64'));
  }
  async viewport(w, h, mobile, dpr) {
    await this.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: dpr || 1, mobile: !!mobile, screenWidth: w, screenHeight: h });
  }
  async goto(url) { await this.send('Page.navigate', { url }); await sleep(1500); }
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

  const onboardOff = async () => {
    await p.ev(`(() => { try { localStorage.setItem('liyi.onboard','1'); } catch(e){}
      const o = document.getElementById('onboard'); if (o && !o.hidden) { const b = document.getElementById('onboardOk'); if (b) b.click(); }
      return 1; })()`);
    await sleep(300);
  };

  await p.viewport(1440, 940, false, 1);
  await p.goto(BASE + '/?view=cards');
  await onboardOff();
  await sleep(600);
  await p.shot('cards.png');
  console.log('cards', await p.ev('document.querySelectorAll("#cardGrid .card").length'));

  await p.ev('document.querySelectorAll("#cardGrid .card")[2].click()');
  await sleep(700);
  await p.shot('card_modal.png');
  await p.ev('document.getElementById("modalClose").click()');
  await sleep(200);

  await p.ev('document.querySelector(\'#tabs .tab[data-view="story"]\').click()');
  await sleep(600);
  await p.shot('story_picker.png');

  await p.ev('document.querySelectorAll("#scriptGrid .script-card")[0].click()');
  await sleep(700);
  await p.ev('document.getElementById("childInput").value="我可以一起玩嗎？"');
  await p.ev('document.getElementById("btnSend").click()');
  await sleep(900);
  // 再重複一次同一句，驗證新的「換一句」提示
  await p.ev('document.getElementById("childInput").value="我可以一起玩嗎？"');
  await p.ev('document.getElementById("btnSend").click()');
  await sleep(900);
  await p.shot('story_run.png');
  console.log('chat msgs', await p.ev('document.querySelectorAll("#chatLog .msg").length'));

  await p.ev('document.querySelector(\'#tabs .tab[data-view="draw"]\').click()');
  await sleep(700);
  await p.shot('draw.png');

  await p.ev('document.querySelector(\'#tabs .tab[data-view="grow"]\').click()');
  await sleep(800);
  await p.shot('grow.png');

  await p.goto(BASE + '/?role=teacher');
  await sleep(1200);
  await p.shot('teacher.png');

  await p.viewport(390, 844, true, 2);
  await p.goto(BASE + '/?view=cards');
  await onboardOff();
  await sleep(700);
  await p.shot('cards_phone.png');
  await p.ev('document.querySelectorAll("#cardGrid .card")[0].click()');
  await sleep(700);
  await p.shot('card_modal_phone.png');

  await p.goto(BASE + '/?view=story');
  await sleep(700);
  await p.ev('document.querySelectorAll("#scriptGrid .script-card")[0].click()');
  await sleep(600);
  await p.shot('story_phone.png');

  console.log('console errors:', errors.length ? errors.join(' | ') : 'none');
  child.kill();
  process.exit(0);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
