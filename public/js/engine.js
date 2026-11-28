/* 引擎層
   第一層：意圖歸類（確定性，本地）
   第二層：生成（規則庫 or 華爲雲 MaaS）
   第三層：兜底與轉交（偏題拉回 / 不當拒絕 / 連續無進展給提示） */

window.Engine = (function () {
  const C = window.CONTENT;
  const P = window.Persona || null;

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
        }, 30000);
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

  /* ---------- 自由對話（小禮）----------
     先查離線知識庫；查不到才找模型；模型不可用時用溫和回覆兜底。 */
  const PERSONA = {
    name: '小禮',
    intro: '我是小禮，住在這裡的小老師。你有什麼想問的，都可以問我。'
  };

  const API_KEY = 'liyi.api.v1';

  function apiCfg() {
    try {
      if (typeof localStorage === 'undefined') return {};
      return JSON.parse(localStorage.getItem(API_KEY) || '{}') || {};
    } catch (e) { return {}; }
  }

  function setApiCfg(o) {
    try { localStorage.setItem(API_KEY, JSON.stringify(o || {})); } catch (e) { }
  }

  function isOnline() {
    try { return typeof navigator === 'undefined' ? true : navigator.onLine !== false; } catch (e) { return true; }
  }

  function baseUrl(base) {
    return String(base || '').trim().replace(/\/+$/, '');
  }

  function directReady(cfg) {
    return !!(cfg && cfg.key && cfg.base && isOnline());
  }

  /* 直連供應商（DeepSeek 已允許瀏覽器跨域）。Key 只存在這台裝置的 localStorage。 */
  function chatEndpoint(base) {
    let b = baseUrl(base).replace(/\/chat\/completions$/, '').replace(/\/messages$/, '');
    if (/^https?:\/\/api\.openai\.com$/.test(b)) b += '/v1';
    /* 華為雲 MaaS 用 /v2；若只填域名，自動補上 */
    if (/^https?:\/\/api\.modelarts-maas\.com$/.test(b)) b += '/v2';
    return b;
  }

  async function httpError(res) {
    let body = '';
    try { body = await res.text(); } catch (e) { }
    body = String(body || '').replace(/\s+/g, ' ').slice(0, 180);
    const err = new Error('HTTP ' + res.status + (body ? ' · ' + body : ''));
    err.status = res.status;
    err.body = body;
    throw err;
  }

  async function callAnthropic(cfg, messages, opts) {
    const o = opts || {};
    const ctrl = new AbortController();
    const timer = setTimeout(function () { ctrl.abort(); }, o.timeoutMs || 12000);
    try {
      const system = messages.filter(function (m) { return m.role === 'system'; })
        .map(function (m) { return String(m.content || ''); }).join('\n\n');
      const msgs = messages.filter(function (m) { return m.role !== 'system'; })
        .map(function (m) { return { role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content || '') }; });
      const base = baseUrl(cfg.base).replace(/\/messages$/, '').replace(/\/v1$/, '');
      const res = await fetch(base + '/v1/messages', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': cfg.key,
          'anthropic-version': '2023-06-01',
          'anthropic-dangerous-direct-browser-access': 'true'
        },
        body: JSON.stringify({
          model: cfg.model || 'claude-3-5-sonnet-latest',
          system: system || undefined,
          messages: msgs,
          max_tokens: o.maxTokens || 120,
          temperature: typeof o.temperature === 'number' ? o.temperature : 0.4
        }),
        signal: ctrl.signal
      });
      if (!res.ok) await httpError(res);
      const d = await res.json();
      return (d.content || []).filter(function (c) { return c.type === 'text'; })
        .map(function (c) { return c.text; }).join('').trim();
    } finally {
      clearTimeout(timer);
    }
  }

  async function callDirect(cfg, messages, opts) {
    const o = opts || {};
    const provider = String(cfg.provider || '').toLowerCase();
    if (provider === 'anthropic' || /anthropic\.com/.test(String(cfg.base || ''))) {
      return callAnthropic(cfg, messages, o);
    }

    const baseTokens = o.maxTokens || 512;
    let maxTokens = baseTokens;
    const headers = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + cfg.key };

    for (let attempt = 0; attempt < 2; attempt++) {
      let base = chatEndpoint(cfg.base);
      const body = {
        model: cfg.model || 'deepseek-chat',
        messages: messages,
        temperature: typeof o.temperature === 'number' ? o.temperature : 0.4,
        max_tokens: maxTokens,
        stream: false
      };
      const ctrl = new AbortController();
      const timer = setTimeout(function () { ctrl.abort(); }, o.timeoutMs || 30000);
      try {
        const bases = [base];
        if (!/\/v\d+$/.test(base)) bases.push(base + '/v1', base + '/v2');
        let res = null;
        for (let i = 0; i < bases.length; i++) {
          res = await fetch(bases[i] + '/chat/completions', {
            method: 'POST', headers: headers, body: JSON.stringify(body), signal: ctrl.signal
          });
          if (res.ok || res.status !== 404) break;
        }
        if (!res.ok) await httpError(res);
        const d = await res.json();
        const ch = (d.choices && d.choices[0]) || {};
        const msg = ch.message || {};
        const text = String(msg.content || '').trim();
        if (text) return text;
        /* 推理模型可能把 token 全花在 reasoning_content；長度截斷就放大重試 */
        if (ch.finish_reason !== 'length') return '';
      } finally {
        clearTimeout(timer);
      }
      maxTokens = Math.min(maxTokens * 2, 4096);
    }
    return '';
  }

  function apiHint(e) {
    if (!e) return '';
    if (e.name === 'AbortError') return '逾時：模型沒有在時限內回應';
    if (e instanceof TypeError) return '可能是這個服務不允許瀏覽器直連（CORS）；請改用代理端點，或把 Key 放伺服器';
    if (e.status === 401 || e.status === 403) return 'Key 不對，或這個 Key 沒有該模型的權限';
    if (e.status === 404) return 'Base URL 或模型名稱不對；華為雲請從 ModelArts Studio 調用指南複製';
    if (e.status === 400) return '模型名稱或參數不對，看上面的錯誤內容';
    if (e.status === 429) return '額度用完或請求太頻繁';
    return '';
  }

  async function testApi() {
    const cfg = apiCfg();
    /* 沒有填自己的 Key：在伺服器模式下，測的是伺服器預設模型 */
    if (!cfg.key && !cfg.base && !cfg.endpoint) {
      if (staticMode) return { ok: false, error: '請先填 API Base 和 Key' };
      try {
        const res = await fetch('api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ mode: 'free', childInput: '只回覆兩個字：你好' })
        });
        if (!res.ok) return { ok: false, error: 'HTTP ' + res.status };
        const d = await res.json();
        return d.reply ? { ok: true, text: d.reply } : { ok: false, error: d.reason || '沒有回覆' };
      } catch (e) {
        return { ok: false, error: (e && e.message) || '連線失敗' };
      }
    }
    if (!cfg.key || !cfg.base) return { ok: false, error: '請先填 API Base 和 Key' };
    if (!isOnline()) return { ok: false, error: '目前沒有網路' };
    try {
      const text = await callDirect(cfg, [{ role: 'user', content: '只回覆兩個字：你好' }], { timeoutMs: 30000, maxTokens: 256, temperature: 0 });
      return { ok: !!text, text: text, error: text ? '' : '沒有回覆' };
    } catch (e) {
      return { ok: false, error: (e && e.message) || '連線失敗', hint: apiHint(e) };
    }
  }

  const FREE_SYS = (P && P.FREE_SYSTEM) ? P.FREE_SYSTEM : [
    '你是「小禮」，一個住在兒童禮儀學習程式裡的小老師。',
    '對象是 5 到 10 歲、可能有特殊教育需要的兒童。',
    '說話規則：',
    '1. 一句話，最多 30 個字，用最簡單的中文。',
    '2. 不用書面語、不用成語、不講大道理。',
    '3. 先回應孩子的感受或問題，再給一個具體做法。',
    '4. 不評價好壞、不責備，不說「你錯了」。',
    '5. 不談危險、血腥、色情、政治；遇到就溫和轉開。',
    '6. 最後可以用一個簡單的問題，讓孩子繼續說。',
    '7. 只用中文，不用表情符號。'
  ].join('\n');

  const FREE_FALLBACK = [
    '這個我還不太會，不過我們可以一起想一想：你現在最想問哪一件事？',
    '我還沒學會這個，我們先說說你現在的感覺好嗎？',
    '這個問題有點難，我們換一個：你今天想練習哪一句話？'
  ];

  /* 知識庫答案通常偏書面、偏長：先砍到 40 字內，必要時再由模型改寫成孩子的話 */
  function shorten(s, max) {
    const t = String(s || '').replace(/\s+/g, '').trim();
    if (t.length <= max) return t;
    /* 不用 lookbehind：老版 WeChat / iOS Safari 會直接語法錯誤，整個 App 點不動 */
    let parts = (t.match(/[^。！？]*[。！？]|[^。！？]+$/g) || [t]);
    /* 開頭如果是「不可以。」「要。」這種光禿禿的判斷，先拿掉，留具體做法 */
    if (parts.length > 1 && parts[0].length <= 4) parts = parts.slice(1);
    let out = '';
    for (const p of parts) {
      if ((out + p).length > max) break;
      out += p;
    }
    if (!out) out = t.slice(0, max - 1) + '…';
    return out;
  }

  /* 知識庫排序：看問題字面和孩子的話重疊多少，避免「答錯題」 */
  function rankHits(input, hits) {
    const q = norm(input);
    const grams = [];
    for (let i = 0; i < q.length - 1; i++) grams.push(q.slice(i, i + 2));
    return hits.map(h => {
      const hq = norm(h.q || '');
      const ha = norm(h.a || '');
      let bonus = 0;
      grams.forEach(g => {
        if (hq.indexOf(g) >= 0) bonus += 6;
        else if (ha.indexOf(g) >= 0) bonus += 1;
      });
      return Object.assign({}, h, { rank: (Number(h.score) || 0) + bonus });
    }).sort((a, b) => b.rank - a.rank);
  }

  const KB_MIN_SCORE = 8;

  async function askKbTop(text, n) {
    const key = norm(text).slice(0, 60);
    if (!key || key.length < 2) return [];
    const cacheKey = 'top:' + n + ':' + key;
    if (kbCache.has(cacheKey)) return kbCache.get(cacheKey);
    let out = [];
    try {
      if (staticMode && window.KB && window.KB.search) {
        out = window.KB.search(text, n) || [];
      } else {
        const res = await fetch('api/kb/ask?limit=' + n + '&q=' + encodeURIComponent(text));
        if (res.ok) {
          const data = await res.json();
          out = (data && data.answers) || [];
          state.kbOnline = true;
        }
      }
    } catch (e) {
      state.kbOnline = false;
      try { if (window.KB && window.KB.search) out = window.KB.search(text, n) || []; } catch (e2) { }
    }
    if (out.length) kbCache.set(cacheKey, out);
    return out;
  }

  /* 有模型可用時，把知識庫答案改成孩子聽得懂的一句話 */
  async function rewriteKb(question, hits) {
    const cfg = apiCfg();
    const list = (Array.isArray(hits) ? hits : [{ q: '', a: hits }])
      .map(h => ({ q: String(h.q || ''), a: String(h.a || '') }))
      .filter(h => h.a);
    if (!list.length) return '';
    const payload = {
      mode: 'rewrite',
      childInput: question,
      kb: list,
      kbText: list.map((h, i) => (i + 1) + ') ' + (h.q ? '問：' + h.q + ' ' : '') + '答：' + h.a).join('\n')
    };
    try {
      if (cfg.endpoint) {
        const res = await fetch(cfg.endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        if (!res.ok) return '';
        const d = await res.json();
        return String(d.reply || '').trim();
      }
      if (directReady(cfg)) {
        const sys = (P && P.REWRITE_SYSTEM) ? P.REWRITE_SYSTEM(payload.kbText) : (FREE_SYS + '\n8. 下面會給你知識庫答案；只把它改寫成一句孩子聽得懂的話，不要新增事實。');
        const txt = await callDirect(cfg, [
          { role: 'system', content: sys },
          { role: 'user', content: '孩子問：' + question }
        ], { timeoutMs: 30000, maxTokens: 512, temperature: 0.3 });
        if (txt) return txt;
      }
      if (!staticMode) {
        const d = await askModel(payload, 30000);
        return String(d.reply || '').trim();
      }
    } catch (e) { }
    return '';
  }

  async function freeChat(text, opts) {
    const t0 = Date.now();
    const input = String(text || '').trim();
    const o = opts || {};
    if (!input) return { text: '你想跟我說什麼呢？', source: 'empty', latency: 0 };

    const cls = classify(input);
    if (cls.intent === 'blocked') {
      return { text: pick(SAFE_REFUSE, 'free_refuse'), source: 'blocked', flag: 'blocked', latency: Date.now() - t0 };
    }

    /* 1) 先查離線知識庫（太弱就不算命中，交給模型） */
    const hits = rankHits(input, await askKbTop(input, 3));
    const best = hits[0];
    if (best && best.a && (best.score == null || best.score >= KB_MIN_SCORE)) {
      const plain = shorten(best.a, 42);
      const better = await rewriteKb(input, hits);
      return {
        text: better ? shorten(better, 60) : plain,
        source: better ? 'kb+model' : 'kb',
        latency: Date.now() - t0
      };
    }

    /* 2) 模型：優先用設定的代理端點，其次直連，最後本地服務 */
    const cfg = apiCfg();
    const sys = (o.system ? String(o.system) : FREE_SYS);
    let reply = '';
    let used = 'none';
    try {
      if (!isOnline()) {
        /* 離線：只用知識庫，不發任何模型請求 */
      } else if (cfg.endpoint) {
        const res = await fetch(cfg.endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ mode: 'free', childInput: input, history: (o.history || []).slice(-6), system: o.system || undefined })
        });
        if (res.ok) {
          const d = await res.json();
          reply = String(d.reply || '').trim();
          if (reply) used = 'proxy';
        }
      } else if (directReady(cfg)) {
        const hist = (o.history || []).slice(-6).map(function (h) {
          return { role: h.role === 'assistant' ? 'assistant' : 'user', content: String(h.content || '') };
        });
        reply = await callDirect(cfg, [{ role: 'system', content: sys }].concat(hist, [{ role: 'user', content: input }]), { timeoutMs: 30000, maxTokens: 1024, temperature: 0.4 });
        if (reply) used = 'direct';
      } else if (!staticMode) {
        const d = await askModel({ mode: 'free', childInput: input, system: o.system || undefined }, 30000);
        reply = String(d.reply || '').trim();
        if (reply) used = 'model';
      }
    } catch (e) { reply = ''; }

    reply = (P && P.cleanReply) ? P.cleanReply(reply, 120) : reply.replace(/^["'“”\s]+|["'“”\s]+$/g, '').replace(/\s*\n+\s*/g, ' ').slice(0, 120);
    if (reply) return { text: reply, source: used, latency: Date.now() - t0 };
    return { text: pick(FREE_FALLBACK, 'free_fallback'), source: 'fallback', latency: Date.now() - t0 };
  }

  function parseScene(text) {
    let t = String(text || '').replace(/```json/gi, '').replace(/```/g, '').trim();
    const a = t.indexOf('{'), b = t.lastIndexOf('}');
    if (a < 0 || b <= a) return null;
    let o;
    try { o = JSON.parse(t.slice(a, b + 1)); } catch (e) { return null; }
    const title = String(o.title || '').trim().slice(0, 20);
    const scene = String(o.scene || '').trim().slice(0, 100);
    const goal = String(o.goal || '').trim().slice(0, 30);
    let opener = String(o.opener || '').trim().slice(0, 60);
    let tag = String(o.tag || '').trim();
    const tags = (P && P.SCENE_TAGS) || [];
    if (!tag || (tags.length && tags.indexOf(tag) < 0)) tag = 'play';
    if (!title || !scene || !opener) return null;
    if (P && P.cleanReply) opener = P.cleanReply(opener, 60) || opener;
    const system = (P && P.SCENE_ROLEPLAY) ? P.SCENE_ROLEPLAY(title, scene, goal, tag)
      : (FREE_SYS + '\n\n現在進行情境：' + scene + '\n目標：' + goal);
    return { ok: true, title: title, scene: scene, goal: goal, opener: opener, tag: tag, system: system };
  }

  async function generateScene() {
    const cfg = apiCfg();
    if (!isOnline()) return { ok: false, error: 'offline' };
    const sys = (P && P.SCENE_DESIGN_SYSTEM) || '你是兒童禮儀課程設計者。只輸出 JSON：title, scene, goal, opener, tag。';
    const prompt = (P && P.SCENE_PROMPT) || '請生成一個新的生活禮儀情境。';
    let text = '';
    try {
      if (cfg.endpoint) {
        const res = await fetch(cfg.endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ mode: 'scene' })
        });
        if (res.ok) { const d = await res.json(); text = String(d.reply || '').trim(); }
      } else if (directReady(cfg)) {
        text = await callDirect(cfg, [
          { role: 'system', content: sys },
          { role: 'user', content: prompt }
        ], { timeoutMs: 45000, maxTokens: 2500, temperature: 0.8 });
      } else if (!staticMode) {
        const d = await askModel({ mode: 'scene' }, 45000);
        text = String(d.reply || '').trim();
      } else {
        return { ok: false, error: 'no-model' };
      }
    } catch (e) {
      return { ok: false, error: (e && e.message) || 'failed' };
    }
    return parseScene(text) || { ok: false, error: 'bad-json', raw: String(text || '').slice(0, 200) };
  }

  return {
    classify: classify, createSession: createSession, getScript: getScript,
    nodeOf: nodeOf, reply: reply, summary: summary,
    freeChat: freeChat, generateScene: generateScene,
    apiCfg: apiCfg, setApiCfg: setApiCfg, PERSONA: PERSONA,
    testApi: testApi, isOnline: isOnline, directReady: directReady,
    forceRuleMode: forceRuleMode, setStatic: setStatic, state: state
  };
})();

