'use strict';
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const PORT = 9351;
const BASE = 'http://127.0.0.1:7860';
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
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
      if (m.method === 'Runtime.exceptionThrown') { const d = m.params.exceptionDetails; errors.push('EXCEPTION: ' + ((d.exception && d.exception.description) || d.text)); }
      if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push('CONSOLE: ' + m.params.args.map(a => a.value || a.description || '').join(' '));
      if (m.id && this.pend.has(m.id)) { this.pend.get(m.id)(m); this.pend.delete(m.id); }
    };
  }
  async send(m, p) { await this.ready; const id = ++this.id; this.ws.send(JSON.stringify({ id, method: m, params: p || {} })); return new Promise(r => this.pend.set(id, r)); }
  async ev(x, aw) {
    const r = await this.send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: !!aw, userGesture: true });
    if (r.result && r.result.exceptionDetails) errors.push('EVAL: ' + JSON.stringify(r.result.exceptionDetails).slice(0, 200));
    return r.result && r.result.result ? r.result.result.value : undefined;
  }
  async shot(f) { const r = await this.send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(OUT, f), Buffer.from(r.result.data, 'base64')); }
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
  await p.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 940, deviceScaleFactor: 1, mobile: false, screenWidth: 1440, screenHeight: 940 });

  await p.send('Page.navigate', { url: BASE + '/?view=story' });
  await sleep(1500);
  await p.ev(`(() => { try { localStorage.setItem('liyi.onboard','1'); } catch(e){}
    const o=document.getElementById('onboard'); if(o&&!o.hidden){const b=document.getElementById('onboardOk'); if(b)b.click();} return 1; })()`);
  await sleep(300);

  // 監聽朗讀呼叫
  await p.ev(`(() => { window.__spk = []; const o = window.speechSynthesis.speak.bind(window.speechSynthesis);
    window.speechSynthesis.speak = (u) => { window.__spk.push(u.text); try { o(u); } catch(e){} if (u.onend) setTimeout(() => { try { u.onend(); } catch(e){} }, 30); }; return 1; })()`);

  await p.ev('document.querySelectorAll("#scriptGrid .script-card")[0].click()');
  await sleep(900);
  console.log('spoken on start:', JSON.stringify(await p.ev('window.__spk.slice(0,4)')));
  console.log('progress:', await p.ev('document.getElementById("runProgress").textContent'));

  // 非標準但正向的一句
  await p.ev('document.getElementById("childInput").value="謝謝你告訴我"');
  await p.ev('document.getElementById("btnSend").click()');
  await sleep(1400);
  console.log('after soft line ->', await p.ev('document.getElementById("runProgress").textContent'));
  console.log('spoken last:', JSON.stringify(await p.ev('window.__spk.slice(-4)')));
  await p.shot('story_soft.png');

  // 原句重複（第 2 環節再說一次第 1 句）
  await p.ev('document.getElementById("childInput").value="謝謝你告訴我"');
  await p.ev('document.getElementById("btnSend").click()');
  await sleep(1200);
  const last = await p.ev('(() => { const m = document.querySelectorAll("#chatLog .msg.ai .txt"); return m.length ? m[m.length-1].textContent : ""; })()');
  console.log('repeat reply:', JSON.stringify(last));
  console.log('progress after repeat:', await p.ev('document.getElementById("runProgress").textContent'));

  // 提示按鈕
  await p.ev('document.getElementById("btnReadStage").click()');
  await sleep(600);
  console.log('spoken after hint btn:', JSON.stringify(await p.ev('window.__spk.slice(-3)')));

  // 手機版 run head
  await p.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true, screenWidth: 390, screenHeight: 844 });
  await p.send('Page.navigate', { url: BASE + '/?view=story' });
  await sleep(1400);
  await p.ev(`(() => { try { localStorage.setItem('liyi.onboard','1'); } catch(e){} const o=document.getElementById('onboard'); if(o&&!o.hidden){const b=document.getElementById('onboardOk'); if(b)b.click();} return 1; })()`);
  await p.ev('document.querySelectorAll("#scriptGrid .script-card")[0].click()');
  await sleep(800);
  console.log('mobile overflow:', await p.ev('document.documentElement.scrollWidth + "/" + window.innerWidth'));
  console.log('run-head h:', await p.ev('Math.round(document.querySelector(".run-head").getBoundingClientRect().height)'));
  await p.shot('story_run_phone.png');

  console.log('errors:', errors.length ? errors.join(' | ') : 'none');
  child.kill(); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
