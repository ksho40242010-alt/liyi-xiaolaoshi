'use strict';
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const PORT = 9355;
const BASE = process.env.BASE || 'http://127.0.0.1:7860';
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const OUT = path.join(__dirname, 'shots', 'views');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const jget = async p => (await fetch('http://127.0.0.1:' + PORT + p)).json();
const errors = [];

class Page {
  constructor(u) {
    this.ws = new WebSocket(u); this.id = 0; this.pend = new Map();
    this.ready = new Promise(r => { this.ws.onopen = () => r(); });
    this.ws.onmessage = e => {
      const m = JSON.parse(e.data);
      if (m.method === 'Runtime.exceptionThrown') { const d = m.params.exceptionDetails; errors.push('EX: ' + ((d.exception && d.exception.description) || d.text)); }
      if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push('CON: ' + m.params.args.map(a => a.value || a.description || '').join(' '));
      if (m.id && this.pend.has(m.id)) { this.pend.get(m.id)(m); this.pend.delete(m.id); }
    };
  }
  async send(m, p) { await this.ready; const id = ++this.id; this.ws.send(JSON.stringify({ id, method: m, params: p || {} })); return new Promise(r => this.pend.set(id, r)); }
  async ev(x, aw) {
    const r = await this.send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: !!aw, userGesture: true });
    if (r.result && r.result.exceptionDetails) errors.push('EVAL: ' + JSON.stringify(r.result.exceptionDetails).slice(0, 180));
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

  await p.send('Page.navigate', { url: BASE + '/?view=chat' });
  await sleep(1800);
  await p.ev(`(() => { try { localStorage.setItem('liyi.onboard','1'); } catch(e){}
    const o=document.getElementById('onboard'); if(o&&!o.hidden){const b=document.getElementById('onboardOk'); if(b)b.click();} return 1; })()`);
  await sleep(400);
  console.log('greeting:', JSON.stringify(await p.ev('(() => { const m=document.querySelectorAll("#freeChatLog .msg.ai .txt"); return m.length?m[0].textContent:""; })()')));

  const ask = async (text, wait) => {
    await p.ev('document.getElementById("freeInput").value=' + JSON.stringify(text));
    await p.ev('document.getElementById("btnFreeSend").click()');
    await sleep(wait);
    return p.ev('(() => { const m=document.querySelectorAll("#freeChatLog .msg.ai .txt"); return m.length?m[m.length-1].textContent:""; })()');
  };

  console.log('Q1 同學搶我的玩具怎麼辦 ->', JSON.stringify(await ask('同學搶我的玩具怎麼辦', 8000)));
  console.log('Q2 我今天很生氣 ->', JSON.stringify(await ask('我今天很生氣', 8000)));
  console.log('Q3 我可以一起玩嗎 ->', JSON.stringify(await ask('我可以一起玩嗎', 8000)));
  await p.shot('chat_free.png');

  console.log('msgs:', await p.ev('document.querySelectorAll("#freeChatLog .msg").length'));
  const dump = await p.ev('[...document.querySelectorAll("#freeChatLog .msg")].map(m => (m.className.indexOf("child") >= 0 ? "[child] " : "[ai] ") + (m.querySelector(".txt") ? m.querySelector(".txt").textContent : ""))');
  fs.writeFileSync('C:\\Users\\lenovo\\.openclaw\\workspace\\tmp\\chat_msgs.json', JSON.stringify(dump, null, 2), 'utf8');
  console.log('errors:', errors.length ? errors.join(' | ') : 'none');
  child.kill(); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
