/* 应用逻辑：图卡 / 情景互动 / 绘画 / 教师端 */
(function () {
  'use strict';
  const C = window.CONTENT;
  const E = window.Engine;
  const J = window.Joy;
  const $ = (id) => document.getElementById(id);

  /* ---------------- 朗读 ---------------- */
  let zhVoice = null;
  function pickVoice() {
    if (!('speechSynthesis' in window)) return;
    const vs = speechSynthesis.getVoices() || [];
    zhVoice = vs.filter(v => /zh[-_]?(CN|Hans|HK|TW)/i.test(v.lang))[0] || vs[0] || null;
  }
  if ('speechSynthesis' in window) {
    pickVoice();
    speechSynthesis.onvoiceschanged = pickVoice;
  }
  function speak(text) {
    if (window.Voice && Voice.supported) { Voice.speak(text); return; }
    if (!('speechSynthesis' in window) || !text) return;
    try {
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'zh-CN';
      u.rate = 0.9;
      if (zhVoice) u.voice = zhVoice;
      speechSynthesis.speak(u);
    } catch (e) { /* 忽略：部分浏览器不支持 */ }
  }

  /* ---------------- 广播总线 ---------------- */
  const CH = 'liyi.v1';
  const bus = ('BroadcastChannel' in window) ? new BroadcastChannel(CH) : null;
  function post(msg) {
    msg.at = Date.now();
    if (bus) bus.postMessage(msg);
    try { localStorage.setItem('liyi.last', JSON.stringify(msg)); } catch (e) {}
  }
  function onMsg(fn) {
    if (bus) bus.onmessage = (ev) => fn(ev.data || {});
    window.addEventListener('storage', (ev) => {
      if (ev.key === 'liyi.last' && ev.newValue) {
        try { fn(JSON.parse(ev.newValue)); } catch (e) {}
      }
    });
  }

  /* ---------------- 角色与视图 ---------------- */
  const params = new URLSearchParams(location.search);
  const isTeacher = params.get('role') === 'teacher';
  const DEBUG = params.get('debug') === '1';
  let currentView = 'cards';

  function showView(name) {
    currentView = name;
    ['cards', 'story', 'draw', 'grow'].forEach(v => {
      const sec = $('view-' + v);
      if (sec) sec.hidden = (v !== name);
    });
    document.querySelectorAll('#tabs .tab').forEach(t => {
      t.classList.toggle('is-on', t.dataset.view === name);
    });
    if (name === 'cards' && typeof renderDaily === 'function') renderDaily();
  }
  document.querySelectorAll('#tabs .tab').forEach(t => {
    t.addEventListener('click', () => { J.sfx.tap(); showView(t.dataset.view); });
  });

  /* 声音 / 动效开关：对声光敏感的孩子可以一键关掉 */
  function paintJoy() {
    const s = J.get();
    const bs = $('btnSound');
    const bm = $('btnMotion');
    if (bs) {
      bs.textContent = s.sound ? '🔊' : '🔇';
      bs.setAttribute('aria-pressed', s.sound ? 'true' : 'false');
      bs.title = s.sound ? '声音：开（点击关闭）' : '声音：关（点击打开）';
    }
    if (bm) {
      bm.textContent = s.motion ? '✨' : '✧';
      bm.setAttribute('aria-pressed', s.motion ? 'true' : 'false');
      bm.title = s.motion ? '动效：开（点击关闭）' : '动效：关（点击打开）';
    }
  }
  paintJoy();
  if ($('btnSound')) $('btnSound').addEventListener('click', () => {
    const on = !J.get().sound;
    J.setSound(on);
    if (window.Voice) Voice.setEnabled(on);
    paintJoy();
  });
  if (window.Voice && !J.get().sound) Voice.setEnabled(false);
  if ($('btnMotion')) $('btnMotion').addEventListener('click', () => { J.setMotion(!J.get().motion); paintJoy(); });

  /* ---------------- 大字 / 离线模式 ---------------- */
  const big = localStorage.getItem('liyi.big') === '1';
  document.body.classList.toggle('big', big);
  $('btnBig').addEventListener('click', () => {
    const on = !document.body.classList.contains('big');
    document.body.classList.toggle('big', on);
    localStorage.setItem('liyi.big', on ? '1' : '0');
  });

  const ruleForced = localStorage.getItem('liyi.rule') === '1';
  function paintBadge(mode) {
    const b = $('modeBadge');
    if (ruleForced) { b.textContent = '离线模式'; b.classList.remove('model'); return; }
    if (mode === 'model') { b.textContent = '模型模式'; b.classList.add('model'); }
    else if (mode === 'ready') { b.textContent = '模型就绪'; b.classList.add('model'); }
    else { b.textContent = '规则模式'; b.classList.remove('model'); }
  }
  E.forceRuleMode(ruleForced);
  paintBadge('rule');
  /* 探测后端是否配好模型，避免徽标误导 */
  let serverOk = false;
  fetch('api/health').then(r => r.json()).then(d => {
    serverOk = true;
    if (d && d.modelConfigured && !ruleForced) paintBadge('ready');
  }).catch(() => {
    /* 没有服务器（GitHub Pages / 纯静态）：直接进离线模式 */
    if (window.Engine && E.setStatic) E.setStatic(true);
    paintBadge('rule');
    const b = $('modeBadge');
    if (b) { b.textContent = '离线版'; b.title = '当前是纯静态版：规则模式 + 本地知识库'; }
  });
  $('btnRule').addEventListener('click', () => {
    const next = !(localStorage.getItem('liyi.rule') === '1');
    localStorage.setItem('liyi.rule', next ? '1' : '0');
    E.forceRuleMode(next);
    paintBadge('rule');
    $('btnRule').textContent = next ? '联网' : '离线';
  });
  $('btnRule').textContent = ruleForced ? '联网' : '离线';

  /* =========================================================
     图卡
  ========================================================= */
  let levelFilter = 'all';
  function renderCards() {
    const grid = $('cardGrid');
    grid.innerHTML = '';
    C.topics.filter(t => levelFilter === 'all' || t.level === levelFilter).forEach(t => {
      const b = document.createElement('button');
      b.className = 'card';
      b.innerHTML =
        '<span class="ico"><img src="assets/icons/' + t.id + '.svg" alt="" loading="lazy"></span>' +
        '<span class="lvl ' + t.level.toLowerCase() + '">' + (t.level === 'P0' ? '先学' : '进阶') + '</span>' +
        '<span class="nm">' + t.name + '</span>' +
        '<span class="sen">' + t.sentence + '</span>';
      b.addEventListener('click', () => openCard(t));
      grid.appendChild(b);
    });
  }
  document.querySelectorAll('#levelChips .chip').forEach(ch => {
    ch.addEventListener('click', () => {
      levelFilter = ch.dataset.level;
      document.querySelectorAll('#levelChips .chip').forEach(x => x.classList.toggle('is-on', x === ch));
      renderCards();
    });
  });

  function paintChipCounts() {
    const all = C.topics.length;
    const p0 = C.topics.filter(t => t.level === 'P0').length;
    const p1 = all - p0;
    const box = $('levelChips');
    if (!box) return;
    const chips = box.querySelectorAll('.chip');
    if (chips[0]) chips[0].textContent = '全部 ' + all;
    if (chips[1]) chips[1].textContent = '先学这 ' + p0 + ' 个';
    if (chips[2]) chips[2].textContent = '再学这 ' + p1 + ' 个';
  }

  /* ---------------- 今天的小任务 / 星星 / 徽章 ---------------- */
  function starPop(text) {
    const el = document.createElement('div');
    el.className = 'star-pop';
    el.textContent = text;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 1300);
  }

  function renderDaily() {
    const box = $('dailyBox');
    if (!box || !window.Play) return;
    const v = Play.view();
    box.innerHTML = '';

    const head = document.createElement('div');
    head.className = 'daily-head';
    head.innerHTML = '<div><div class="daily-title">今天的小任务</div>' +
      '<div class="daily-sub">做完一项就打个勾，一天三个就够了</div></div>' +
      '<div class="daily-stars">⭐ ' + v.stars + '</div>';
    box.appendChild(head);

    const list = document.createElement('div');
    list.className = 'daily-list';
    v.tasks.forEach((t) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'daily-item' + (t.done ? ' done' : '');
      b.innerHTML = '<span class="ic">' + t.icon + '</span>' +
        '<span><span class="nm">' + escapeHtml(t.name) + '</span>' +
        '<span class="sn">　' + escapeHtml(t.sentence || '') + '</span></span>' +
        '<span class="ck">' + (t.done ? '✅' : '○') + '</span>';
      b.addEventListener('click', () => {
        J.sfx.tap();
        const topic = C.topics.filter((x) => x.id === t.id)[0];
        if (topic) openCard(topic);
      });
      list.appendChild(b);
    });
    box.appendChild(list);

    const bd = document.createElement('div');
    bd.className = 'badges';
    v.badges.forEach((b) => {
      const s = document.createElement('span');
      s.className = 'badge-item' + (b.got ? ' got' : '');
      s.title = b.tip;
      s.setAttribute('aria-label', b.name + '：' + b.tip);
      s.innerHTML = '<span class="bi">' + (b.got ? b.icon : '🔒') + '</span><span class="bn">' + b.name + '</span>';
      bd.appendChild(s);
    });
    box.appendChild(bd);
  }

  function openCard(t) {
    J.sfx.open();
    $('mIcon').innerHTML = '<img src="assets/icons/' + t.id + '.svg" alt="">';
    $('mName').textContent = t.name;
    $('mSentence').textContent = '「' + t.sentence + '」';
    $('mWhy').textContent = t.why;
    const ol = $('mSteps');
    ol.innerHTML = '';
    t.steps.forEach(s => {
      const li = document.createElement('li');
      li.textContent = s;
      ol.appendChild(li);
    });
    const hb = $('mHints');
    hb.innerHTML = '';
    t.hints.forEach(h => {
      const btn = document.createElement('button');
      btn.className = 'hint-chip';
      btn.textContent = h + ' 🔈';
      btn.addEventListener('click', () => speak(h));
      hb.appendChild(btn);
    });

    const sp = $('mSpeak');
    const out = $('mSpeakOut');
    const marks = $('mMarks');
    out.textContent = '';
    if (marks) {
      marks.innerHTML = Array.from(t.sentence).map((ch) => '<span class="pm">' + ch + '</span>').join('');
    }
    const paintMarks = (list) => {
      if (!marks) return;
      marks.innerHTML = list.map((m) => '<span class="pm ' + (m.ok ? 'ok' : 'miss') + '">' + m.ch + '</span>').join('');
    };

    sp.disabled = false;
    sp.textContent = Speech.supported ? '🎤 我来说一遍' : (Speech.recordSupported ? '🎤 我来说一遍（听音量）' : '🎤 这台设备不能录音');
    sp.onclick = async () => {
      out.textContent = '在听……慢慢说就好';
      J.sfx.tap();
      if (Speech.supported) {
        const r = await Speech.listen(t.sentence);
        if (!r.ok) {
          if (Speech.recordSupported && (r.reason === 'network' || r.reason === 'service-not-allowed')) {
            const v = await Speech.recordCheck({ maxMs: 4000 });
            if (v.ok) {
              if (v.peakDb < -42) out.textContent = '声音有点小，靠近一点再说';
              else if (v.voicedMs < 500) out.textContent = '再说长一点点试试';
              else { out.textContent = '听到了，再来一次'; J.sfx.good(); }
              return;
            }
          }
          out.textContent = r.reason === 'no-speech' ? '没听到声音，再靠近一点试试' : '没有听清，再试一次好吗？';
          return;
        }
        paintMarks(r.marks);
        if (r.ratio >= 0.85) {
          out.textContent = '读得很清楚！';
          J.sfx.good();
          trackSpoken();
        } else if (r.ratio >= 0.6) {
          const miss = r.missing.slice(0, 3).join('');
          out.textContent = '听到了。这几个字再慢一点：' + miss;
          J.sfx.pop();
          if (miss) setTimeout(() => Speech.demo(miss, 0.6), 400);
        } else {
          out.textContent = '我们听一遍，再一起说一次';
          J.sfx.pop();
          Speech.demo(t.sentence, 0.6);
        }
        return;
      }
      if (Speech.recordSupported) {
        const r = await Speech.recordCheck({ maxMs: 4000 });
        if (!r.ok) { out.textContent = '请先允许使用麦克风'; return; }
        if (r.peakDb < -42) out.textContent = '声音有点小，靠近一点再说';
        else if (r.voicedMs < 500) out.textContent = '再说长一点点试试';
        else { out.textContent = '听到了，再来一次'; J.sfx.good(); }
        return;
      }
      out.textContent = '这台设备不支持录音，可以先用手指着读';
    };

    const slow = $('mSlow');
    if (slow) slow.onclick = () => { J.sfx.tap(); Speech.demo(t.sentence, 0.62); };

    const md = $('mDone');
    if (md && window.Play) {
      const task = Play.view().tasks.filter((x) => x.id === t.id)[0];
      const doneNow = !!(task && task.done);
      md.disabled = doneNow;
      md.textContent = doneNow ? '今天这项已完成 ✅' : '我做到了 ✓';
      md.onclick = () => {
        const r = Play.complete(t.id);
        if (r.star) {
          J.sfx.star();
          starPop('⭐ +1');
          md.disabled = true;
          md.textContent = '今天这项已完成 ✅';
          renderDaily();
          toastBadges(r.badges);
        } else if (r.task && r.already) {
          md.disabled = true;
          md.textContent = '今天这项已完成 ✅';
        } else {
          J.sfx.good();
          starPop('记下来了');
        }
      };
    }

    $('modal').hidden = false;
    speak(t.sentence);
  }

  function toastBadges(list) {
    (list || []).forEach((b) => starPop(b.icon + ' 解锁：' + b.name));
  }
  $('modalClose').addEventListener('click', () => { $('modal').hidden = true; });
  $('modal').addEventListener('click', (e) => { if (e.target === $('modal')) $('modal').hidden = true; });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !$('modal').hidden) $('modal').hidden = true;
  });

  /* =========================================================
     情景互动
  ========================================================= */
  let session = null;
  let paused = false;
  let runStartedAt = 0;
  let spokenCount = 0;
  let savedThisRun = false;

  function trackSpoken() { spokenCount += 1; }

  /* 一次练习结束后落一条学习记录（只存本机） */
  function saveRun() {
    if (!session || savedThisRun) return;
    if (!session.done.length) return;
    const s = E.getScript(session.scriptId);
    Records.save({
      title: session.title,
      goal: s ? s.goal : '',
      done: session.done.length,
      total: s ? Object.keys(s.nodes).length : 0,
      hints: session.hintUsed,
      seconds: Math.round((Date.now() - runStartedAt) / 1000),
      spoken: spokenCount,
      turns: session.turns
    });
    savedThisRun = true;
  }

  function renderScripts() {
    const grid = $('scriptGrid');
    grid.innerHTML = '';
    C.scripts.forEach(s => {
      const b = document.createElement('button');
      b.className = 'script-card';
      b.innerHTML =
        '<div class="ico">' + s.icon + '</div>' +
        '<div class="tt">' + s.title + '</div>' +
        '<div class="gl">目标：' + s.goal + '</div>' +
        '<div class="mt">约 ' + s.minutes + ' 分钟 · ' + Object.keys(s.nodes).length + ' 个环节</div>';
      b.addEventListener('click', () => startScript(s.id));
      grid.appendChild(b);
    });
  }

  function startScript(id) {
    session = E.createSession(id);
    if (!session) return;
    J.sfx.open();
    setPaused(false);
    runStartedAt = Date.now();
    spokenCount = 0;
    savedThisRun = false;
    $('storyPicker').hidden = true;
    $('storyRun').hidden = false;
    $('chatLog').innerHTML = '';
    $('runGoal').textContent = '目标：' + session.goal;
    renderStage();
    renderHints();
    pushState();
    speak(E.nodeOf(session.scriptId, session.nodeId).scene);
  }

  const SCENE_PROPS = {
    s1: ['⚽', '🌳', '☀️'], s2: ['🧸', '🪑', '📚'], s3: ['📚', '🚸', '🎒'], s4: ['🫂', '🪟', '💧'],
    s5: ['📚', '🤫', '🪑'], s6: ['✏️', '📏', '🎒'], s7: ['🍚', '🥢', '🍲'], s8: ['🚌', '🚏', '🪑'],
    s9: ['🤧', '🧻', '💧'], s10: ['🙋', '🎒', '🏫']
  };

  function paintProps(scriptId) {
    const stage = document.querySelector('.stage');
    if (!stage) return;
    let box = stage.querySelector('.stage-props');
    if (!box) {
      box = document.createElement('div');
      box.className = 'stage-props';
      box.setAttribute('aria-hidden', 'true');
      stage.appendChild(box);
    }
    const props = SCENE_PROPS[scriptId] || ['✨'];
    box.innerHTML = props.map((p, i) => '<span style="--i:' + i + '">' + p + '</span>').join('');
  }

  function renderStage() {
    const node = E.nodeOf(session.scriptId, session.nodeId);
    if (!node) return;
    $('stageScene').textContent = node.scene;
    paintProps(session.scriptId);
    if (window.Anim) {
      Anim.enter();
      Anim.act(node.anim || 'talk', 'kid');
    }
    const s = E.getScript(session.scriptId);
    const ids = Object.keys(s.nodes);
    const idx = ids.indexOf(session.nodeId) + 1;
    $('runProgress').textContent = '第 ' + idx + ' / ' + ids.length + ' 个环节';
    const bar = $('progBar');
    if (bar) {
      const i = bar.firstElementChild;
      if (i) i.style.width = Math.round(idx / ids.length * 100) + '%';
    }
  }

  function renderHints(withPulse) {
    const node = E.nodeOf(session.scriptId, session.nodeId);
    const bar = $('hintBar');
    bar.innerHTML = '';
    if (!node) return;
    node.hints.forEach(h => {
      const b = document.createElement('button');
      b.className = 'hint-btn';
      b.type = 'button';
      b.textContent = h;
      b.addEventListener('click', () => {
        $('childInput').value = h;
        $('childInput').focus();
        J.sfx.tap();
        speak(h);
      });
      bar.appendChild(b);
    });
    /* 不知道下一步做什么的孩子，需要有人指一下 */
    if (withPulse && bar.firstChild) J.pulse(bar.firstChild);
  }

  function addMsg(role, text, meta, opts) {
    const o = opts || {};
    const wrap = document.createElement('div');
    wrap.className = 'msg ' + role;
    const who = role === 'child' ? '我' : (role === 'teacher' ? '老师' : '小老师');
    wrap.innerHTML =
      '<div><div class="who">' + who + '</div>' +
      '<div class="bubble"><span class="txt"></span>' +
      (role === 'ai' ? ' <button class="read" title="听一遍">🔈</button>' : '') +
      '<div class="meta"></div></div></div>';

    const txtEl = wrap.querySelector('.txt');
    const metaEl = wrap.querySelector('.meta');
    /* 老师在调试时才看得到「规则/模型 · 多少毫秒」，孩子那边保持干净 */
    if (DEBUG && meta) metaEl.textContent = meta;

    if (o.type && role === 'ai') J.typewriter(txtEl, text);
    else txtEl.textContent = text;

    const rd = wrap.querySelector('.read');
    if (rd) rd.addEventListener('click', () => { J.sfx.tap(); speak(text); });
    $('chatLog').appendChild(wrap);
    wrap.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    return wrap;
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, c =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  async function send() {
    const input = $('childInput');
    const text = input.value.trim();
    if (!text || !session) return;
    if (paused) { addMsg('sys', '老师暂停了一下，我们等一等。'); return; }
    input.value = '';
    addMsg('child', text, '');
    J.sfx.send();
    const r = await E.reply(session, text);

    let meta = '';
    if (r.mode === 'model') meta = '模型 · ' + r.latency + 'ms';
    else if (r.downgraded) meta = '规则 · 已降级 · ' + r.latency + 'ms';
    else meta = '规则 · ' + r.latency + 'ms';
    addMsg('ai', r.text, meta, { type: true });
    paintBadge(r.mode);
    speak(r.text);
    if (window.Anim) Anim.talk('ai');

    if (r.flag === 'blocked' || r.flag === 'offtopic') J.sfx.oops();

    if (session.finished) {
      addMsg('sys', '这个情境练完了，做得不错！可以换一个情境继续。');
      renderHints();
      saveRun();
      J.sfx.star();
      J.confetti(30);
      if (window.Play) {
        const pr = Play.addScript(session.scriptId);
        starPop('⭐ +1');
        toastBadges(pr.badges);
        renderDaily();
      }
      if (window.Anim) Anim.act('cheer', 'both');
      showReward();
      J.pulse($('btnBackScripts'));
    } else {
      if (r.advanceTo) J.sfx.good();
      else if (r.flag === 'stuck') J.sfx.pop();
      renderStage();
      renderHints(true);
    }
    pushState();
  }

  $('btnSend').addEventListener('click', send);

  /* 语音输入：说一句，自动填进输入框并送出（剧情进行中） */
  if ($('btnMic')) {
    $('btnMic').addEventListener('click', async () => {
      const btn = $('btnMic');
      if (!Speech.supported) {
        addMsg('sys', '这台设备的浏览器不支持语音输入，先用手打也可以。');
        return;
      }
      if (btn.classList.contains('rec')) { Speech.stop(); return; }
      btn.classList.add('rec');
      J.sfx.tap();
      const r = await Speech.listenFree({
        timeoutMs: 7000,
        onPartial: (text) => { if (text) $('childInput').value = text; }
      });
      btn.classList.remove('rec');
      if (!r.ok) {
        if (r.reason === 'not-allowed') addMsg('sys', '需要麦克风权限，允许一次就可以。');
        else if (r.reason === 'network' || r.reason === 'service-not-allowed') addMsg('sys', '语音输入需要连网，现在先用手打也可以。');
        else if (r.reason === 'no-speech' || r.reason === 'aborted') addMsg('sys', '没听到，再说一次好吗？');
        else addMsg('sys', '没有听清，再说一次好吗？');
        return;
      }
      const text = (r.text || '').trim();
      if (!text) { addMsg('sys', '没听清，再说一次好吗？'); return; }
      $('childInput').value = text;
      J.sfx.good();
      if ($('storyRun') && !$('storyRun').hidden && !paused) {
        setTimeout(() => { if (!paused) send(); }, 280);
      } else {
        J.pulse($('btnSend'));
      }
    });
  }
  /* 点一下场景文字，再听一遍（小朋友常要求重复） */
  if ($('stageScene')) {
    $('stageScene').addEventListener('click', () => {
      if (!session) return;
      const n = E.nodeOf(session.scriptId, session.nodeId);
      if (n) { J.sfx.tap(); speak(n.scene); }
    });
  }
  $('childInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') send(); });
  $('btnBackScripts').addEventListener('click', () => {
    saveRun();
    $('storyRun').hidden = true;
    $('storyPicker').hidden = false;
    session = null;
    pushState();
  });

  $('btnRestartRun').addEventListener('click', () => {
    if (!session) return;
    saveRun();
    startScript(session.scriptId);
  });

  /* 练完的奖励画面：孩子看得懂的三颗星 + 两个选择，不写任何评语 */
  function showReward() {
    if (!session) return;
    const s = E.getScript(session.scriptId);
    const old = document.querySelector('.reward');
    if (old) old.remove();

    const el = document.createElement('div');
    el.className = 'reward';
    el.innerHTML =
      '<div class="reward-card">' +
      '<div class="stars">⭐ ⭐ ⭐</div>' +
      '<h2>太棒了！</h2>' +
      '<p>「' + escapeHtml(s ? s.title : '') + '」练完了</p>' +
      '<div class="row">' +
      '<button class="primary" id="rwAgain">再来一次</button>' +
      '<button class="ghost" id="rwNext">换个情境</button>' +
      '</div></div>';
    document.body.appendChild(el);

    el.querySelector('#rwAgain').addEventListener('click', () => {
      el.remove();
      J.sfx.tap();
      startScript(s.id);
    });
    el.querySelector('#rwNext').addEventListener('click', () => {
      el.remove();
      J.sfx.tap();
      $('storyRun').hidden = true;
      $('storyPicker').hidden = false;
      session = null;
      pushState();
    });
  }

  function pushState() {
    if (!session) { post({ type: 'state', s: null }); return; }
    const node = E.nodeOf(session.scriptId, session.nodeId) || {};
    const s = E.getScript(session.scriptId);
    post({
      type: 'state',
      s: {
        title: s.title, goal: s.goal, scene: node.scene || '', nodeGoal: node.goal || '',
        idx: Object.keys(s.nodes).indexOf(session.nodeId) + 1,
        total: Object.keys(s.nodes).length,
        turns: session.turns.slice(-40),
        finished: session.finished, paused: paused,
        summary: E.summary(session)
      }
    });
  }

  /* =========================================================
     绘画
  ========================================================= */
  const pad = $('pad');
  const ctx = pad.getContext('2d');
  let drawing = false, tool = 'brush', penColor = '#2E3A46', penSize = 6;
  let stickerEmoji = null;
  const undoStack = [];
  let currentScene = C.drawScenes[0];
  let pickedTags = [];

  function fillWhite() {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, pad.width, pad.height);
  }
  fillWhite();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  function snapshot() {
    try {
      undoStack.push(pad.toDataURL('image/png'));
      if (undoStack.length > 12) undoStack.shift();
    } catch (e) {}
  }

  function pos(ev) {
    const r = pad.getBoundingClientRect();
    return {
      x: (ev.clientX - r.left) * (pad.width / r.width),
      y: (ev.clientY - r.top) * (pad.height / r.height)
    };
  }

  pad.addEventListener('pointerdown', (ev) => {
    const p = pos(ev);
    snapshot();
    if (tool === 'sticker' && stickerEmoji) {
      ctx.font = '56px "Segoe UI Emoji","Apple Color Emoji",sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(stickerEmoji, p.x, p.y);
      J.sfx.pop();
      return;
    }
    drawing = true;
    J.sfx.tap();
    pad.setPointerCapture(ev.pointerId);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.strokeStyle = tool === 'eraser' ? '#FFFFFF' : penColor;
    ctx.lineWidth = tool === 'eraser' ? penSize * 4 : penSize;
    ctx.lineTo(p.x + 0.1, p.y);
    ctx.stroke();
    $('canvasTip').style.opacity = 0;
  });
  pad.addEventListener('pointermove', (ev) => {
    if (!drawing) return;
    const p = pos(ev);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
  });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(t =>
    pad.addEventListener(t, () => { drawing = false; }));

  function undo() {
    const data = undoStack.pop();
    if (!data) return;
    const img = new Image();
    img.onload = () => { ctx.clearRect(0, 0, pad.width, pad.height); ctx.drawImage(img, 0, 0); };
    img.src = data;
  }

  document.querySelectorAll('.pen').forEach(p => {
    p.addEventListener('click', () => {
      penColor = p.dataset.color;
      tool = 'brush'; stickerEmoji = null;
      document.querySelectorAll('.pen').forEach(x => x.classList.toggle('is-on', x === p));
      $('btnBrush').classList.add('is-on');
      $('btnEraser').classList.remove('is-on');
      document.querySelectorAll('.sticker').forEach(x => x.classList.remove('is-on'));
    });
  });
  $('btnBrush').addEventListener('click', () => {
    tool = 'brush'; stickerEmoji = null;
    $('btnBrush').classList.add('is-on'); $('btnEraser').classList.remove('is-on');
    document.querySelectorAll('.sticker').forEach(x => x.classList.remove('is-on'));
  });
  $('btnEraser').addEventListener('click', () => {
    tool = 'eraser'; stickerEmoji = null;
    $('btnEraser').classList.add('is-on'); $('btnBrush').classList.remove('is-on');
    document.querySelectorAll('.sticker').forEach(x => x.classList.remove('is-on'));
  });
  $('btnUndo').addEventListener('click', undo);
  $('btnClear').addEventListener('click', () => { snapshot(); fillWhite(); });

  const STICKERS = ['🙂', '😟', '📚', '🍰', '🎈', '🚌', '🌳', '☎️'];
  const sb = $('stickerBar');
  STICKERS.forEach(s => {
    const b = document.createElement('button');
    b.className = 'sticker';
    b.type = 'button';
    b.textContent = s;
    b.addEventListener('click', () => {
      stickerEmoji = s; tool = 'sticker';
      document.querySelectorAll('.sticker').forEach(x => x.classList.toggle('is-on', x === b));
      $('btnBrush').classList.remove('is-on'); $('btnEraser').classList.remove('is-on');
    });
    sb.appendChild(b);
  });

  function renderDrawScenes() {
    const box = $('drawSceneChips');
    box.innerHTML = '';
    C.drawScenes.forEach(sc => {
      const b = document.createElement('button');
      b.className = 'chip' + (sc.id === currentScene.id ? ' is-on' : '');
      b.textContent = sc.title;
      b.addEventListener('click', () => {
        currentScene = sc;
        pickedTags = [];
        $('drillBox').hidden = true;
        $('askResult').hidden = true;
        renderDrawScenes();
        renderTags();
        fillWhite();
        undoStack.length = 0;
      });
      box.appendChild(b);
    });
    $('drawTitle').textContent = currentScene.title;
    $('drawConflict').textContent = currentScene.conflict;
  }

  function renderTags() {
    const box = $('tagList');
    box.innerHTML = '';
    currentScene.tags.forEach(tg => {
      const b = document.createElement('button');
      b.className = 'tag' + (pickedTags.indexOf(tg) >= 0 ? ' is-on' : '');
      b.textContent = tg;
      b.addEventListener('click', () => {
        const i = pickedTags.indexOf(tg);
        if (i >= 0) pickedTags.splice(i, 1);
        else if (pickedTags.length < 3) pickedTags.push(tg);
        else return;
        renderTags();
        $('btnAsk').disabled = pickedTags.length !== 3;
      });
      box.appendChild(b);
    });
    $('btnAsk').disabled = pickedTags.length !== 3;
  }

  const QA = [
    (a, b, c) => '我看到你画了「' + a + '」和「' + b + '」，还有「' + c + '」。如果你就在旁边，你觉得他心里现在可能在想什么？',
    (a, b, c) => '画得很清楚。你说这里有「' + a + '」，那旁边的「' + b + '」会让别人感觉怎么样呢？',
    (a, b, c) => '好，画面里有「' + a + '」「' + b + '」「' + c + '」。如果在这张画上加一句话，你想让谁来说？说什么？'
  ];

  $('btnAsk').addEventListener('click', () => {
    if (pickedTags.length !== 3) return;
    J.sfx.good();
    const q = QA[Math.floor(Math.random() * QA.length)](pickedTags[0], pickedTags[1], pickedTags[2]);
    const slogan = C.slogans[currentScene.id] || '';
    const box = $('askResult');
    box.hidden = false;
    box.innerHTML =
      '<div class="q">小老师问：' + escapeHtml(q) + ' <button class="read" id="btnReadQ">🔈</button></div>' +
      '<div class="slogan">这句可以说：<b>' + escapeHtml(slogan) + '</b> <button class="read" id="btnReadS">🔈</button></div>';
    $('btnReadQ').addEventListener('click', () => speak(q));
    $('btnReadS').addEventListener('click', () => speak(slogan));

    $('drillSentence').textContent = '「' + slogan + '」';
    $('drillOut').textContent = '';
    $('btnDrill').disabled = !Speech.supported;
    $('btnDrill').textContent = Speech.supported ? '🎤 我来说一遍' : '🎤 本设备不支持语音识别';
    $('drillBox').hidden = false;

    speak(q);
  });

  $('btnDrill').addEventListener('click', async () => {
    const target = C.slogans[currentScene.id] || '';
    const out = $('drillOut');
    out.textContent = '在听……请说出上面这句话';
    const r = await Speech.listen(target);
    if (!r.ok) {
      out.textContent = '没有听清，再试一次好吗？';
      return;
    }
    out.textContent = r.matched
      ? '听到了：「' + r.text + '」 · 说得好，这一句你记住了'
      : '听到了：「' + r.text + '」 · 再跟着读一遍试试';
    if (r.matched) trackSpoken();
  });

  $('btnExport').addEventListener('click', () => {
    J.sfx.star();
    const out = document.createElement('canvas');
    out.width = pad.width;
    out.height = pad.height + 70;
    const o = out.getContext('2d');
    o.fillStyle = '#FFFFFF';
    o.fillRect(0, 0, out.width, out.height);
    o.drawImage(pad, 0, 0);
    o.fillStyle = '#22303C';
    o.font = 'bold 30px "Microsoft YaHei",sans-serif';
    o.fillText('「' + (C.slogans[currentScene.id] || '') + '」', 36, pad.height + 44);
    const a = document.createElement('a');
    a.download = '礼仪练习_' + currentScene.title + '.png';
    a.href = out.toDataURL('image/png');
    a.click();
  });

  /* =========================================================
     成长档案
  ========================================================= */
  const INTEREST_OPTS = ['球类', '画画', '音乐', '汽车', '动物', '数字', '绘本', '拼图'];
  const SENS_OPTS = ['噪音', '人多', '被注视', '触摸', '变化'];

  function initGrow() {
    let profile = Profile.load();
    let journal = Profile.listJournal();

    const bandLabel = (b) => ({
      new: '第一次', practice: '练习中', support: '需支持', mastered: '已掌握'
    }[b] || b);
    const actLabel = (a) => ({ cards: '看图卡', story: '情景互动', draw: '绘画复习' }[a] || a);

    /* --- 多选 chips --- */
    function buildChips(el, opts, getArr, max, labelOf) {
      el.innerHTML = '';
      opts.forEach(v => {
        const arr = getArr();
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'chip' + (arr.indexOf(v) >= 0 ? ' is-on' : '');
        b.textContent = labelOf ? labelOf(v) : v;
        b.addEventListener('click', () => {
          const a = getArr();
          const i = a.indexOf(v);
          if (i >= 0) a.splice(i, 1);
          else if (max && a.length >= max) return;
          else a.push(v);
          b.classList.toggle('is-on', a.indexOf(v) >= 0);
        });
        el.appendChild(b);
      });
    }

    function fillForm() {
      $('pfAge').value = profile.ageBand || '6-8';
      $('pfComm').value = profile.comm || 'mixed';
      $('pfLen').value = String(profile.sessionLen || 10);
      profile.interests = profile.interests || [];
      profile.sensitivities = profile.sensitivities || [];
      profile.goals = profile.goals || [];
      buildChips($('pfInterests'), INTEREST_OPTS, () => profile.interests, 3);
      buildChips($('pfSens'), SENS_OPTS, () => profile.sensitivities, 0);
      buildChips($('pfGoals'), C.topics.map(t => t.id), () => profile.goals, 3,
        (id) => (C.topics.filter(t => t.id === id)[0] || {}).name || id);
    }

    function readForm() {
      profile.ageBand = $('pfAge').value;
      profile.comm = $('pfComm').value;
      profile.sessionLen = Number($('pfLen').value) || 10;
      return profile;
    }

    /* --- 计划 --- */
    function renderPlan() {
      const box = $('planList');
      const stats = Profile.stats();
      const plan = Plan.build(profile, stats, journal);
      box.innerHTML = '';

      const head = document.createElement('p');
      head.className = 'panel-note';
      head.textContent = plan.lowMood
        ? '最近几次情绪偏紧，时长已自动缩短，最后一天改成绘画。'
        : '依据「最近两次的完成情况」排的，练完记一条就会跟着变。';
      box.appendChild(head);

      plan.days.forEach(d => {
        const el = document.createElement('div');
        el.className = 'plan-day';
        el.innerHTML =
          '<div class="hd"><span class="d">第 ' + d.day + ' 天</span>' +
          '<span class="tt">' + escapeHtml(d.topicName) + '</span>' +
          '<span class="tag">' + bandLabel(d.band) + '</span></div>' +
          '<div class="meta">' + actLabel(d.activity) + ' · ' + d.minutes +
          ' 分钟 · 提示卡 ' + d.hints + ' 张</div>' +
          '<div class="why">' + escapeHtml(d.why) + '</div>' +
          '<ul>' + d.strategies.map(s => '<li>' + escapeHtml(s) + '</li>').join('') + '</ul>';

        const go = document.createElement('button');
        go.className = 'chip go';
        go.type = 'button';
        go.textContent = d.activity === 'story' ? '开始这个情景' : (d.activity === 'draw' ? '去画画' : '看图卡');
        go.addEventListener('click', () => {
          J.sfx.tap();
          /* 顺手把「今天记一条」的主题设成这一天的主题，练完记起来只要两下 */
          const jr = $('jrTopic');
          if (jr && C.topics.some(t => t.id === d.topicId)) jr.value = d.topicId;
          if (d.activity === 'story' && d.scriptId) { showView('story'); startScript(d.scriptId); }
          else if (d.activity === 'draw') showView('draw');
          else showView('cards');
        });
        el.appendChild(go);
        box.appendChild(el);
      });
    }

    /* --- 记录 --- */
    function fillJournalTopics() {
      const sel = $('jrTopic');
      const keep = sel.value;
      sel.innerHTML = '';
      C.topics.forEach(t => {
        const o = document.createElement('option');
        o.value = t.id;
        o.textContent = t.name;
        sel.appendChild(o);
      });
      const want = keep || (profile.goals || [])[0] || C.topics[0].id;
      if (C.topics.some(t => t.id === want)) sel.value = want;
    }

    function renderJournal() {
      const box = $('journalList');
      if (!journal.length) {
        box.innerHTML = '<div class="t-empty">还没有记录。第一次记录之后，计划才会开始变化。</div>';
        return;
      }
      box.innerHTML = journal.slice(0, 8).map(e => {
        const name = Plan.topicName(e.topicId);
        const sup = e.support === 3 ? '独立' : (e.support === 2 ? '提示后' : '需支持');
        const mood = e.mood === 3 ? '放松' : (e.mood === 2 ? '一般' : '紧张');
        return '<div class="jr"><span class="dt">' + e.date.slice(5) + '</span>' +
          '<span class="tag s' + e.support + '">' + name + ' · ' + sup + '</span>' +
          '<span class="tag">' + mood + '</span>' +
          (e.note ? '<span class="note">' + escapeHtml(e.note) + '</span>' : '') + '</div>';
      }).join('');
    }

    /* --- 周报 --- */
    function renderReport() {
      const r = Plan.report(profile, Profile.stats(), journal);
      const box = $('reportBox');
      if (!r.entries) {
        box.innerHTML = '<div class="t-empty">这一周还没有记录。</div>';
        return;
      }
      // 最近 7 天支持等级柱状
      const days = [];
      for (let i = 6; i >= 0; i--) {
        const d = new Date(Date.now() - i * 864e5);
        const key = d.toISOString().slice(0, 10);
        const list = journal.filter(e => e.date === key);
        days.push({
          key: key,
          avg: list.length ? list.reduce((a, e) => a + e.support, 0) / list.length : 0
        });
      }
      const bars = days.map(d => {
        const h = d.avg ? Math.round(d.avg / 3 * 100) : 0;
        return '<i class="' + (d.avg >= 2.5 ? 'up' : '') + '" style="height:' + Math.max(h, 4) +
          '%" title="' + d.key + ' 支持等级 ' + (d.avg ? d.avg.toFixed(1) : '无记录') + '"></i>';
      }).join('');

      box.innerHTML =
        '<div class="report-kpi">' +
        '<div class="k"><b>' + r.days + '</b>天有练习</div>' +
        '<div class="k"><b>' + r.entries + '</b>条记录</div>' +
        '<div class="k"><b>' + (r.avgSupport ? r.avgSupport.toFixed(1) : '—') + '</b>平均支持等级</div>' +
        '<div class="k"><b>' + r.topics.length + '</b>个主题</div>' +
        '</div>' +
        '<div class="trend">' + bars + '</div>' +
        '<ul>' + r.advice.map(a => '<li>' + escapeHtml(a) + '</li>').join('') + '</ul>';
    }

    function refreshAll() {
      renderPlan();
      renderJournal();
      renderReport();
    }

    /* --- 事件 --- */
    $('btnSaveProfile').addEventListener('click', () => {
      readForm();
      profile = Profile.save(profile);
      refreshAll();
      J.sfx.good();
      const b = $('btnSaveProfile');
      b.textContent = '已保存，计划已更新 ✓';
      setTimeout(() => { b.textContent = '保存并生成一周计划'; }, 1800);
    });

    $('btnAddJournal').addEventListener('click', () => {
      readForm();
      Profile.save(profile);
      Profile.addEntry({
        topicId: $('jrTopic').value,
        support: $('jrSupport').value,
        mood: $('jrMood').value,
        note: $('jrNote').value
      });
      journal = Profile.listJournal();
      $('jrNote').value = '';
      refreshAll();
      J.sfx.good();
      const b = $('btnAddJournal');
      b.textContent = '记下了 ✓ 计划已调整';
      setTimeout(() => { b.textContent = '记下来'; }, 1800);
    });

    $('btnExportGrow').addEventListener('click', () => {
      const data = {
        exportedAt: new Date().toISOString(),
        profile: profile,
        journal: journal,
        plan: Plan.build(profile, Profile.stats(), journal),
        report: Plan.report(profile, Profile.stats(), journal)
      };
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = '个别化学习档案_' + new Date().toISOString().slice(0, 10) + '.json';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    });

    $('btnPrintGrow').addEventListener('click', () => window.print());

    $('btnResetGrow').addEventListener('click', () => {
      if (!confirm('清空这个孩子的档案和全部记录？此操作不可撤销。')) return;
      try {
        localStorage.removeItem('liyi.profile.v1');
        localStorage.removeItem('liyi.journal.v1');
      } catch (e) {}
      profile = Profile.load();
      journal = [];
      fillForm();
      refreshAll();
    });

    fillForm();
    fillJournalTopics();
    refreshAll();
  }

  /* =========================================================
     教师端
  ========================================================= */
  function initTeacher() {
    document.getElementById('childApp').hidden = true;
    document.getElementById('teacherApp').hidden = false;
    document.getElementById('topbar').hidden = true;

    function download(name, text, type) {
      const blob = new Blob([text], { type: type });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    }

    function renderRecords() {
      const all = Records.list();
      const box = $('tRecords');
      if (!all.length) {
        box.innerHTML = '<div class="t-empty">还没有记录。完成一次练习后会自动保存。</div>';
        $('tStats').innerHTML = '';
        return;
      }
      box.innerHTML = all.slice(0, 8).map(r =>
        '<div class="t-rec">' +
        '<div class="h">' + Records.fmtTime(r.at) + '</div>' +
        '<div class="m"><b>' + escapeHtml(r.title) + '</b> · 完成 ' + r.done + '/' + r.total +
        ' · 提示 ' + r.hints + ' 次 · ' + r.seconds + ' 秒' +
        (r.spoken ? ' · 跟读 ' + r.spoken + ' 次' : '') + '</div>' +
        '</div>').join('') +
        '<div class="t-rec-note">共 ' + all.length + ' 条记录（只保存在本机）</div>';

      const week = all.filter(r => Date.now() - r.at < 7 * 864e5);
      const rate = Math.round(all.reduce((s, r) => s + (r.total ? r.done / r.total : 0), 0) / all.length * 100);
      const secs = Math.round(all.reduce((s, r) => s + (r.seconds || 0), 0) / all.length);
      const arch = Plan.summaryLine(Profile.load(), Profile.stats(), Profile.listJournal());
      $('tStats').innerHTML =
        '<span class="stat"><b>' + week.length + '</b> 次/本周</span>' +
        '<span class="stat"><b>' + rate + '%</b> 平均完成</span>' +
        '<span class="stat"><b>' + secs + '</b> 秒平均用时</span>' +
        '<span class="stat arch">' + escapeHtml(arch) + '</span>';
    }
    renderRecords();

    $('tCsv').addEventListener('click', () =>
      download('礼仪练习记录.csv', Records.toCSV(), 'text/csv;charset=utf-8'));
    $('tJson').addEventListener('click', () =>
      download('礼仪练习记录.json', Records.toJSON(), 'application/json'));
    $('tClear').addEventListener('click', () => {
      if (!confirm('清空全部学习记录？此操作不可撤销。')) return;
      Records.clear();
      renderRecords();
    });
    $('tCopySummary').addEventListener('click', async () => {
      const lines = [].slice.call($('tSummary').querySelectorAll('li')).map(li => '· ' + li.textContent);
      if (!lines.length) return;
      const text = '课堂小结\n' + lines.join('\n');
      const btn = $('tCopySummary');
      try {
        await navigator.clipboard.writeText(text);
        btn.textContent = '已复制 ✓';
      } catch (e) {
        const ta = document.createElement('textarea');
        ta.value = text;
        document.body.appendChild(ta);
        ta.select();
        try { document.execCommand('copy'); btn.textContent = '已复制 ✓'; } catch (e2) {}
        document.body.removeChild(ta);
      }
      setTimeout(() => { btn.textContent = '复制小结'; }, 1600);
    });

    const box = $('tScripts');
    C.scripts.forEach(s => {
      const b = document.createElement('button');
      b.className = 't-sc';
      b.dataset.id = s.id;
      b.innerHTML = '<div class="tt">' + s.icon + ' ' + s.title + '</div>' +
        '<div class="gl">目标：' + s.goal + '</div>';
      b.addEventListener('click', () => {
        document.querySelectorAll('.t-sc').forEach(x => x.classList.toggle('is-on', x === b));
        post({ type: 'control', action: 'start', scriptId: s.id });
        $('tConn').textContent = '已发送「' + s.title + '」到儿童端';
      });
      box.appendChild(b);
    });

    $('tPause').addEventListener('click', () => post({ type: 'control', action: 'pause' }));
    $('tResume').addEventListener('click', () => post({ type: 'control', action: 'resume' }));
    $('tReset').addEventListener('click', () => post({ type: 'control', action: 'reset' }));
    $('tSend').addEventListener('click', () => {
      const v = $('tInput').value.trim();
      if (!v) return;
      post({ type: 'control', action: 'takeover', text: v });
      $('tInput').value = '';
    });
    $('tInput').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') $('tSend').click();
    });

    let lastTurns = 0;
    onMsg((msg) => {
      if (msg.type !== 'state') return;
      const s = msg.s;
      if (!s) {
        $('tMirror').innerHTML = '<div class="t-empty">儿童端还没有开始练习。</div>';
        return;
      }
      $('tConn').textContent = '已连接 · ' + (s.finished ? '本轮已结束' : (s.paused ? '已暂停' : '进行中'));
      $('tMirror').innerHTML =
        '<div class="t-item"><div class="h">第 ' + s.idx + ' / ' + s.total + ' 环节 · 目标：' +
        escapeHtml(s.nodeGoal || s.goal) + '</div>' + escapeHtml(s.scene) + '</div>';

      const tl = $('tTimeline');
      if (s.turns.length !== lastTurns) {
        lastTurns = s.turns.length;
        tl.innerHTML = '';
        s.turns.forEach(t => {
          const d = document.createElement('div');
          d.className = 't-item ' + (t.role === 'child' ? 'child' : 'ai');
          d.innerHTML =
            '<div class="h">' + (t.role === 'child' ? '孩子' : '小老师') +
            (t.intent ? ' · 意图：' + escapeHtml(t.intent) : '') +
            (t.mode ? ' · ' + (t.mode === 'model' ? '模型' : '规则') : '') + '</div>' +
            escapeHtml(t.text) +
            (t.flag ? '<div class="f">标记：' + escapeHtml(t.flag) + '</div>' : '');
          tl.appendChild(d);
        });
        tl.scrollTop = tl.scrollHeight;
      }

      const sm = $('tSummary');
      if (s.finished && s.summary) {
        sm.innerHTML = '<ul>' + s.summary.map(x => '<li>' + escapeHtml(x) + '</li>').join('') + '</ul>';
        renderRecords();
      }
    });
  }

  /* =========================================================
     儿童端接收教师指令
  ========================================================= */
  function setPaused(v, note) {
    paused = v;
    const comp = $('composer');
    if (comp) comp.classList.toggle('is-paused', v);
    const inp = $('childInput');
    if (inp) inp.disabled = v;
    const btn = $('btnSend');
    if (btn) btn.disabled = v;
    if (note) addMsg('sys', note);
  }

  function initChildSync() {
    onMsg((msg) => {
      if (msg.type !== 'control') return;
      if (msg.action === 'start') { showView('story'); startScript(msg.scriptId); }
      if (msg.action === 'pause') { setPaused(true, '老师暂停了一下，我们等一等。'); pushState(); }
      if (msg.action === 'resume') { setPaused(false, '好的，我们继续。'); pushState(); }
      if (msg.action === 'reset') { startScript(session ? session.scriptId : C.scripts[0].id); }
      if (msg.action === 'takeover' && msg.text) {
        addMsg('teacher', msg.text, '老师接管');
        speak(msg.text);
        pushState();
      }
    });
  }

  /* =========================================================
     启动
  ========================================================= */
  if (isTeacher) {
    initTeacher();
  } else {
    renderCards();
    paintChipCounts();
    renderDaily();
    renderScripts();
    renderDrawScenes();
    renderTags();
    initGrow();
    showView('cards');
    initChildSync();

    if (localStorage.getItem('liyi.onboard') !== '1') {
      $('onboard').hidden = false;
    }
    $('onboardOk').addEventListener('click', () => {
      $('onboard').hidden = true;
      localStorage.setItem('liyi.onboard', '1');
    });
  }
})();
