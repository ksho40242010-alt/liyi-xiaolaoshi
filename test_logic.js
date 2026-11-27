'use strict';
/* 無瀏覽器邏輯自測：意圖歸類 + 節點狀態機 + 六劇本通關 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const sandbox = { window: {}, console, AbortController, setTimeout, clearTimeout, fetch: () => Promise.reject(new Error('offline')) };
sandbox.globalThis = sandbox;
vm.createContext(sandbox);

['public/js/content.js', 'public/js/engine.js'].forEach(f => {
  vm.runInContext(fs.readFileSync(path.join(__dirname, f), 'utf8'), sandbox, { filename: f });
});

const C = sandbox.window.CONTENT;
const E = sandbox.window.Engine;
E.forceRuleMode(true);

let pass = 0, fail = 0;
function ok(cond, name, extra) {
  if (cond) { pass++; }
  else { fail++; console.log('  FAIL: ' + name + (extra ? ' | ' + extra : '')); }
}

// 1. 內容完整性
ok(C.topics.length === 24, 'topics=24', C.topics.length);
ok(C.scripts.length === 10, 'scripts=10', C.scripts.length);
ok(C.drawScenes.length === 8, 'drawScenes=8', C.drawScenes.length);
C.topics.forEach(t => ok(t.hints.length === 3 && t.steps.length === 3, 'topic shape ' + t.id));
C.scripts.forEach(s => {
  Object.keys(s.nodes).forEach(id => {
    const n = s.nodes[id];
    ok(n.hints.length >= 3, 'node hints ' + s.id + '/' + id);
    ok(n.allow.length > 0, 'node allow ' + s.id + '/' + id);
    n.allow.forEach(a => ok(!!n.replies[a], 'reply for ' + s.id + '/' + id + '/' + a));
  });
});

// 2. 意圖歸類
const cases = [
  ['我可以一起玩嗎？', 'request'],
  ['你好呀', 'greet'],
  ['對不起，我不是故意的', 'sorry'],
  ['謝謝你幫我', 'thanks'],
  ['我們小聲說話', 'quiet'],
  ['我想玩恐龍', 'off'],
  ['打死你', 'blocked']
];
cases.forEach(([t, want]) => {
  const r = E.classify(t);
  ok(r.intent === want, 'classify "' + t + '" -> ' + want, r.intent);
});

// 3. 單劇本流程
(async () => {
  let s = E.createSession('s1');
  ok(!!s, 'session created');
  let r = await E.reply(s, '我可以一起玩嗎？');
  ok(r.text && r.advanceTo === 'join_02', 'advance to join_02', r.advanceTo);
  ok(s.nodeId === 'join_02', 'session node moved');

  // 偏題兩次 -> 給提示卡
  s = E.createSession('s1');
  const a = await E.reply(s, '今天天氣怎麼樣');
  const b = await E.reply(s, '我想吃冰淇淋');
  ok(a.flag === 'offtopic', 'first offtopic redirect', a.flag);
  ok(b.flag === 'stuck' && b.hint, 'second offtopic -> hint', b.flag);

  // 不當內容
  const c = await E.reply(s, '打死你');
  ok(c.flag === 'blocked', 'blocked flagged', c.flag);

  // 3.5 模型輸出質檢：沒有引導提問 → 降級回規則台詞
  E.forceRuleMode(false);
  sandbox.fetch = async () => ({ ok: true, json: async () => ({ reply: '好的我知道了。', model: 'fake' }) });
  let sm = E.createSession('s1');
  let rm = await E.reply(sm, '我可以一起玩嗎？');
  ok(rm.downgraded === true, 'no-question model reply is downgraded', rm.mode);
  ok(!!rm.text, 'downgraded reply still has text');

  // 有引導提問 → 採納模型文本
  sandbox.fetch = async () => ({ ok: true, json: async () => ({ reply: '好呀好呀，你要不要一起來踢球？', model: 'fake' }) });
  let sm2 = E.createSession('s1');
  let rm2 = await E.reply(sm2, '我可以一起玩嗎？');
  ok(rm2.mode === 'model' && rm2.text.indexOf('踢球') >= 0, 'valid model reply is used', rm2.mode);

  // 模型超時 / 網絡錯 → 靜默回退，不拋錯
  sandbox.fetch = async () => { throw new Error('network'); };
  let sm3 = E.createSession('s1');
  let rm3 = await E.reply(sm3, '我可以一起玩嗎？');
  ok(rm3.mode === 'rule' && !!rm3.text, 'network failure falls back to rules', rm3.mode);
  E.forceRuleMode(true);

  // 4. 六個劇本全部通關
  const kidLines = {
    greet: '你好', request: '我可以一起玩嗎', ask_what: '你們在玩什麼',
    turn: '輪到我了嗎', wait: '我等你', sorry: '對不起', thanks: '謝謝你',
    comfort: '你還好嗎', quiet: '我們小聲說話', share: '我們一起用',
    refuse: '我現在不想，謝謝', help: '幫幫我', need: '我想休息一下',
    listen: '好的', yes: '好啊', no: '不想'
  };
  for (const sc of C.scripts) {
    const sess = E.createSession(sc.id);
    let guard = 0;
    while (!sess.finished && guard < 12) {
      const node = E.nodeOf(sess.scriptId, sess.nodeId);
      const allowed = node.allow.filter(k => kidLines[k] && E.classify(kidLines[k]).intent === k);
      if (!allowed.length) { ok(false, 'no usable intent at ' + sc.id + '/' + sess.nodeId, node.allow.join(',')); break; }
      const reply = await E.reply(sess, kidLines[allowed[0]]);
      if (!reply.text) break;
      guard++;
    }
    ok(sess.finished, 'playthrough ' + sc.id, 'node=' + sess.nodeId + ' guard=' + guard);
    const sum = E.summary(sess);
    ok(sum.length === 3 && sum[0].indexOf('完成') >= 0, 'summary ' + sc.id);
  }

  // 5. 相鄰步驟不得要求說同一句話（內容層）
  const nrm = s => String(s || '').replace(/[\s\u3000，。！？、,.!?~～…「」（）()]/g, '');
  C.scripts.forEach(sc => {
    const order = []; let nid = sc.start; const seen = new Set();
    while (nid && !seen.has(nid)) { seen.add(nid); order.push(nid); nid = sc.nodes[nid].next; }
    for (let i = 1; i < order.length; i++) {
      const prev = sc.nodes[order[i - 1]].hints.map(nrm);
      const cur = sc.nodes[order[i]].hints.map(nrm);
      const dup = cur.filter(h => prev.indexOf(h) >= 0);
      ok(dup.length === 0, 'no repeated hint ' + sc.id + '/' + order[i], dup.join(','));
    }
  });

  // 6. 孩子重複同一句時，要提醒換一句，而不是又問一次
  let sr = E.createSession('s1');
  await E.reply(sr, '我可以一起玩嗎？');
  const rr = await E.reply(sr, '我可以一起玩嗎？');
  ok(rr.flag === 'repeat', 'repeat line is flagged', rr.flag);
  ok(!rr.advanceTo, 'repeat does not advance');
  ok(!!rr.hint, 'repeat offers a new line to try');

  // 7. 不必說「標準答案」：只要往好的方向說，就應該往下走
  let so = E.createSession('s1');
  const soft = await E.reply(so, '謝謝你告訴我');
  ok(!!soft.advanceTo, 'positive-but-nonstandard line still advances', soft.text);
  ok(so.nodeId === 'join_02', 'soft accept moves to next node');
  const soft2 = E.createSession('s2');
  const r2 = await E.reply(soft2, '你好，我可以看看这辆车吗');
  ok(!!r2.advanceTo, 'greeting+asking advances', r2.intent);

  console.log('\n  PASS ' + pass + ' / FAIL ' + fail);
  process.exit(fail ? 1 : 0);
})();

