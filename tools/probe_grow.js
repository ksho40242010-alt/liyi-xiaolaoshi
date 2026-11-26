'use strict';
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9335;
const BASE = 'http://127.0.0.1:7860';
const sleep = ms => new Promise(r => setTimeout(r, ms));

class Page {
  constructor(u) {
    this.ws = new WebSocket(u); this.id = 0; this.pend = new Map(); this.errs = [];
    this.ready = new Promise(r => { this.ws.onopen = () => r(); });
    this.ws.onmessage = e => {
      const m = JSON.parse(e.data);
      if (m.method === 'Runtime.exceptionThrown') {
        const d = m.params.exceptionDetails;
        this.errs.push((d.exception && d.exception.description || d.text || '').slice(0, 400));
      }
      if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
        this.errs.push('CONSOLE ' + m.params.args.map(a => a.value || a.description || '').join(' ').slice(0, 300));
      }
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
    if (r.result && r.result.exceptionDetails) {
      const d = r.result.exceptionDetails;
      return 'THROW: ' + (d.exception && d.exception.description || d.text || '').slice(0, 300);
    }
    return r.result && r.result.result ? r.result.result.value : undefined;
  }
}

(async () => {
  const prof = path.join(__dirname, '..', '.grow-probe-profile');
  fs.rmSync(prof, { recursive: true, force: true });
  const ch = spawn(CHROME, ['--headless=new', '--disable-gpu', '--remote-debugging-port=' + PORT,
    '--user-data-dir=' + prof, '--window-size=1400,900', 'about:blank'], { stdio: 'ignore' });
  for (let i = 0; i < 40; i++) {
    try { const v = await (await fetch('http://127.0.0.1:' + PORT + '/json/version')).json(); if (v.webSocketDebuggerUrl) break; } catch (e) {}
    await sleep(250);
  }
  const list = await (await fetch('http://127.0.0.1:' + PORT + '/json/list')).json();
  const p = new Page(list.find(t => t.type === 'page').webSocketDebuggerUrl);
  await p.send('Page.enable'); await p.send('Runtime.enable');
  await p.send('Page.navigate', { url: BASE + '/' });
  await sleep(2500);

  console.log('dismiss onboard:', await p.ev('(() => { const b=document.getElementById("onboardOk"); if(b) b.click(); return true; })()'));
  console.log('Profile exists:', await p.ev('typeof window.Profile'));
  console.log('Plan exists:', await p.ev('typeof window.Plan'));
  console.log('grow section:', await p.ev('!!document.getElementById("view-grow")'));
  console.log('goal chips:', await p.ev('document.querySelectorAll("#pfGoals .chip").length'));
  console.log('click grow tab:', await p.ev('(() => { const t=document.querySelector(\'#tabs .tab[data-view="grow"]\'); if(!t) return "no tab"; t.click(); return document.getElementById("view-grow").hidden ? "still hidden" : "visible"; })()'));
  console.log('pick goals:', await p.ev('(() => { const b=[].slice.call(document.querySelectorAll("#pfGoals .chip"),0,2); b.forEach(x=>x.click()); return document.querySelectorAll("#pfGoals .chip.is-on").length; })()'));
  console.log('save:', await p.ev('(() => { document.getElementById("btnSaveProfile").click(); return document.querySelectorAll("#planList .plan-day").length; })()'));
  console.log('add journal:', await p.ev('(() => { document.getElementById("btnAddJournal").click(); return document.querySelectorAll("#journalList .jr").length; })()'));
  console.log('kpis:', await p.ev('document.querySelectorAll("#reportBox .report-kpi .k").length'));

  console.log('--- page errors ---');
  p.errs.forEach(e => console.log('  ' + e));
  ch.kill();
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
