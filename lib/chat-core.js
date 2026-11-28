'use strict';
/* 與模型對話的核心邏輯：本地伺服器與雲端 Worker 共用同一套人格與規則
   只依賴 Node 18+ 內置能力，無第三方套件

   人格與提示詞的「唯一來源」在 public/js/persona.js，
   瀏覽器和伺服器都 require 同一份；換模型不需要重寫人設。

   兩種模式：
   - story：情境練習（帶場景與這一輪目標）
   - free ：自由對話（小禮陪孩子聊，先查知識庫，查不到才來這裡）
*/

const P = require('../public/js/persona');

const PERSONA = P.NAME;
const BLOCK_WORDS = P.BLOCK_WORDS;
const SAFE_REFUSE = P.SAFE_REFUSE;

function modelBase() {
  let b = String(process.env.MAAS_BASE_URL || process.env.DEEPSEEK_BASE_URL || '')
    .replace(/\/chat\/completions$/, '').replace(/\/+$/, '');
  /* 華為雲 MaaS 用 /v2；只填域名時自動補上 */
  if (/^https?:\/\/api\.modelarts-maas\.com$/.test(b)) b += '/v2';
  return b;
}

function cfg() {
  return {
    base: modelBase(),
    key: process.env.MAAS_API_KEY || process.env.DEEPSEEK_API_KEY || '',
    model: process.env.MAAS_MODEL || process.env.DEEPSEEK_MODEL || 'deepseek-chat',
    timeout: Number(process.env.MAAS_TIMEOUT_MS || 30000)
  };
}

function clean(s, max) {
  return String(s == null ? '' : s).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max || 200);
}

async function handleChat(body) {
  const b = body || {};
  const mode = b.mode === 'free' ? 'free' : (b.mode === 'rewrite' ? 'rewrite' : (b.mode === 'scene' ? 'scene' : 'story'));
  const childInput = clean(b.childInput, 200);

  if (!childInput && mode !== 'scene') return { reply: '', fallback: true, reason: 'empty-input' };

  if (P.isBlocked(childInput)) {
    return { reply: SAFE_REFUSE, fallback: true, reason: 'blocked' };
  }

  const c = cfg();
  if (!c.base || !c.key) return { reply: '', fallback: true, reason: 'no-credentials' };

  let messages;
  if (mode === 'free') {
    const history = Array.isArray(b.history) ? b.history.slice(-6) : [];
    const sys = clean(b.system, 2000) || P.FREE_SYSTEM;
    messages = [{ role: 'system', content: sys }];
    history.forEach(m => {
      const role = m && m.role === 'assistant' ? 'assistant' : 'user';
      const content = clean(m && m.content, 200);
      if (content) messages.push({ role: role, content: content });
    });
    messages.push({ role: 'user', content: childInput });
  } else if (mode === 'rewrite') {
    let raw = '';
    if (Array.isArray(b.kb)) {
      raw = b.kb.map(x => (x && x.q ? '問：' + x.q + ' ' : '') + '答：' + ((x && x.a) || '')).join('\n');
    } else {
      raw = String(b.kb || '');
    }
    const answer = clean(b.kbText || raw, 600) || clean(childInput, 200);
    messages = [
      { role: 'system', content: P.REWRITE_SYSTEM(answer) },
      { role: 'user', content: clean(childInput, 200) || '請改寫成孩子聽得懂的一句話' }
    ];
  } else if (mode === 'scene') {
    messages = [
      { role: 'system', content: P.SCENE_DESIGN_SYSTEM },
      { role: 'user', content: P.SCENE_PROMPT }
    ];
  } else {
    const scene = clean(b.scene, 300) || '生活裡的禮儀練習';
    const goal = clean(b.goal, 120) || '練習禮貌地說話';
    messages = [
      { role: 'system', content: P.STORY_SYSTEM(scene, goal, childInput) },
      { role: 'user', content: childInput }
    ];
  }

  /* 推理模型（如 deepseek-v4.1-flash）會先花 token 思考；max_tokens 太小會只剩 reasoning、沒有 content。
     先給足額度，若 finish_reason=length 且 content 空，再自動放大重試一次。 */
  const baseTokens = mode === 'free' ? 1024 : (mode === 'rewrite' ? 512 : (mode === 'scene' ? 2500 : 1024));
  let lastReason = 'empty-reply';

  for (let attempt = 0; attempt < 2; attempt++) {
    const maxTokens = Math.min(baseTokens * (attempt + 1), 4096);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), c.timeout);
    try {
      const res = await fetch(c.base + '/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + c.key
        },
        body: JSON.stringify({
          model: c.model,
          messages: messages,
          temperature: mode === 'free' ? 0.4 : (mode === 'rewrite' ? 0.3 : (mode === 'scene' ? 0.8 : 0.5)),
          max_tokens: maxTokens,
          stream: false
        }),
        signal: ctrl.signal
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        return { reply: '', fallback: true, reason: 'http-' + res.status, detail: errText.slice(0, 200) };
      }
      const data = await res.json();
      const choice = (data.choices && data.choices[0]) || {};
      const msg = choice.message || {};
      let txt = String(msg.content || '').trim();

      if (mode === 'scene') {
        if (txt) return { reply: txt.slice(0, 2000), model: data.model || c.model, usage: data.usage || null, mode: mode };
        lastReason = 'empty-reply';
      } else {
        txt = P.cleanReply(txt, mode === 'rewrite' ? 60 : 120);
        if (txt) return { reply: txt, model: data.model || c.model, usage: data.usage || null, mode: mode };
        lastReason = 'empty-reply';
      }

      /* 不是因為長度被截斷，就沒必要再試 */
      if (choice.finish_reason !== 'length') break;
    } catch (e) {
      return { reply: '', fallback: true, reason: e.name === 'AbortError' ? 'timeout' : 'network' };
    } finally {
      clearTimeout(timer);
    }
  }

  return { reply: '', fallback: true, reason: lastReason };
}

module.exports = { handleChat, cfg, BLOCK_WORDS, PERSONA, PERSONA_DOC: P };
