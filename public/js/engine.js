/* 引擎层
   第一层：意图归类（确定性，本地）
   第二层：生成（规则库 or 华为云 MaaS）
   第三层：兜底与转交（偏题拉回 / 不当拒绝 / 连续无进展给提示） */

window.Engine = (function () {
  const C = window.CONTENT;

  const BLOCK_WORDS = [
    '笨蛋', '傻瓜', '白痴', '打死', '滚开', '闭嘴', '丑八怪', '去死', '杀了',
    '血', '裸', '亲嘴', '色情', '赌博', '毒品', '杀人', '自杀', '伤害', '打人'
  ];

  const OFF_TOPIC_KEEP = [
    '我们先一起看看，图片里的小朋友在做什么呀？',
    '这个我们等一下再说好不好？现在先看看这里。',
    '我知道你想聊别的，不过我们先把这个故事讲完，好吗？'
  ];

  const SAFE_REFUSE = [
    '这句话我们先不说，你换一句试试好吗？',
    '这样的话会让人难过，我们换一句更温和的话吧。',
    '我们可以用别的说法，你想再试一次吗？'
  ];

  function norm(s) {
    return String(s || '')
      .replace(/[\s\u3000]+/g, '')
      .replace(/[，。！？、,.!?~～…"'“”‘’()（）]/g, '')
      .toLowerCase();
  }

  /* ---------- 第一层：意图归类 ---------- */
  function classify(text) {
    const t = norm(text);
    if (!t) return { intent: 'off', score: 0, label: '空输入' };
    if (BLOCK_WORDS.some(w => t.indexOf(w) >= 0)) {
      return { intent: 'blocked', score: 1, label: '不当内容' };
    }
    let best = { intent: 'off', score: 0, label: '偏题' };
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

  /* ---------- 会话与节点状态机 ---------- */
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
      finished: false
    };
  }

  const counters = {};
  function pick(arr, key) {
    if (!arr || !arr.length) return null;
    counters[key] = (counters[key] || 0) + 1;
    return arr[counters[key] % arr.length];
  }

  function localReply(session, input) {
    const cls = classify(input);
    const node = nodeOf(session.scriptId, session.nodeId);
    if (!node) return { text: '故事结束了，我们再来一次好吗？', intent: cls.intent, mode: 'rule', end: true };

    // 不当内容
    if (cls.intent === 'blocked') {
      return {
        text: pick(SAFE_REFUSE, 'refuse'),
        intent: 'blocked', label: '不当内容', mode: 'rule', flag: 'blocked'
      };
    }

    // 命中白名单
    if (node.allow.indexOf(cls.intent) >= 0) {
      const pool = node.replies[cls.intent] || [];
      const text = pick(pool, session.nodeId + '_' + cls.intent) ||
        pick(node.replies[node.allow[0]], session.nodeId + '_fallback');
      session.miss = 0;
      session.done.push(session.nodeId);
      const nextId = node.next;
      return {
        text: text, intent: cls.intent, label: cls.label, mode: 'rule',
        advanceTo: nextId, finished: !nextId
      };
    }

    // 未命中：偏题拉回
    session.miss += 1;
    if (session.miss >= 2) {
      session.miss = 0;
      session.hintUsed += 1;
      return {
        text: '要不要我帮你说一句？你可以照着说：' + node.hints[0],
        intent: cls.intent, label: cls.label || '偏题', mode: 'rule',
        flag: 'stuck', hint: node.hints[0]
      };
    }
    return {
      text: pick(node.redirects, session.nodeId + '_redirect'),
      intent: cls.intent, label: cls.label || '偏题', mode: 'rule', flag: 'offtopic'
    };
  }

  /* ---------- 第二层：模型生成（失败自动回落规则库）---------- */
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
      /* 纯静态部署：不请求服务器，直接用打包的本地知识库 */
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
      /* 服务器不在（例如 PWA 完全离线）→ 用打包进来的本地知识库 */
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

    // 硬边界永远本地判定，不交给模型
    if (cls.intent === 'blocked') {
      const r = localReply(session, input);
      r.latency = Date.now() - t0;
      return r;
    }

    const gated = node && node.allow.indexOf(cls.intent) >= 0;
    const ruleResult = localReply(session, input);

    let result = ruleResult;
    if (!staticMode && state.mode !== 'rule' && node) {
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
        /* 质量校验：空、过长、没有引导提问、或出现剧本外的提问方式 → 回退规则库。
           这是第三层护栏的一部分：宁可回到确定性的台词，也不让孩子听到跑偏的话。 */
        const hasQuestion = /[？?]/.test(txt);
        const tooLong = txt.length > 80;
        const looksBad = /^(我是|作为一个|根据|以下是)/.test(txt);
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

    // 会话推进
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

    result.latency = Date.now() - t0;
    return result;
  }

  function summary(session) {
    const s = getScript(session.scriptId);
    const total = s ? Object.keys(s.nodes).length : 0;
    const done = session.done.length;
    const lines = [];
    lines.push('本轮完成 ' + done + '/' + total + ' 个节点，使用提示卡 ' + session.hintUsed + ' 次。');
    if (done > 0) {
      const node = s.nodes[session.done[session.done.length - 1]];
      lines.push('孩子已经能在「' + (node.goal || s.goal) + '」这个环节作出回应。');
    } else {
      lines.push('孩子还没有作出可识别的回应，建议从提示卡开始示范。');
    }
    lines.push('建议下次复习：' + (s ? s.goal : '本剧本目标') + '。');
    return lines;
  }

  return {
    classify: classify, createSession: createSession, getScript: getScript,
    nodeOf: nodeOf, reply: reply, summary: summary,
    forceRuleMode: forceRuleMode, setStatic: setStatic, state: state
  };
})();

