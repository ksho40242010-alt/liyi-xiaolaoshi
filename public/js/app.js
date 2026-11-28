/* 應用邏輯：圖卡 / 情境互動 / 繪畫 / 教師端 */
(function () {
  'use strict';
  const C = window.CONTENT;
  const E = window.Engine;
  const J = window.Joy;
  const $ = (id) => document.getElementById(id);

  /* ---------------- 朗讀 ---------------- */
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
    } catch (e) { /* 忽略：部分瀏覽器不支持 */ }
  }

  /* ---------------- 廣播總線 ---------------- */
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

  /* ---------------- 角色與視圖 ---------------- */
  const params = new URLSearchParams(location.search);
  const isTeacher = params.get('role') === 'teacher';
  const DEBUG = params.get('debug') === '1';
  let currentView = 'home';

  function showView(name) {
    currentView = name;
    ['home', 'cards', 'story', 'draw', 'grow', 'chat'].forEach(v => {
      const sec = $('view-' + v);
      if (sec) sec.hidden = (v !== name);
    });
    document.querySelectorAll('#tabs .tab').forEach(t => {
      t.classList.toggle('is-on', t.dataset.view === name);
    });
    if (name === 'cards' && typeof renderDaily === 'function') renderDaily();
    if (name === 'chat' && typeof initFreeChat === 'function') initFreeChat();
  }
  document.querySelectorAll('#tabs .tab').forEach(t => {
    t.addEventListener('click', () => { J.sfx.tap(); showView(t.dataset.view); });
  });

  /* 首頁入口卡 / 主按鈕：點一下切到對應功能 */
  document.querySelectorAll('[data-go]').forEach(el => {
    el.addEventListener('click', () => {
      const to = el.dataset.go;
      if (!to) return;
      if (J.sfx && J.sfx.tap) J.sfx.tap();
      showView(to);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  });

  /* 聲音 / 動效開關：對聲光敏感的孩子可以一鍵關掉 */
  function paintJoy() {
    const s = J.get();
    const bs = $('btnSound');
    const bm = $('btnMotion');
    if (bs) {
      bs.textContent = s.sound ? '🔊' : '🔇';
      bs.setAttribute('aria-pressed', s.sound ? 'true' : 'false');
      bs.title = s.sound ? '聲音：開（點擊關閉）' : '聲音：關（點擊打開）';
    }
    if (bm) {
      bm.textContent = s.motion ? '✨' : '✧';
      bm.setAttribute('aria-pressed', s.motion ? 'true' : 'false');
      bm.title = s.motion ? '動效：開（點擊關閉）' : '動效：關（點擊打開）';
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

  /* ---------------- 大字 / 離線模式 ---------------- */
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
    if (ruleForced) { b.textContent = '離線模式'; b.classList.remove('model'); return; }
    if (mode === 'model') { b.textContent = '模型模式'; b.classList.add('model'); }
    else if (mode === 'ready') { b.textContent = '模型就緒'; b.classList.add('model'); }
    else { b.textContent = '規則模式'; b.classList.remove('model'); }
  }
  E.forceRuleMode(ruleForced);
  paintBadge('rule');
  /* 探測後端是否配好模型，避免徽標誤導 */
  let serverOk = false;
  let serverModel = '';
  let serverProvider = '';
  let serverModelConfigured = false;
  fetch('api/health').then(r => r.json()).then(d => {
    serverOk = true;
    serverModel = (d && d.model) || '';
    serverProvider = (d && d.provider) || '';
    serverModelConfigured = !!(d && d.modelConfigured);
    if (d && d.modelConfigured && !ruleForced) paintBadge('ready');
    refreshApiStatus();
    loadApiCfg();
  }).catch(() => {
    /* 沒有服務器（GitHub Pages / 純靜態）：直接進離線模式 */
    if (window.Engine && E.setStatic) E.setStatic(true);
    paintBadge('rule');
    const b = $('modeBadge');
    if (b) { b.textContent = '離線版'; b.title = '當前是純靜態版：規則模式 + 本地知識庫'; }
  });
  $('btnRule').addEventListener('click', () => {
    const next = !(localStorage.getItem('liyi.rule') === '1');
    localStorage.setItem('liyi.rule', next ? '1' : '0');
    E.forceRuleMode(next);
    paintBadge('rule');
    $('btnRule').textContent = next ? '聯網' : '離線';
  });
  $('btnRule').textContent = ruleForced ? '聯網' : '離線';

  /* =========================================================
     圖卡
  ========================================================= */
  let levelFilter = 'all';
  function renderCards() {
    const grid = $('cardGrid');
    grid.innerHTML = '';
    C.topics.filter(t => levelFilter === 'all' || t.level === levelFilter).forEach(t => {
      const b = document.createElement('button');
      b.className = 'card';
      const a = window.SceneArt ? SceneArt.forTopic(t.name) : null;
      b.innerHTML =
        '<span class="ico"><img src="assets/icons/' + t.id + '.svg" alt="" loading="lazy">' +
        (a ? '<img class="ico-art" src="' + a.src + '" alt="' + a.alt + '" loading="lazy">' : '') + '</span>' +
        '<span class="lvl ' + t.level.toLowerCase() + '">' + (t.level === 'P0' ? '先學' : '進階') + '</span>' +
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
    if (chips[1]) chips[1].textContent = '先學這 ' + p0 + ' 個';
    if (chips[2]) chips[2].textContent = '再學這 ' + p1 + ' 個';
  }

  /* ---------------- 今天的小任務 / 星星 / 徽章 ---------------- */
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
    head.innerHTML = '<div><div class="daily-title">今天的小任務</div>' +
      '<div class="daily-sub">做完一項就打個勾，一天三個就夠了</div></div>' +
      '<div class="daily-stars">⭐ ' + v.stars + '</div>';
    box.appendChild(head);

    const list = document.createElement('div');
    list.className = 'daily-list';
    v.tasks.forEach((t) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'daily-item' + (t.done ? ' done' : '');
      b.innerHTML = '<span class="ic"><img src="assets/icons/' + t.id + '.svg" alt=""></span>' +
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
    sp.textContent = Speech.supported ? '🎤 我來說一遍' : (Speech.recordSupported ? '🎤 我來說一遍（聽音量）' : '🎤 這台設備不能錄音');
    sp.onclick = async () => {
      out.textContent = '在聽……慢慢說就好';
      J.sfx.tap();
      if (Speech.supported) {
        const r = await Speech.listen(t.sentence);
        if (!r.ok) {
          if (Speech.recordSupported && (r.reason === 'network' || r.reason === 'service-not-allowed')) {
            const v = await Speech.recordCheck({ maxMs: 4000 });
            if (v.ok) {
              if (v.peakDb < -42) out.textContent = '聲音有點小，靠近一點再說';
              else if (v.voicedMs < 500) out.textContent = '再說長一點點試試';
              else { out.textContent = '聽到了，再來一次'; J.sfx.good(); }
              return;
            }
          }
          out.textContent = r.reason === 'no-speech' ? '沒聽到聲音，再靠近一點試試' : '沒有聽清，再試一次好嗎？';
          return;
        }
        paintMarks(r.marks);
        if (r.ratio >= 0.85) {
          out.textContent = '讀得很清楚！';
          J.sfx.good();
          trackSpoken();
        } else if (r.ratio >= 0.6) {
          const miss = r.missing.slice(0, 3).join('');
          out.textContent = '聽到了。這幾個字再慢一點：' + miss;
          J.sfx.pop();
          if (miss) setTimeout(() => Speech.demo(miss, 0.6), 400);
        } else {
          out.textContent = '我們聽一遍，再一起說一次';
          J.sfx.pop();
          Speech.demo(t.sentence, 0.6);
        }
        return;
      }
      if (Speech.recordSupported) {
        const r = await Speech.recordCheck({ maxMs: 4000 });
        if (!r.ok) { out.textContent = '請先允許使用麥克風'; return; }
        if (r.peakDb < -42) out.textContent = '聲音有點小，靠近一點再說';
        else if (r.voicedMs < 500) out.textContent = '再說長一點點試試';
        else { out.textContent = '聽到了，再來一次'; J.sfx.good(); }
        return;
      }
      out.textContent = '這台設備不支持錄音，可以先用手指着讀';
    };

    const slow = $('mSlow');
    if (slow) slow.onclick = () => { J.sfx.tap(); Speech.demo(t.sentence, 0.62); };

    const md = $('mDone');
    if (md && window.Play) {
      const task = Play.view().tasks.filter((x) => x.id === t.id)[0];
      const doneNow = !!(task && task.done);
      md.disabled = doneNow;
      md.textContent = doneNow ? '今天這項已完成 ✅' : '我做到了 ✓';
      md.onclick = () => {
        const r = Play.complete(t.id);
        if (r.star) {
          J.sfx.star();
          starPop('⭐ +1');
          md.disabled = true;
          md.textContent = '今天這項已完成 ✅';
          renderDaily();
          toastBadges(r.badges);
        } else if (r.task && r.already) {
          md.disabled = true;
          md.textContent = '今天這項已完成 ✅';
        } else {
          J.sfx.good();
          starPop('記下來了');
        }
      };
    }

    $('modal').hidden = false;
    speak(t.sentence);
  }

  function toastBadges(list) {
    (list || []).forEach((b) => starPop(b.icon + ' 解鎖：' + b.name));
  }
  $('modalClose').addEventListener('click', () => { $('modal').hidden = true; });
  $('modal').addEventListener('click', (e) => { if (e.target === $('modal')) $('modal').hidden = true; });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !$('modal').hidden) $('modal').hidden = true;
  });

  /* =========================================================
     情境互動
  ========================================================= */
  let session = null;
  let paused = false;
  let runStartedAt = 0;
  let spokenCount = 0;
  let savedThisRun = false;

  function trackSpoken() { spokenCount += 1; }

  /* 一次練習結束後落一條學習記錄（只存本機） */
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
      const a = window.SceneArt ? SceneArt.forScript(s.id) : null;
      b.innerHTML =
        (a ? '<div class="sc-art"><img src="' + a.src + '" alt="' + a.alt + '" loading="lazy"></div>' : '') +
        '<div class="tt">' + s.title + '</div>' +
        '<div class="gl">目標：' + s.goal + '</div>' +
        '<div class="mt">約 ' + s.minutes + ' 分鐘 · ' + Object.keys(s.nodes).length + ' 個環節</div>';
      b.addEventListener('click', () => startScript(s.id));
      grid.appendChild(b);
    });
  }

  /* 語音提示：先說對方剛剛的話（如果有），再讀新場景，最後問一句。
     不識字的小朋友主要靠這一串聽著跟上。 */
  function speakScene(lead, withHint) {
    const node = E.nodeOf(session.scriptId, session.nodeId);
    if (!node) return;
    const parts = [];
    if (lead) parts.push(lead);
    parts.push(node.scene);
    if (withHint && node.hints && node.hints[0]) parts.push('你可以說：' + node.hints[0]);
    else parts.push('想一想，你可以怎麼說呢？');
    if (window.Voice && Voice.speakList) Voice.speakList(parts);
    else { parts.forEach(p => speak(p)); }
  }

  function startScript(id) {
    session = E.createSession(id);
    if (!session) return;
    lastArtTag = '';
    J.sfx.open();
    setPaused(false);
    runStartedAt = Date.now();
    spokenCount = 0;
    savedThisRun = false;
    $('storyPicker').hidden = true;
    $('storyRun').hidden = false;
    $('chatLog').innerHTML = '';
    $('runGoal').textContent = '目標：' + session.goal;
    renderStage();
    renderHints();
    pushState();
    speakScene();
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
    if (window.SceneArt) {
      const a = SceneArt.forScript(scriptId);
      if (box.getAttribute('data-tag') === a.tag) return;
      box.setAttribute('data-tag', a.tag);
      box.innerHTML = '<img class="stage-art" src="' + a.src + '" alt="' + a.alt + '" loading="lazy">';
      return;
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
    $('runProgress').textContent = '第 ' + idx + ' / ' + ids.length + ' 個環節';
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
    /* 不知道下一步做什麼的孩子，需要有人指一下 */
    if (withPulse && bar.firstChild) J.pulse(bar.firstChild);
  }

  let lastArtTag = '';

  function addMsg(role, text, meta, opts) {
    const o = opts || {};
    const wrap = document.createElement('div');
    wrap.className = 'msg ' + role;
    const who = role === 'child' ? '我' : (role === 'teacher' ? '老師' : (o.who || '小老師'));
    let art = null;
    if (role === 'ai' && window.SceneArt && o.art !== false) {
      art = SceneArt.forReply(text, o.tag || null, lastArtTag);
      lastArtTag = art.tag;
    }
    wrap.innerHTML =
      (art ? '<div class="msg-art"><img src="' + art.src + '" alt="' + art.alt + '" loading="lazy"></div>' : '') +
      '<div><div class="who">' + who + '</div>' +
      '<div class="bubble"><span class="txt"></span>' +
      (role === 'ai' ? ' <button class="read" title="聽一遍">🔈</button>' : '') +
      '<div class="meta"></div></div></div>';

    const txtEl = wrap.querySelector('.txt');
    const metaEl = wrap.querySelector('.meta');
    /* 老師在調試時纔看得到「規則/模型 · 多少毫秒」，孩子那邊保持乾淨 */
    if (DEBUG && meta) metaEl.textContent = meta;

    if (o.type && role === 'ai') J.typewriter(txtEl, text);
    else txtEl.textContent = text;

    const rd = wrap.querySelector('.read');
    if (rd) rd.addEventListener('click', () => { J.sfx.tap(); speak(text); });
    (o.box || $('chatLog')).appendChild(wrap);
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
    if (paused) { addMsg('sys', '老師暫停了一下，我們等一等。'); return; }
    input.value = '';
    addMsg('child', text, '');
    J.sfx.send();
    const r = await E.reply(session, text);

    let meta = '';
    if (r.mode === 'model') meta = '模型 · ' + r.latency + 'ms';
    else if (r.downgraded) meta = '規則 · 已降級 · ' + r.latency + 'ms';
    else meta = '規則 · ' + r.latency + 'ms';
    addMsg('ai', r.text, meta, { type: true, tag: window.SceneArt ? SceneArt.forIntent(r.intent) : null });
    paintBadge(r.mode);
    if (window.Anim) Anim.talk('ai');

    if (r.flag === 'blocked' || r.flag === 'offtopic') J.sfx.oops();

    if (session.finished) {
      speak(r.text);
      addMsg('sys', '這個情境練完了，做得不錯！可以換一個情境繼續。');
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
      /* 換了新場景：把對方那句、新場景、追問一起讀出來 */
      if (r.advanceTo) speakScene(r.text);
      else speak(r.text);
    }
    pushState();
  }

  $('btnSend').addEventListener('click', send);

  /* 語音輸入：說一句，自動填進輸入框並送出（劇情進行中） */
  if ($('btnMic')) {
    $('btnMic').addEventListener('click', async () => {
      const btn = $('btnMic');
      if (!Speech.supported) {
        addMsg('sys', '這台設備的瀏覽器不支持語音輸入，先用手打也可以。');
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
        if (r.reason === 'not-allowed') addMsg('sys', '需要麥克風權限，允許一次就可以。');
        else if (r.reason === 'network' || r.reason === 'service-not-allowed') addMsg('sys', '語音輸入需要連網，現在先用手打也可以。');
        else if (r.reason === 'no-speech' || r.reason === 'aborted') addMsg('sys', '沒聽到，再說一次好嗎？');
        else addMsg('sys', '沒有聽清，再說一次好嗎？');
        return;
      }
      const text = (r.text || '').trim();
      if (!text) { addMsg('sys', '沒聽清，再說一次好嗎？'); return; }
      $('childInput').value = text;
      J.sfx.good();
      if ($('storyRun') && !$('storyRun').hidden && !paused) {
        setTimeout(() => { if (!paused) send(); }, 280);
      } else {
        J.pulse($('btnSend'));
      }
    });
  }
  /* 點一下場景文字，再聽一遍（小朋友常要求重複） */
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

  /* 再聽一次：場景 + 這一步可以怎麼說 */
  if ($('btnReadStage')) {
    $('btnReadStage').addEventListener('click', () => {
      if (!session) return;
      J.sfx.tap();
      speakScene(null, true);
    });
  }

  /* ---------------- 自由對話：小禮 ---------------- */
  const FREE_HINTS = ['我可以一起玩嗎？', '我想借鉛筆用一下', '同學在哭，我可以說什麼？', '我生氣了，怎麼辦？'];
  const freeHistory = [];
  let freeInited = false;
  let aiScene = null;

  function initFreeChat() {
    if (freeInited) return;
    freeInited = true;
    const log = $('freeChatLog');
    if (log && !log.children.length) {
      addMsg('ai', (E.PERSONA && E.PERSONA.intro) || '我是小禮，你有什麼想問的都可以問我。',
        '', { box: log, who: (E.PERSONA && E.PERSONA.name) || '小禮', tag: 'hello' });
    }
    renderFreeHints();
    loadApiCfg();
  }

  function startAiScene(s) {
    aiScene = s;
    showView('chat');
    const log = $('freeChatLog');
    if (!log) return;
    log.innerHTML = '';
    freeHistory.length = 0;
    if ($('aiSceneBanner')) {
      $('aiSceneBanner').hidden = false;
      $('aiSceneTitle').textContent = s.title;
      $('aiSceneGoal').textContent = s.goal ? ' · ' + s.goal : '';
    }
    addMsg('ai', s.opener, '', { box: log, who: (E.PERSONA && E.PERSONA.name) || '小禮', tag: s.tag });
    freeHistory.push({ role: 'assistant', content: s.opener });
    if ($('freeInput')) $('freeInput').focus();
  }

  function endAiScene() {
    aiScene = null;
    if ($('aiSceneBanner')) $('aiSceneBanner').hidden = true;
    const log = $('freeChatLog');
    if (log) log.innerHTML = '';
    freeHistory.length = 0;
    if (log) {
      addMsg('ai', (E.PERSONA && E.PERSONA.intro) || '我是小禮，你有什麼想問的都可以問我。',
        '', { box: log, who: (E.PERSONA && E.PERSONA.name) || '小禮', tag: 'hello' });
    }
  }

  function renderFreeHints() {
    const bar = $('freeHints');
    if (!bar) return;
    bar.innerHTML = '';
    FREE_HINTS.forEach(h => {
      const b = document.createElement('button');
      b.className = 'hint-btn';
      b.type = 'button';
      b.textContent = h;
      b.addEventListener('click', () => {
        $('freeInput').value = h;
        J.sfx.tap();
        speak(h);
        setTimeout(freeSend, 500);
      });
      bar.appendChild(b);
    });
  }

  async function freeSend() {
    const input = $('freeInput');
    const text = (input.value || '').trim();
    if (!text) return;
    input.value = '';
    const log = $('freeChatLog');
    const who = (E.PERSONA && E.PERSONA.name) || '小禮';
    addMsg('child', text, '', { box: log });
    const btn = $('btnFreeSend');
    const oldLabel = btn.textContent;
    btn.disabled = true;
    btn.textContent = '小禮想着…';
    let r;
    try {
      r = await E.freeChat(text, { history: freeHistory, system: aiScene ? aiScene.system : undefined });
    } catch (e) {
      r = { text: '我剛剛沒聽清楚，你再說一次好嗎？', source: 'error' };
    }
    addMsg('ai', r.text, '', { box: log, who: who, type: true });
    speak(r.text);
    freeHistory.push({ role: 'user', content: text }, { role: 'assistant', content: r.text });
    if (freeHistory.length > 12) freeHistory.splice(0, freeHistory.length - 12);
    btn.disabled = false;
    btn.textContent = oldLabel;
  }

  if ($('btnFreeSend')) $('btnFreeSend').addEventListener('click', freeSend);
  if ($('btnAiSceneEnd')) $('btnAiSceneEnd').addEventListener('click', () => { J.sfx.tap(); endAiScene(); });
  if ($('btnAiScene')) $('btnAiScene').addEventListener('click', async () => {
    const btn = $('btnAiScene');
    const old = btn.textContent;
    btn.disabled = true;
    btn.textContent = '小禮想着…';
    const r = await E.generateScene();
    btn.disabled = false;
    btn.textContent = old;
    if (!r || !r.ok) {
      starPop('要先連線模型；或先用內建情境');
      if ($('aiSceneNote')) $('aiSceneNote').textContent = '生成失敗：' + ((r && r.error) || '未知') + '（可先用內建 34 個情境）';
      return;
    }
    if ($('aiSceneNote')) $('aiSceneNote').textContent = '已生成：' + r.title;
    startAiScene(r);
  });
  if ($('freeInput')) $('freeInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') freeSend(); });
  if ($('btnFreeMic')) $('btnFreeMic').addEventListener('click', async () => {
    const btn = $('btnFreeMic');
    if (!window.Speech || !Speech.supported) {
      addMsg('sys', '這台裝置不支援語音輸入，用手打也可以。', '', { box: $('freeChatLog') });
      return;
    }
    if (btn.classList.contains('rec')) { Speech.stop(); return; }
    btn.classList.add('rec');
    try {
      const r = await Speech.listenFree({ timeoutMs: 7000, onPartial: t => { if (t) $('freeInput').value = t; } });
      if (r.ok && r.text) { $('freeInput').value = r.text; freeSend(); return; }
    } catch (e) { /* ignore */ }
    btn.classList.remove('rec');
  });

  /* 連線設定（老師用） */
  const API_PRESETS = {
    deepseek: { provider: 'openai', base: 'https://api.deepseek.com', model: 'deepseek-chat' },
    huawei: { provider: 'openai', base: 'https://api.modelarts-maas.com/v2', model: 'deepseek-v4.1-flash-1017' },
    openai: { provider: 'openai', base: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
    gemini: { provider: 'openai', base: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-2.0-flash' },
    anthropic: { provider: 'anthropic', base: 'https://api.anthropic.com', model: 'claude-3-5-sonnet-latest' }
  };

  function refreshApiStatus() {
    const box = $('apiStatus');
    if (!box) return;
    const c = (E.apiCfg && E.apiCfg()) || {};
    const online = (typeof navigator === 'undefined') || navigator.onLine !== false;
    let text = '';
    let cls = 'warn';
    if (!online) { text = '離線中：小禮只會用小知識庫回答'; cls = 'off'; }
    else if (c.endpoint) { text = '已連線：代理端點'; cls = 'on'; }
    else if (c.key && c.base) {
      const name = c.provider === 'anthropic' ? 'Claude' : (c.model || '模型');
      text = '已連線：' + name; cls = 'on';
    } else if (serverOk && serverModelConfigured) {
      const label = serverProvider === 'huawei-maas' ? '華為雲 MaaS' : '伺服器模型';
      text = '預設：' + label + (serverModel ? '（' + serverModel + '）' : ''); cls = 'on';
    } else { text = '未連線：先用小知識庫；貼上 Key 就能用模型'; cls = 'warn'; }
    box.textContent = text;
    box.className = 'api-status ' + cls;
  }

  function loadApiCfg() {
    const c = (E.apiCfg && E.apiCfg()) || {};
    if ($('apiEndpoint')) $('apiEndpoint').value = c.endpoint || '';
    if ($('apiBase')) $('apiBase').value = c.base || '';
    if ($('apiKey')) $('apiKey').value = c.key || '';
    if ($('apiModel')) $('apiModel').value = c.model || '';
    if ($('apiProvider')) $('apiProvider').value = c.provider || 'openai';
    if ($('apiDefaultNote')) {
      const label = serverProvider === 'huawei-maas' ? '華為雲 MaaS' : '伺服器模型';
      $('apiDefaultNote').textContent = serverOk
        ? (serverModelConfigured
          ? '下面留空 = 使用伺服器預設：' + label + (serverModel ? '（' + serverModel + '）' : '')
          : '伺服器尚未配置模型；下面留空會先用內建知識庫')
        : '下面留空 = 使用伺服器預設模型（需部署在伺服器上）';
    }
    if ($('apiPreset')) {
      let preset = '';
      Object.keys(API_PRESETS).forEach(k => {
        if (API_PRESETS[k].base === c.base && API_PRESETS[k].model === c.model) preset = k;
      });
      $('apiPreset').value = preset;
    }
  }

  function saveApiCfg() {
    const cfg = {
      endpoint: ($('apiEndpoint').value || '').trim(),
      provider: ($('apiProvider').value || 'openai'),
      base: ($('apiBase').value || '').trim(),
      key: ($('apiKey').value || '').trim(),
      model: ($('apiModel').value || '').trim()
    };
    E.setApiCfg(cfg);
    return cfg;
  }

  if ($('apiPreset')) $('apiPreset').addEventListener('change', () => {
    const p = API_PRESETS[$('apiPreset').value];
    if (!p) return;
    if ($('apiProvider')) $('apiProvider').value = p.provider;
    if ($('apiBase')) $('apiBase').value = p.base;
    if ($('apiModel')) $('apiModel').value = p.model;
    if ($('apiTestMsg')) { $('apiTestMsg').textContent = ''; $('apiTestMsg').className = 'api-test'; }
  });

  if ($('btnApiReset')) $('btnApiReset').addEventListener('click', () => {
    E.setApiCfg({});
    if ($('apiEndpoint')) $('apiEndpoint').value = '';
    if ($('apiBase')) $('apiBase').value = '';
    if ($('apiKey')) $('apiKey').value = '';
    if ($('apiModel')) $('apiModel').value = '';
    if ($('apiPreset')) $('apiPreset').value = '';
    loadApiCfg();
    refreshApiStatus();
    starPop('已改用伺服器預設');
    J.sfx.good();
  });

  if ($('btnApiOpen')) $('btnApiOpen').addEventListener('click', () => {
    const box = $('apiBox');
    if (!box) return;
    box.hidden = false;
    loadApiCfg();
    refreshApiStatus();
    box.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  });
  if ($('btnApiClose')) $('btnApiClose').addEventListener('click', () => { $('apiBox').hidden = true; });
  if ($('btnApiSave')) $('btnApiSave').addEventListener('click', () => {
    saveApiCfg();
    $('apiBox').hidden = true;
    refreshApiStatus();
    starPop('已儲存，這台裝置會記住');
    J.sfx.good();
  });
  if ($('btnApiTest')) $('btnApiTest').addEventListener('click', async () => {
    const btn = $('btnApiTest');
    const old = btn.textContent;
    btn.disabled = true;
    btn.textContent = '測試中…';
    saveApiCfg();
    const r = await E.testApi();
    btn.disabled = false;
    btn.textContent = old;
    if ($('apiTestMsg')) {
      $('apiTestMsg').textContent = r.ok ? ('連線成功：' + (r.text || 'OK')) : ('連線失敗：' + (r.error || '未知錯誤') + (r.hint ? '\n' + r.hint : ''));
      $('apiTestMsg').className = 'api-test ' + (r.ok ? 'on' : 'off');
    }
    refreshApiStatus();
  });
  if (typeof window !== 'undefined' && window.addEventListener) {
    window.addEventListener('online', refreshApiStatus);
    window.addEventListener('offline', refreshApiStatus);
  }
  refreshApiStatus();

  /* 練完的獎勵畫面：孩子看得懂的三顆星 + 兩個選擇，不寫任何評語 */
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
      '<p>「' + escapeHtml(s ? s.title : '') + '」練完了</p>' +
      '<div class="row">' +
      '<button class="primary" id="rwAgain">再來一次</button>' +
      '<button class="ghost" id="rwNext">換個情境</button>' +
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
     繪畫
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
    (a, b, c) => '我看到你畫了「' + a + '」和「' + b + '」，還有「' + c + '」。如果你就在旁邊，你覺得他心裡現在可能在想什麼？',
    (a, b, c) => '畫得很清楚。你說這裡有「' + a + '」，那旁邊的「' + b + '」會讓別人感覺怎麼樣呢？',
    (a, b, c) => '好，畫面裡有「' + a + '」「' + b + '」「' + c + '」。如果在這張畫上加一句話，你想讓誰來說？說什麼？'
  ];

  $('btnAsk').addEventListener('click', () => {
    if (pickedTags.length !== 3) return;
    J.sfx.good();
    const q = QA[Math.floor(Math.random() * QA.length)](pickedTags[0], pickedTags[1], pickedTags[2]);
    const slogan = C.slogans[currentScene.id] || '';
    const box = $('askResult');
    box.hidden = false;
    box.innerHTML =
      '<div class="q">小老師問：' + escapeHtml(q) + ' <button class="read" id="btnReadQ">🔈</button></div>' +
      '<div class="slogan">這句可以說：<b>' + escapeHtml(slogan) + '</b> <button class="read" id="btnReadS">🔈</button></div>';
    $('btnReadQ').addEventListener('click', () => speak(q));
    $('btnReadS').addEventListener('click', () => speak(slogan));

    $('drillSentence').textContent = '「' + slogan + '」';
    $('drillOut').textContent = '';
    $('btnDrill').disabled = !Speech.supported;
    $('btnDrill').textContent = Speech.supported ? '🎤 我來說一遍' : '🎤 本設備不支持語音識別';
    $('drillBox').hidden = false;

    speak(q);
  });

  $('btnDrill').addEventListener('click', async () => {
    const target = C.slogans[currentScene.id] || '';
    const out = $('drillOut');
    out.textContent = '在聽……請說出上面這句話';
    const r = await Speech.listen(target);
    if (!r.ok) {
      out.textContent = '沒有聽清，再試一次好嗎？';
      return;
    }
    out.textContent = r.matched
      ? '聽到了：「' + r.text + '」 · 說得好，這一句你記住了'
      : '聽到了：「' + r.text + '」 · 再跟着讀一遍試試';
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
    a.download = '禮儀練習_' + currentScene.title + '.png';
    a.href = out.toDataURL('image/png');
    a.click();
  });

  /* =========================================================
     成長檔案
  ========================================================= */
  const INTEREST_OPTS = ['球類', '畫畫', '音樂', '汽車', '動物', '數字', '繪本', '拼圖'];
  const SENS_OPTS = ['噪音', '人多', '被注視', '觸摸', '變化'];

  function initGrow() {
    let profile = Profile.load();
    let journal = Profile.listJournal();

    const bandLabel = (b) => ({
      new: '第一次', practice: '練習中', support: '需支持', mastered: '已掌握'
    }[b] || b);
    const actLabel = (a) => ({ cards: '看圖卡', story: '情境互動', draw: '繪畫複習' }[a] || a);

    /* --- 多選 chips --- */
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

    /* --- 計劃 --- */
    function renderPlan() {
      const box = $('planList');
      const stats = Profile.stats();
      const plan = Plan.build(profile, stats, journal);
      box.innerHTML = '';

      const head = document.createElement('p');
      head.className = 'panel-note';
      head.textContent = plan.lowMood
        ? '最近幾次情緒偏緊，時長已自動縮短，最後一天改成繪畫。'
        : '依據「最近兩次的完成情況」排的，練完記一條就會跟着變。';
      box.appendChild(head);

      plan.days.forEach(d => {
        const el = document.createElement('div');
        el.className = 'plan-day';
        el.innerHTML =
          '<div class="hd"><span class="d">第 ' + d.day + ' 天</span>' +
          '<span class="tt">' + escapeHtml(d.topicName) + '</span>' +
          '<span class="tag">' + bandLabel(d.band) + '</span></div>' +
          '<div class="meta">' + actLabel(d.activity) + ' · ' + d.minutes +
          ' 分鐘 · 提示卡 ' + d.hints + ' 張</div>' +
          '<div class="why">' + escapeHtml(d.why) + '</div>' +
          '<ul>' + d.strategies.map(s => '<li>' + escapeHtml(s) + '</li>').join('') + '</ul>';

        const go = document.createElement('button');
        go.className = 'chip go';
        go.type = 'button';
        go.textContent = d.activity === 'story' ? '開始這個情境' : (d.activity === 'draw' ? '去畫畫' : '看圖卡');
        go.addEventListener('click', () => {
          J.sfx.tap();
          /* 順手把「今天記一條」的主題設成這一天的主題，練完記起來只要兩下 */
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

    /* --- 記錄 --- */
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
        box.innerHTML = '<div class="t-empty">還沒有記錄。第一次記錄之後，計劃纔會開始變化。</div>';
        return;
      }
      box.innerHTML = journal.slice(0, 8).map(e => {
        const name = Plan.topicName(e.topicId);
        const sup = e.support === 3 ? '獨立' : (e.support === 2 ? '提示後' : '需支持');
        const mood = e.mood === 3 ? '放鬆' : (e.mood === 2 ? '一般' : '緊張');
        return '<div class="jr"><span class="dt">' + e.date.slice(5) + '</span>' +
          '<span class="tag s' + e.support + '">' + name + ' · ' + sup + '</span>' +
          '<span class="tag">' + mood + '</span>' +
          (e.note ? '<span class="note">' + escapeHtml(e.note) + '</span>' : '') + '</div>';
      }).join('');
    }

    /* --- 週報 --- */
    function renderReport() {
      const r = Plan.report(profile, Profile.stats(), journal);
      const box = $('reportBox');
      if (!r.entries) {
        box.innerHTML = '<div class="t-empty">這一週還沒有記錄。</div>';
        return;
      }
      // 最近 7 天支持等級柱狀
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
          '%" title="' + d.key + ' 支持等級 ' + (d.avg ? d.avg.toFixed(1) : '無記錄') + '"></i>';
      }).join('');

      box.innerHTML =
        '<div class="report-kpi">' +
        '<div class="k"><b>' + r.days + '</b>天有練習</div>' +
        '<div class="k"><b>' + r.entries + '</b>條記錄</div>' +
        '<div class="k"><b>' + (r.avgSupport ? r.avgSupport.toFixed(1) : '—') + '</b>平均支持等級</div>' +
        '<div class="k"><b>' + r.topics.length + '</b>個主題</div>' +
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
      b.textContent = '已保存，計劃已更新 ✓';
      setTimeout(() => { b.textContent = '保存並生成一週計劃'; }, 1800);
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
      b.textContent = '記下了 ✓ 計劃已調整';
      setTimeout(() => { b.textContent = '記下來'; }, 1800);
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
      a.download = '個別化學習檔案_' + new Date().toISOString().slice(0, 10) + '.json';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    });

    $('btnPrintGrow').addEventListener('click', () => window.print());

    $('btnResetGrow').addEventListener('click', () => {
      if (!confirm('清空這個孩子的檔案和全部記錄？此操作不可撤銷。')) return;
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
     教師端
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
        box.innerHTML = '<div class="t-empty">還沒有記錄。完成一次練習後會自動保存。</div>';
        $('tStats').innerHTML = '';
        return;
      }
      box.innerHTML = all.slice(0, 8).map(r =>
        '<div class="t-rec">' +
        '<div class="h">' + Records.fmtTime(r.at) + '</div>' +
        '<div class="m"><b>' + escapeHtml(r.title) + '</b> · 完成 ' + r.done + '/' + r.total +
        ' · 提示 ' + r.hints + ' 次 · ' + r.seconds + ' 秒' +
        (r.spoken ? ' · 跟讀 ' + r.spoken + ' 次' : '') + '</div>' +
        '</div>').join('') +
        '<div class="t-rec-note">共 ' + all.length + ' 條記錄（只保存在本機）</div>';

      const week = all.filter(r => Date.now() - r.at < 7 * 864e5);
      const rate = Math.round(all.reduce((s, r) => s + (r.total ? r.done / r.total : 0), 0) / all.length * 100);
      const secs = Math.round(all.reduce((s, r) => s + (r.seconds || 0), 0) / all.length);
      const arch = Plan.summaryLine(Profile.load(), Profile.stats(), Profile.listJournal());
      $('tStats').innerHTML =
        '<span class="stat"><b>' + week.length + '</b> 次/本週</span>' +
        '<span class="stat"><b>' + rate + '%</b> 平均完成</span>' +
        '<span class="stat"><b>' + secs + '</b> 秒平均用時</span>' +
        '<span class="stat arch">' + escapeHtml(arch) + '</span>';
    }
    renderRecords();

    $('tCsv').addEventListener('click', () =>
      download('禮儀練習記錄.csv', Records.toCSV(), 'text/csv;charset=utf-8'));
    $('tJson').addEventListener('click', () =>
      download('禮儀練習記錄.json', Records.toJSON(), 'application/json'));
    $('tClear').addEventListener('click', () => {
      if (!confirm('清空全部學習記錄？此操作不可撤銷。')) return;
      Records.clear();
      renderRecords();
    });
    $('tCopySummary').addEventListener('click', async () => {
      const lines = [].slice.call($('tSummary').querySelectorAll('li')).map(li => '· ' + li.textContent);
      if (!lines.length) return;
      const text = '課堂小結\n' + lines.join('\n');
      const btn = $('tCopySummary');
      try {
        await navigator.clipboard.writeText(text);
        btn.textContent = '已複製 ✓';
      } catch (e) {
        const ta = document.createElement('textarea');
        ta.value = text;
        document.body.appendChild(ta);
        ta.select();
        try { document.execCommand('copy'); btn.textContent = '已複製 ✓'; } catch (e2) {}
        document.body.removeChild(ta);
      }
      setTimeout(() => { btn.textContent = '複製小結'; }, 1600);
    });

    const box = $('tScripts');
    C.scripts.forEach(s => {
      const b = document.createElement('button');
      b.className = 't-sc';
      b.dataset.id = s.id;
      b.innerHTML = '<div class="tt"><img class="t-sc-ico" src="assets/icons/sc-' + s.id + '.svg" alt=""> ' + s.title + '</div>' +
        '<div class="gl">目標：' + s.goal + '</div>';
      b.addEventListener('click', () => {
        document.querySelectorAll('.t-sc').forEach(x => x.classList.toggle('is-on', x === b));
        post({ type: 'control', action: 'start', scriptId: s.id });
        $('tConn').textContent = '已發送「' + s.title + '」到兒童端';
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
        $('tMirror').innerHTML = '<div class="t-empty">兒童端還沒有開始練習。</div>';
        return;
      }
      $('tConn').textContent = '已連接 · ' + (s.finished ? '本輪已結束' : (s.paused ? '已暫停' : '進行中'));
      $('tMirror').innerHTML =
        '<div class="t-item"><div class="h">第 ' + s.idx + ' / ' + s.total + ' 環節 · 目標：' +
        escapeHtml(s.nodeGoal || s.goal) + '</div>' + escapeHtml(s.scene) + '</div>';

      const tl = $('tTimeline');
      if (s.turns.length !== lastTurns) {
        lastTurns = s.turns.length;
        tl.innerHTML = '';
        s.turns.forEach(t => {
          const d = document.createElement('div');
          d.className = 't-item ' + (t.role === 'child' ? 'child' : 'ai');
          d.innerHTML =
            '<div class="h">' + (t.role === 'child' ? '孩子' : '小老師') +
            (t.intent ? ' · 意圖：' + escapeHtml(t.intent) : '') +
            (t.mode ? ' · ' + (t.mode === 'model' ? '模型' : '規則') : '') + '</div>' +
            escapeHtml(t.text) +
            (t.flag ? '<div class="f">標記：' + escapeHtml(t.flag) + '</div>' : '');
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
     兒童端接收教師指令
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
      if (msg.action === 'pause') { setPaused(true, '老師暫停了一下，我們等一等。'); pushState(); }
      if (msg.action === 'resume') { setPaused(false, '好的，我們繼續。'); pushState(); }
      if (msg.action === 'reset') { startScript(session ? session.scriptId : C.scripts[0].id); }
      if (msg.action === 'takeover' && msg.text) {
        addMsg('teacher', msg.text, '老師接管');
        speak(msg.text);
        pushState();
      }
    });
  }

  /* =========================================================
     啓動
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
    showView(new URLSearchParams(location.search).get('view') || 'home');
    initChildSync();

    if (localStorage.getItem('liyi.onboard') !== '1') {
      $('onboard').hidden = false;
    }
    $('onboardOk').addEventListener('click', () => {
      $('onboard').hidden = true;
      localStorage.setItem('liyi.onboard', '1');
    });
  }
  window.__liyiBooted = true;
})();
