/* 小禮的 AI 代理：Cloudflare Worker
   把 API Key 放在伺服器端，前端只拿到一個網址。
   部署後在網站的「⚙️ 連線設定」填入這個 Worker 的網址即可。

   環境變數（Workers → Settings → Variables）：
     DEEPSEEK_API_KEY   sk-xxxx（設為 Secret）
     DEEPSEEK_BASE_URL  https://api.deepseek.com/v1（可選）
     DEEPSEEK_MODEL     deepseek-chat（可選）
     ALLOW_ORIGIN       https://ksho40242010-alt.github.io（可選，預設 *）
*/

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

const BLOCK_WORDS = ['笨蛋', '傻瓜', '白痴', '打死', '滾開', '閉嘴', '去死', '殺了', '裸', '色情', '賭博', '毒品', '殺人', '自殺', '傷害', '打人'];
const SAFE_REFUSE = '這句話我們先不說，你換一句試試好嗎？';

const REWRITE_TMPL = `用最簡單的中文，把下面這段話講給 5 到 10 歲的孩子聽。
原始答案：{answer}

規則：
1. 一句話，最多 30 個字。
2. 用口語，不用書面語、不用成語。
3. 保留原本的做法建議，不要加新內容。
4. 不評價孩子。
5. 只輸出這句話。`;

const hits = new Map();
function rateOk(ip) {
  const now = Date.now();
  const rec = hits.get(ip) || { at: now, n: 0 };
  if (now - rec.at > 60000) { rec.at = now; rec.n = 0; }
  rec.n += 1;
  hits.set(ip, rec);
  return rec.n <= 30;
}

function json(obj, status, cors) {
  return new Response(JSON.stringify(obj), {
    status: status || 200,
    headers: Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, cors)
  });
}

export default {
  async fetch(request, env) {
    const cors = {
      'Access-Control-Allow-Origin': env.ALLOW_ORIGIN || '*',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Max-Age': '86400'
    };

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (request.method !== 'POST') return json({ error: 'method' }, 405, cors);

    const ip = request.headers.get('CF-Connecting-IP') || 'anon';
    if (!rateOk(ip)) return json({ reply: '', fallback: true, reason: 'rate-limited' }, 429, cors);

    let body = {};
    try { body = await request.json(); } catch (e) { return json({ error: 'bad-json' }, 400, cors); }

    const mode = body.mode === 'free' ? 'free' : (body.mode === 'rewrite' ? 'rewrite' : 'story');
    const childInput = String(body.childInput || '').trim().slice(0, 200);
    if (!childInput) return json({ reply: '', fallback: true, reason: 'empty-input' }, 400, cors);
    if (BLOCK_WORDS.some(w => childInput.indexOf(w) >= 0)) {
      return json({ reply: SAFE_REFUSE, fallback: true, reason: 'blocked' }, 200, cors);
    }

    const key = env.DEEPSEEK_API_KEY;
    if (!key) return json({ reply: '', fallback: true, reason: 'no-key' }, 200, cors);
    const base = (env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com/v1').replace(/\/+$/, '');
    const model = env.DEEPSEEK_MODEL || 'deepseek-chat';

    let messages;
    if (mode === 'free') {
      messages = [{ role: 'system', content: FREE_TMPL }];
      const history = Array.isArray(body.history) ? body.history.slice(-6) : [];
      history.forEach(m => {
        const role = m && m.role === 'assistant' ? 'assistant' : 'user';
        const content = String((m && m.content) || '').slice(0, 200);
        if (content) messages.push({ role: role, content: content });
      });
      messages.push({ role: 'user', content: childInput });
    } else if (mode === 'rewrite') {
      let raw = '';
      if (Array.isArray(body.kb)) {
        raw = body.kb.map(x => (x && x.q ? '問：' + x.q + ' ' : '') + '答：' + ((x && x.a) || '')).join('\n');
      } else {
        raw = String(body.kb || '');
      }
      const answer = String(body.kbText || raw || childInput).slice(0, 600);
      messages = [
        { role: 'system', content: REWRITE_TMPL.replace('{answer}', answer) },
        { role: 'user', content: childInput }
      ];
    } else {
      const scene = String(body.scene || '生活裡的禮儀練習').slice(0, 300);
      const goal = String(body.goal || '練習禮貌地說話').slice(0, 120);
      messages = [
        { role: 'system', content: STORY_TMPL.replace('{scene}', scene).replace('{goal}', goal).replace('{childInput}', childInput) },
        { role: 'user', content: childInput }
      ];
    }

    try {
      const res = await fetch(base + '/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
        body: JSON.stringify({
          model: model,
          messages: messages,
          temperature: mode === 'free' ? 0.4 : (mode === 'rewrite' ? 0.3 : 0.5),
          max_tokens: mode === 'free' ? 120 : (mode === 'rewrite' ? 80 : 160),
          stream: false
        })
      });
      if (!res.ok) {
        const t = await res.text().catch(() => '');
        return json({ reply: '', fallback: true, reason: 'http-' + res.status, detail: t.slice(0, 120) }, 200, cors);
      }
      const data = await res.json();
      const choice = (data.choices && data.choices[0]) || {};
      let txt = String((choice.message && choice.message.content) || '')
        .replace(/^["'“”\s]+|["'“”\s]+$/g, '')
        .replace(/\s*\n+\s*/g, ' ')
        .trim();
      if (!txt) return json({ reply: '', fallback: true, reason: 'empty' }, 200, cors);
      return json({ reply: txt.slice(0, 120), model: data.model || model, source: 'worker' }, 200, cors);
    } catch (e) {
      return json({ reply: '', fallback: true, reason: 'network' }, 200, cors);
    }
  }
};
