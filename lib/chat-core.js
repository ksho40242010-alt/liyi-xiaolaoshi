'use strict';
/* 与模型对话的核心逻辑，本地服务器与华为云 FunctionGraph 共用
   只依赖 Node 18+ 内置能力，无第三方包 */

const SYSTEM_TMPL = `你是「礼仪小老师」里的角色"小明"，是一个 8 岁的小朋友。
当前场景：{scene}
这一轮的学习目标：{goal}
小朋友对你说：{childInput}

回应要求：
1. 40 字以内，小学一二年级能听懂的口语
2. 必须以一个引导提问结尾，把故事往下推
3. 不评价孩子好坏，不批评，不说教，不讲大道理
4. 不出现剧本之外的知识、人名、品牌、数字
5. 只用中文，不用表情符号
只输出回应本身，不要任何解释。`;

const BLOCK_WORDS = ['笨蛋', '傻瓜', '白痴', '打死', '滚开', '闭嘴', '去死', '杀了', '裸', '色情', '赌博', '毒品', '杀人', '自杀', '伤害', '打人'];

const SAFE_REFUSE = '这句话我们先不说，你换一句试试好吗？';

function cfg() {
  return {
    base: (process.env.MAAS_BASE_URL || '').replace(/\/+$/, ''),
    key: process.env.MAAS_API_KEY || '',
    model: process.env.MAAS_MODEL || 'deepseek-v3',
    timeout: Number(process.env.MAAS_TIMEOUT_MS || 4500)
  };
}

function clean(s, max) {
  return String(s == null ? '' : s).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max || 200);
}

async function handleChat(body) {
  const b = body || {};
  const childInput = clean(b.childInput, 200);
  const scene = clean(b.scene, 300);
  const goal = clean(b.goal, 120);

  if (!childInput) return { reply: '', fallback: true, reason: 'empty-input' };

  const low = childInput.toLowerCase();
  if (BLOCK_WORDS.some(w => low.indexOf(w) >= 0)) {
    return { reply: SAFE_REFUSE, fallback: true, reason: 'blocked' };
  }

  const c = cfg();
  if (!c.base || !c.key) {
    return { reply: '', fallback: true, reason: 'no-credentials' };
  }

  const sys = SYSTEM_TMPL
    .replace('{scene}', scene || '生活礼仪练习')
    .replace('{goal}', goal || '练习礼貌地说话')
    .replace('{childInput}', childInput);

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
        messages: [
          { role: 'system', content: sys },
          { role: 'user', content: childInput }
        ],
        temperature: 0.5,
        max_tokens: 160,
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
    return { reply: txt.slice(0, 120), model: data.model || c.model, usage: data.usage || null };
  } catch (e) {
    return { reply: '', fallback: true, reason: e.name === 'AbortError' ? 'timeout' : 'network' };
  } finally {
    clearTimeout(timer);
  }
}

module.exports = { handleChat, cfg, BLOCK_WORDS };

