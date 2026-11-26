'use strict';
/* 用 CDP 驱动无头 Chrome：截图 + 抓控制台错误 + 模拟交互 */
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9333;
const BASE = 'http://127.0.0.1:7860';
const OUT = path.join(__dirname, 'shots');
fs.mkdirSync(OUT, { recursive: true });

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const jget = async (p) => (await fetch('http://127.0.0.1:' + PORT + p)).json();

const errors = [];

class Page {
  constructor(url) {
    this.ws = new WebSocket(url);
    this.id = 0;
    this.pend = new Map();
    this.ready = new Promise(res => { this.ws.onopen = () => res(); });
    this.ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.method === 'Runtime.exceptionThrown') {
        const d = m.params.exceptionDetails;
        errors.push('EXCEPTION: ' + (d.exception && d.exception.description || d.text));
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
    const r = await this.send('Runtime.evaluate', {
      expression: expr, returnByValue: true, awaitPromise: !!awaitPromise, userGesture: true
    });
    if (r.result && r.result.exceptionDetails) {
      errors.push('EVAL: ' + JSON.stringify(r.result.exceptionDetails).slice(0, 200));
    }
    return r.result && r.result.result ? r.result.result.value : undefined;
  }
  async shot(file) {
    const r = await this.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(OUT, file), Buffer.from(r.result.data, 'base64'));
  }
  async goto(url) {
    await this.send('Page.navigate', { url });
    await sleep(1200);
  }
  async init() {
    await this.send('Page.enable');
    await this.send('Runtime.enable');
  }
}

async function main() {
  const userDir = path.join(__dirname, '.chrome-profile');
  const child = spawn(CHROME, [
    '--headless=new', '--disable-gpu', '--hide-scrollbars', '--mute-audio',
    '--remote-debugging-port=' + PORT,
    '--user-data-dir=' + userDir,
    '--window-size=1440,940',
    'about:blank'
  ], { stdio: 'ignore', detached: false });

  let ok = false;
  for (let i = 0; i < 40; i++) {
    try { const v = await jget('/json/version'); if (v.webSocketDebuggerUrl) { ok = true; break; } } catch (e) {}
    await sleep(250);
  }
  if (!ok) { console.log('chrome not ready'); process.exit(1); }

  const list = await jget('/json/list');
  const page0 = list.filter(t => t.type === 'page')[0];
  const p = new Page(page0.webSocketDebuggerUrl);
  await p.init();

  // ---- 1. 图卡 ----
  await p.goto(BASE + '/');
  await sleep(600);
  const onboard = await p.ev('!document.getElementById("onboard").hidden');
  console.log('onboarding shown on first run:', onboard);
  await p.shot('00_onboard.png');
  await p.ev('document.getElementById("onboardOk").click()');
  await sleep(300);
  const onboardGone = await p.ev('document.getElementById("onboard").hidden');
  console.log('onboarding dismissed:', onboardGone);

  const swRegs = await p.ev('navigator.serviceWorker.getRegistrations().then(r => r.length)', true);
  console.log('service worker registrations:', swRegs);

  await p.shot('01_cards.png');
  const cardCount = await p.ev('document.querySelectorAll("#cardGrid .card").length');
  console.log('cards:', cardCount);
  const icons = await p.ev("[...document.querySelectorAll('#cardGrid img')].filter(i => i.complete && i.naturalWidth > 0).length");
  console.log('topic icons loaded:', icons);

  // 打开一张卡片
  await p.ev('document.querySelectorAll("#cardGrid .card")[2].click()');
  await sleep(500);
  await p.shot('02_card_detail.png');
  const modalOpen = await p.ev('!document.getElementById("modal").hidden');
  console.log('modal open:', modalOpen);
  await p.ev('document.getElementById("modalClose").click()');

  // ---- 2. 情景互动 ----
  await p.ev('document.querySelector(\'#tabs .tab[data-view="story"]\').click()');
  await sleep(300);
  await p.shot('03_script_picker.png');
  await p.ev('document.querySelectorAll("#scriptGrid .script-card")[0].click()');
  await sleep(400);

  async function say(text) {
    await p.ev('document.getElementById("childInput").value = ' + JSON.stringify(text));
    await p.ev('document.getElementById("btnSend").click()');
    await sleep(700);
  }
  await say('我可以一起玩吗？');
  await say('我想玩恐龙');
  await say('今天吃什么好呢');
  await say('好，我等你');
  await say('轮到我了吗？');
  const confetti = await p.ev('document.querySelectorAll(".joy-layer").length');
  const lastAi = await p.ev('(() => { const a = document.querySelectorAll("#chatLog .msg.ai .txt"); return a.length ? a[a.length - 1].textContent.length : 0; })()');
  const progW = await p.ev('document.querySelector("#progBar i").style.width');
  const metaHidden = await p.ev('[].slice.call(document.querySelectorAll("#chatLog .meta")).every(m => !m.textContent)');
  console.log('confetti on finish:', confetti, '| last ai text len:', lastAi, '| progress:', progW, '| meta hidden:', metaHidden);
  await sleep(300);
  await p.shot('04_story_talk.png');
  const msgs = await p.ev('document.querySelectorAll("#chatLog .msg").length');
  console.log('messages:', msgs);
  const recs = await p.ev("(() => { try { return JSON.parse(localStorage.getItem('liyi.records.v1') || '[]').length; } catch(e) { return -1; } })()");
  console.log('saved records:', recs);

  // 重来按钮回到第一个环节
  const rewardShown = await p.ev('!!document.querySelector(".reward")');
  const rewardStars = await p.ev('(() => { const s = document.querySelector(".reward .stars"); return s ? s.textContent.trim() : ""; })()');
  console.log('reward overlay on finish:', rewardShown, '| stars:', rewardStars);
  await p.shot('10_reward.png');
  await p.ev('(() => { const b = document.querySelector("#rwAgain"); if (b) b.click(); return true; })()');
  await sleep(400);
  await p.ev('document.getElementById("btnRestartRun").click()');
  await sleep(500);
  const prog = await p.ev('document.getElementById("runProgress").textContent');
  console.log('after restart progress:', prog);

  // 点提示卡
  await p.ev('document.querySelectorAll("#hintBar .hint-btn")[0].click()');
  await sleep(200);
  const hintFilled = await p.ev('document.getElementById("childInput").value.length > 0');
  console.log('hint fills input:', hintFilled);

  // ---- 3. 绘画 ----
  await p.ev('document.querySelector(\'#tabs .tab[data-view="draw"]\').click()');
  await sleep(400);
  // 画两笔
  await p.ev(`(() => {
    const c = document.getElementById('pad');
    const r = c.getBoundingClientRect();
    function stroke(x1,y1,x2,y2){
      const opts = (x,y) => ({clientX: r.left + x, clientY: r.top + y, pointerId: 1, bubbles: true});
      c.dispatchEvent(new PointerEvent('pointerdown', opts(x1,y1)));
      c.dispatchEvent(new PointerEvent('pointermove', opts((x1+x2)/2,(y1+y2)/2)));
      c.dispatchEvent(new PointerEvent('pointermove', opts(x2,y2)));
      c.dispatchEvent(new PointerEvent('pointerup', opts(x2,y2)));
    }
    stroke(120,120,320,200);
    stroke(200,260,420,300);
    return true;
  })()`);
  await sleep(300);
  // 选三个标签
  await p.ev(`(() => {
    const btns = document.querySelectorAll('#tagList .tag');
    btns[0].click(); btns[2].click(); btns[4].click();
    return document.querySelectorAll('#tagList .tag.is-on').length;
  })()`).then(n => console.log('tags picked:', n));
  await sleep(200);
  await p.ev('document.getElementById("btnAsk").click()');
  await sleep(400);
  await p.shot('05_draw.png');
  const asked = await p.ev('!document.getElementById("askResult").hidden');
  console.log('ask result shown:', asked);

  // ---- 3.5 成长档案 ----
  await p.ev('document.querySelector(\'#tabs .tab[data-view="grow"]\').click()');
  await sleep(400);
  const planDays = await p.ev(`(() => {
    document.getElementById('pfAge').value = '6-8';
    document.getElementById('pfComm').value = 'picture';
    document.getElementById('pfLen').value = '10';
    const pick = (sel, n) => {
      const b = [].slice.call(document.querySelectorAll(sel + ' .chip'), 0, n);
      b.forEach(x => x.click());
    };
    pick('#pfInterests', 1);
    pick('#pfSens', 1);
    pick('#pfGoals', 2);
    document.getElementById('btnSaveProfile').click();
    return document.querySelectorAll('#planList .plan-day').length;
  })()`);
  console.log('plan days generated:', planDays);

  await p.ev(`(() => {
    document.getElementById('jrSupport').value = '3';
    document.getElementById('jrMood').value = '3';
    document.getElementById('jrNote').value = '今天主动说了我可以一起玩吗';
    document.getElementById('btnAddJournal').click();
    return true;
  })()`);
  await sleep(500);
  const jrRows = await p.ev('document.querySelectorAll("#journalList .jr").length');
  const kpis = await p.ev('document.querySelectorAll("#reportBox .report-kpi .k").length');
  const advices = await p.ev('document.querySelectorAll("#reportBox ul li").length');
  console.log('journal rows:', jrRows, '| report kpis:', kpis, '| advice items:', advices);
  await p.shot('09_grow.png');

  // ---- 4. 教师端（真实双端同步）----
  await p.ev('document.querySelector(\'#tabs .tab[data-view="story"]\').click()');
  await sleep(200);
  await p.ev('document.getElementById("btnBackScripts") && document.getElementById("storyRun").hidden ? document.querySelectorAll("#scriptGrid .script-card")[0].click() : null');
  await sleep(300);
  await say('我可以一起玩吗？');

  const t = await (await fetch('http://127.0.0.1:' + PORT + '/json/new?' + encodeURIComponent(BASE + '/?role=teacher'), { method: 'PUT' })).json();
  const tpage = new Page(t.webSocketDebuggerUrl);
  await tpage.init();
  await sleep(1500);
  // 触发一次广播，让教师端拿到状态
  await say('好，我等你');
  await sleep(900);
  const tSummary = await tpage.ev('document.getElementById("tConn").textContent');
  const tItems = await tpage.ev('document.querySelectorAll("#tTimeline .t-item").length');
  const tRecs = await tpage.ev('document.querySelectorAll("#tRecords .t-rec").length');
  console.log('teacher conn ok:', !!tSummary, '| timeline items:', tItems, '| record rows:', tRecs);
  await tpage.shot('06_teacher.png');

  // 教师端暂停
  await tpage.ev('document.getElementById("tPause").click()');
  await sleep(500);
  const pausedMsg = await p.ev('!!document.querySelector("#chatLog .msg.sys")');
  const inputDisabled = await p.ev('document.getElementById("childInput").disabled');
  console.log('pause reaches child:', pausedMsg);
  console.log('input disabled while paused:', inputDisabled);
  const statCount = await tpage.ev('document.querySelectorAll("#tStats .stat").length');
  console.log('teacher stat chips:', statCount);

  // ---- 5. 手机窄屏 ----
  const s = await p.send('Emulation.setDeviceMetricsOverride', {
    width: 390, height: 844, deviceScaleFactor: 2, mobile: true
  });
  await p.ev('document.querySelector(\'#tabs .tab[data-view="cards"]\').click()');
  await sleep(500);
  await p.shot('07_mobile.png');
  await p.send('Emulation.clearDeviceMetricsOverride');

  // ---- 6. 断网测试：开一个干净的新页面，模拟课堂断网 ----
  const off = await (await fetch('http://127.0.0.1:' + PORT + '/json/new?' + encodeURIComponent(BASE + '/'), { method: 'PUT' })).json();
  const op = new Page(off.webSocketDebuggerUrl);
  await op.init();
  await op.send('Network.enable');
  await op.send('Network.emulateNetworkConditions', {
    offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0
  });
  await op.send('Page.navigate', { url: BASE + '/' });
  await sleep(3500);
  const offlineCards = await op.ev('document.querySelectorAll("#cardGrid .card").length');
  const offlineIcons = await op.ev("[...document.querySelectorAll('#cardGrid img')].filter(i => i.complete && i.naturalWidth > 0).length");
  const offlineCtrl = await op.ev('!!navigator.serviceWorker.controller');
  console.log('OFFLINE(clean page) cards:', offlineCards, '| icons:', offlineIcons, '| controlled:', offlineCtrl);
  await op.shot('08_offline.png');

  await sleep(300);
  child.kill();
  console.log('\nERRORS (' + errors.length + '):');
  errors.slice(0, 12).forEach(e => console.log('  ' + e));
  const files = fs.readdirSync(OUT).filter(f => f.endsWith('.png'));
  console.log('\nshots:', files.join(', '));
  process.exit(0);
}

main().catch(e => { console.error('FATAL', e); process.exit(1); });


