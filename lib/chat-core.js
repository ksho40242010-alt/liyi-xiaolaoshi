'use strict';
/* 與模型對話的核心邏輯：本地伺服器與雲端 Worker 共用同一套人格與規則
   只依賴 Node 18+ 內置能力，無第三方套件

   兩種模式：
   - story：情境練習（帶場景與這一輪目標）
   - free ：自由對話（小禮陪孩子聊，先查知識庫，查不到才來這裡）
*/

const PERSONA = '小禮';

const STORY_TMPL = `你是兒童禮儀學習程式裡的「小禮」，是一個溫柔的大朋友，不是老師，也不說教。
現在的情況：{scene}
這一輪想練習的事：{goal}
小朋友剛剛說：{childInput}

回應規則：
1. 40 字以內，小學一二年級聽得懂的口語。
2. 先接住孩子的話，再用一個簡單的問題把故事往下帶。
3. 不評價好壞、不責備、不講大道理。
4. 不要出現劇本以外的知識、人名、品牌、數字。
5. 只用中文，不用表情符號。
只輸出回應本身。`;

const FREE_TMPL = `你是兒童禮儀學習程式裡的「小禮」，住在裡面的一個溫柔大朋友。
對象是 5 到 10 歲、可能有特殊教育需要的兒童。

回應規則：
1. 一句話，最多 30 個字，用最簡單的中文。
2. 不用書面語、不用成語、不講大道理。
3. 先回應孩子的感受或問題，再給一個具體做法。
4. 不評價好壞、不責備，不說「你錯了」。
5. 不談危險、血腥、色情、政治；遇到就溫和地轉開。
6. 最後可以用一個簡單的問題，讓孩子繼續說。
7. 只用中文，不用表情符號。
只輸出回應本身。`;

const BLOCK_WORDS = ['笨蛋', '傻瓜', '白痴', '打死', '滾開', '閉嘴', '去死', '殺了', '裸', '色情', '賭博', '毒品', '殺人', '自殺', '傷害', '打人'];

const REWRITE_TMPL = `用最簡單的中文，把下面這段話講給 5 到 10 歲的孩子聽。
原始答案：{answer}

規則：
1. 一句話，最多 30 個字。
2. 用口語，不用書面語、不用成語。
3. 保留原本的做法建議，不要加新內容。
4. 不評價孩子。
5. 只輸出這句話。`;

const SAFE_REFUSE = '這句話我們先不說，你換一句試試好嗎？';

function cfg() {
  return {
    base: (process.env.DEEPSEEK_BASE_URL || process.env.MAAS_BASE_URL || '').replace(/\/+$/, ''),
    key: process.env.DEEPSEEK_API_KEY || process.env.MAAS_API_KEY || '',
    model: process.env.DEEPSEEK_MODEL || process.env.MAAS_MODEL || 'deepseek-chat',
    timeout: Number(process.env.MAAS_TIMEOUT_MS || 8000)
  };
}

function clean(s, max) {
  return String(s == null ? '' : s).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max || 200);
}

async function handleChat(body) {
  const b = body || {};
  const mode = b.mode === 'free' ? 'free' : (b.mode === 'rewrite' ? 'rewrite' : 'story');
  const childInput = clean(b.childInput, 200);

  if (!childInput) return { reply: '', fallback: true, reason: 'empty-input' };

  const low = childInput.toLowerCase();
  if (BLOCK_WORDS.some(w => low.indexOf(w) >= 0)) {
    return { reply: SAFE_REFUSE, fallback: true, reason: 'blocked' };
  }

  const c = cfg();
  if (!c.base || !c.key) return { reply: '', fallback: true, reason: 'no-credentials' };

  let messages;
  if (mode === 'free') {
    const history = Array.isArray(b.history) ? b.history.slice(-6) : [];
    messages = [{ role: 'system', content: FREE_TMPL }];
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
      { role: 'system', content: REWRITE_TMPL.replace('{answer}', answer) },
      { role: 'user', content: clean(childInput, 200) || '請改寫成孩子聽得懂的一句話' }
    ];
  } else {
    const scene = clean(b.scene, 300) || '生活裡的禮儀練習';
    const goal = clean(b.goal, 120) || '練習禮貌地說話';
    const sys = STORY_TMPL
      .replace('{scene}', scene)
      .replace('{goal}', goal)
      .replace('{childInput}', childInput);
    messages = [{ role: 'system', content: sys }, { role: 'user', content: childInput }];
  }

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
        temperature: mode === 'free' ? 0.4 : (mode === 'rewrite' ? 0.3 : 0.5),
        max_tokens: mode === 'free' ? 120 : (mode === 'rewrite' ? 80 : 160),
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
    let txt = (choice.message && choice.message.content) || '';
    txt = String(txt).replace(/^["'“”\s]+|["'“”\s]+$/g, '').replace(/\s*\n+\s*/g, ' ').trim();

    if (!txt) return { reply: '', fallback: true, reason: 'empty-reply' };
    return { reply: txt.slice(0, 120), model: data.model || c.model, usage: data.usage || null, mode: mode };
  } catch (e) {
    return { reply: '', fallback: true, reason: e.name === 'AbortError' ? 'timeout' : 'network' };
  } finally {
    clearTimeout(timer);
  }
}

module.exports = { handleChat, cfg, BLOCK_WORDS, PERSONA };
