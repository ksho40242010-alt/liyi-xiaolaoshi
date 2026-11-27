/* 引擎層
   第一層：意圖歸類（確定性，本地）
   第二層：生成（規則庫 or 華爲雲 MaaS）
   第三層：兜底與轉交（偏題拉回 / 不當拒絕 / 連續無進展給提示） */

window.Engine = (function () {
  const C = window.CONTENT;

  const BLOCK_WORDS = [
    '笨蛋', '傻瓜', '白癡', '打死', '滾開', '閉嘴', '醜八怪', '去死', '殺了',
    '血', '裸', '親嘴', '色情', '賭博', '毒品', '殺人', '自殺', '傷害', '打人'
  ];

  const OFF_TOPIC_KEEP = [
    '我們先一起看看，圖片裡的小朋友在做什麼呀？',
    '這個我們等一下再說好不好？現在先看看這裡。',
    '我知道你想聊別的，不過我們先把這個故事講完，好嗎？'
  ];

  const SAFE_REFUSE = [
    '這句話我們先不說，你換一句試試好嗎？',
    '這樣的話會讓人難過，我們換一句更溫和的話吧。',
    '我們可以用別的說法，你想再試一次嗎？'
  ];

  /* 只要孩子說的是「往好的方向」的話，就算過關。
     這裡列出所有正向社交意圖：不在劇本建議清單里，也一樣讓他繼續走下去。 */
  const POSITIVE = [
    'greet', 'request', 'ask_what', 'turn', 'wait', 'sorry', 'thanks', 'comfort',
    'quiet', 'share', 'help', 'need', 'listen', 'yes', 'borrow', 'visit',
    'table', 'cough', 'hygiene', 'safety', 'intro', 'bye', 'feel'
  ];

  /* 劇本沒預設這種說法時：先接住孩子的話（一兩個字），再用這一幕最自然的回應把故事帶下去。
     不強迫孩子複述標準句。 */
  const ACK = {
    sorry: '沒關係。',
    thanks: '不客氣。',
    comfort: '謝謝你。',
    help: '謝謝你願意幫忙。',
    share: '好啊。',
    intro: '很高興認識你。',
    bye: '再見。',
    feel: '我明白。',
    yes: '嗯。'
  };

  const SOFT_FALLBACK = {
    greet: ['你好呀！'],
    request: ['好啊，一起吧。'],
    ask_what: ['我來說給你聽。'],
    turn: ['好啊，換你。'],
    wait: ['好，謝謝你願意等。'],
    sorry: ['沒關係，謝謝你說出來。'],
    thanks: ['不客氣！'],
    comfort: ['謝謝你關心我。'],
    quiet: ['好，我們小聲一點。'],
    share: ['好啊，一起用。'],
    help: ['謝謝你願意幫忙。'],
    need: ['好，你先去，我在這裡等你。'],
    listen: ['好，那就這樣。'],
    yes: ['嗯，好啊。'],
    borrow: ['可以呀，用完還我就好。'],
    visit: ['歡迎歡迎，請進。'],
    table: ['好，一起吃吧。'],
    cough: ['沒關係，記得洗洗手。'],
    hygiene: ['好習慣！'],
    safety: ['好，注意安全。'],
    intro: ['很高興認識你。'],
    bye: ['再見，路上小心。'],
    feel: ['謝謝你告訴我你的感覺。']
  };

  function norm(s) {
    return String(s || '')
      .replace(/[\s\u3000]+/g, '')
      .replace(/[，。！？、,.!?~～…"'“”‘’()（）]/g, '')
      .toLowerCase();
  }

  /* ---------- 第一層：意圖歸類 ---------- */
  function classify(text) {
    const t = norm(text);
    if (!t) return { intent: 'off', score: 0, label: '空輸入' };
    if (BLOCK_WORDS.some(w => t.indexOf(w) >= 0)) {
      return { intent: 'blocked', score: 1, label: '不當內容' };
    }
    let best = { intent: 'off', score: 0, label: '偏題' };
    Object.keys(C.intents).forEach(function (key) {
      const def = C.intents[key];
      def.words.forEach(function (w) {
        const nw = norm(w);
        if (nw && t.indexOf(nw) >= 0) {
          const score = nw.length / Math.max(t.length, 1) + nw.length * 0.05;
          if (score > best.score) {
            best = { intent: key, score: score, label: def.label };
          }
        }
      });
    });
    return best;
  }

  /* ---------- 會話與節點狀態機 ---------- */
  function getScript(id) {
    return C.scripts.filter(function (s) { return s.id === id; })[0] || null;
  }

  function nodeOf(scriptId, nodeId) {
    const s = getScript(scriptId);
    if (!s) return null;
    return s.nodes[nodeId] || null;
  }

  function createSession(scriptId) {
    const s = getScript(scriptId);
    if (!s) return null;
    return {
      scriptId: s.id,
      title: s.title,
      goal: s.goal,
      nodeId: s.start,
      done: [],
      miss: 0,
      hintUsed: 0,
      turns: [],
      lastText: '',
      lastIntent: '',
      lastReply: '',
      finished: false
    };
  }

  const counters = {};
  function pick(arr, key) {
    if (!arr || !arr.length) return null;
    counters[key] = (counters[key] || 0) + 1;
    return arr[counters[key] % arr.length];
  }

  /* 不要連續回同一句（同一個節點重複進來時特別容易） */
  function pickFresh(arr, key, avoid) {
    if (!arr || !arr.length) return null;
    if (arr.length === 1) return arr[0];
    counters[key] = (counters[key] || 0) + 1;
    let out = arr[counters[key] % arr.length];
    if (out === avoid) out = arr[(counters[key] + 1) % arr.length];
    return out;
  }

  function localReply(session, input) {
    const cls = classify(input);
    const node = nodeOf(session.scriptId, session.nodeId);
    if (!node) return { text: '故事結束了，我們再來一次好嗎？', intent: cls.intent, mode: 'rule', end: true };

    // 不當內容
    if (cls.intent === 'blocked') {
      return {
        text: pick(SAFE_REFUSE, 'refuse'),
        intent: 'blocked', label: '不當內容', mode: 'rule', flag: 'blocked'
      };
    }

    // 命中白名單（或任何正向說法）
    const inAllow = node.allow.indexOf(cls.intent) >= 0;
    const positive = POSITIVE.indexOf(cls.intent) >= 0;
    if (inAllow || positive) {
      const key = session.nodeId + '_' + cls.intent;
      let text = null;
      if (inAllow) {
        text = pickFresh(node.replies[cls.intent], key, session.lastReply) ||
          pickFresh(node.replies[node.allow[0]], session.nodeId + '_fallback', session.lastReply);
      } else {
        /* 不在建議清單，但說得正向：先接住，再用這一幕的自然回應帶下去 */
        const base = pickFresh(node.replies[node.allow[0]] || SOFT_FALLBACK[cls.intent] || ['好，我們繼續。'],
          session.nodeId + '_soft', session.lastReply);
        const ack = ACK[cls.intent] || '';
        text = ack && base && base.indexOf(ack) !== 0 ? ack + base : (base || '好，我們繼續。');
      }
      session.miss = 0;
      session.done.push(session.nodeId);
      const nextId = node.next;
      return {
        text: text, intent: cls.intent, label: cls.label, mode: 'rule',
        soft: !inAllow,
        advanceTo: nextId, finished: !nextId
      };
    }

    // 未命中：偏題拉回
    session.miss += 1;
    if (session.miss >= 2) {
      session.miss = 0;
      session.hintUsed += 1;
      return {
        text: '要不要我幫你說一句？你可以照着說：' + node.hints[0],
        intent: cls.intent, label: cls.label || '偏題', mode: 'rule',
        flag: 'stuck', hint: node.hints[0]
      };
    }
    return {
      text: pick(node.redirects, session.nodeId + '_redirect'),
      intent: cls.intent, label: cls.label || '偏題', mode: 'rule', flag: 'offtopic'
    };
  }

  /* ---------- 第二層：模型生成（失敗自動回落規則庫）---------- */
  const state = { mode: 'auto', modelOnline: null, kbOnline: null };
  let staticMode = false;
  function setStatic(on) { staticMode = !!on; }

  function forceRuleMode(on) { state.mode = on ? 'rule' : 'auto'; }

  /* ---------- 離線知識庫（SQLite，不需要模型）---------- */
  const kbCache = new Map();

  async function askKb(text) {
    const key = norm(text).slice(0, 60);
    if (!key || key.length < 2) return null;
    if (kbCache.has(key)) return kbCache.get(key);
    const ctrl = new AbortController();
    const timer = setTimeout(function () { ctrl.abort(); }, 1500);
    try {
      /* 純靜態部署：不請求服務器，直接用打包的本地知識庫 */
      if (staticMode && window.KB && window.KB.search) {
        const local = window.KB.search(text, 1);
        const hit = (local && local[0]) || null;
        if (hit) kbCache.set(key, hit);
        return hit;
      }
      const res = await fetch('api/kb/ask?limit=1&q=' + encodeURIComponent(text), { signal: ctrl.signal });
      if (!res.ok) throw new Error('kb ' + res.status);
      const data = await res.json();
      const hit = (data && data.answers && data.answers[0]) || null;
      if (hit) kbCache.set(key, hit);
      state.kbOnline = true;
      return hit;
    } catch (e) {
      state.kbOnline = false;
      /* 服務器不在（例如 PWA 完全離線）→ 用打包進來的本地知識庫 */
      try {
        if (window.KB && window.KB.search) {
          const local = window.KB.search(text, 1);
          if (local && local[0]) { kbCache.set(key, local[0]); return local[0]; }
        }
      } catch (e2) { /* ignore */ }
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  async function askModel(payload, timeoutMs) {
    const ctrl = new AbortController();
    const timer = setTimeout(function () { ctrl.abort(); }, timeoutMs || 4000);
    try {
      const res = await fetch('api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: ctrl.signal
      });
      if (!res.ok) throw new Error('http ' + res.status);
      const data = await res.json();
      if (!data || !data.reply) throw new Error('no reply');
      return data;
    } finally {
      clearTimeout(timer);
    }
  }

  async function reply(session, input) {
    const t0 = Date.now();
    const node = nodeOf(session.scriptId, session.nodeId);
    const cls = classify(input);

    // 硬邊界永遠本地判定，不交給模型
    if (cls.intent === 'blocked') {
      const r = localReply(session, input);
      r.latency = Date.now() - t0;
      return r;
    }

    const inAllow = !!(node && node.allow.indexOf(cls.intent) >= 0);
    const positive = POSITIVE.indexOf(cls.intent) >= 0;
    const gated = !!(node && (inAllow || positive));
    const softAccept = gated && !inAllow;
    const ruleResult = localReply(session, input);

    /* 重複偵測：孩子把剛剛那句原封不動再說一次，而且劇本要求的是下一個動作，
       就不要再回同一段拉回，直接告訴他「換一句」，並給出這一步的例句。 */
    const repeated = !!(node && session.lastText && norm(input) === norm(session.lastText));
    if (repeated && !inAllow && cls.intent !== 'blocked') {
      const alt = (node.hints && node.hints[0]) || '';
      const r = {
        text: '這句話剛剛說過了，換一句試試看？' + (alt ? '例如：「' + alt + '」' : ''),
        intent: cls.intent,
        label: '重複',
        mode: 'rule',
        flag: 'repeat',
        hint: alt || null,
        advanceTo: null,
        finished: false
      };
      session.miss += 1;
      session.turns.push({ role: 'child', text: input, intent: r.label, matched: false, mode: r.mode, at: Date.now() });
      session.turns.push({ role: 'ai', text: r.text, intent: r.label, flag: r.flag, at: Date.now() });
      session.lastText = input;
      r.latency = Date.now() - t0;
      return r;
    }

    let result = ruleResult;
    if (!staticMode && state.mode !== 'rule' && node && !softAccept) {
      try {
        const data = await askModel({
          scene: node.scene,
          goal: node.goal,
          allowed: node.allow,
          childInput: input,
          intent: cls.intent,
          gated: gated,
          hint: gated ? null : node.hints[0]
        }, 4000);
        const txt = String(data.reply || '').trim();
        /* 質量校驗：空、過長、沒有引導提問、或出現劇本外的提問方式 → 回退規則庫。
           這是第三層護欄的一部分：寧可回到確定性的台詞，也不讓孩子聽到跑偏的話。 */
        const hasQuestion = /[？?]/.test(txt);
        const tooLong = txt.length > 80;
        const looksBad = /^(我是|作爲一個|根據|以下是)/.test(txt);
        if (txt && !tooLong && hasQuestion && !looksBad) {
          result = {
            text: txt,
            intent: cls.intent,
            label: cls.label,
            mode: 'model',
            model: data.model || 'maas',
            checked: true,
            advanceTo: gated ? node.next : null,
            finished: gated && !node.next,
            flag: gated ? null : (ruleResult.flag || 'offtopic'),
            hint: gated ? null : node.hints[0]
          };
          if (gated) { session.miss = 0; session.done.push(session.nodeId); }
          state.modelOnline = true;
        } else {
          state.modelOnline = false;
          result = ruleResult;
          result.downgraded = true;
        }
      } catch (e) {
        state.modelOnline = false;
      }
    }

    /* 第三層：離線知識庫。
       只在「沒有推進劇情」且沒有模型回答時啟用；答案不會改變節點，
       也不會把孩子卡住。查不到就回落到原本的規則拉回。 */
    if (!gated && node && result.mode === 'rule' && cls.intent !== 'blocked') {
      const hit = await askKb(input);
      if (hit) {
        result = {
          text: hit.a,
          intent: cls.intent,
          label: '小知識',
          mode: 'kb',
          kb: true,
          flag: 'kb',
          advanceTo: undefined,
          finished: false,
          hint: null
        };
        session.miss = 0;
      }
    }

    // 會話推進
    if (result.advanceTo === undefined) result.advanceTo = ruleResult.advanceTo;
    if (result.finished === undefined) result.finished = ruleResult.finished;

    session.turns.push({
      role: 'child', text: input, intent: cls.label || cls.intent,
      matched: !!(gated), mode: result.mode, at: Date.now()
    });
    session.turns.push({
      role: 'ai', text: result.text, intent: result.label || '',
      flag: result.flag || null, at: Date.now()
    });

    if (result.finished) session.finished = true;
    else if (result.advanceTo) session.nodeId = result.advanceTo;

    session.lastText = input;
    session.lastIntent = gated ? cls.intent : session.lastIntent;
    session.lastReply = result.text;

    result.latency = Date.now() - t0;
    return result;
  }

  function summary(session) {
    const s = getScript(session.scriptId);
    const total = s ? Object.keys(s.nodes).length : 0;
    const done = session.done.length;
    const lines = [];
    lines.push('本輪完成 ' + done + '/' + total + ' 個節點，使用提示卡 ' + session.hintUsed + ' 次。');
    if (done > 0) {
      const node = s.nodes[session.done[session.done.length - 1]];
      lines.push('孩子已經能在「' + (node.goal || s.goal) + '」這個環節作出回應。');
    } else {
      lines.push('孩子還沒有作出可識別的回應，建議從提示卡開始示範。');
    }
    lines.push('建議下次複習：' + (s ? s.goal : '本劇本目標') + '。');
    return lines;
  }

  return {
    classify: classify, createSession: createSession, getScript: getScript,
    nodeOf: nodeOf, reply: reply, summary: summary,
    forceRuleMode: forceRuleMode, setStatic: setStatic, state: state
  };
})();

