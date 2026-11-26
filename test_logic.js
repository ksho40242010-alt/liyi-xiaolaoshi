'use strict';
/* 无浏览器逻辑自测：意图归类 + 节点状态机 + 六剧本通关 */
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

// 1. 内容完整性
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

// 2. 意图归类
const cases = [
  ['我可以一起玩吗？', 'request'],
  ['你好呀', 'greet'],
  ['对不起，我不是故意的', 'sorry'],
  ['谢谢你帮我', 'thanks'],
  ['我们小声说话', 'quiet'],
  ['我想玩恐龙', 'off'],
  ['打死你', 'blocked']
];
cases.forEach(([t, want]) => {
  const r = E.classify(t);
  ok(r.intent === want, 'classify "' + t + '" -> ' + want, r.intent);
});

// 3. 单剧本流程
(async () => {
  let s = E.createSession('s1');
  ok(!!s, 'session created');
  let r = await E.reply(s, '我可以一起玩吗？');
  ok(r.text && r.advanceTo === 'join_02', 'advance to join_02', r.advanceTo);
  ok(s.nodeId === 'join_02', 'session node moved');

  // 偏题两次 -> 给提示卡
  s = E.createSession('s1');
  const a = await E.reply(s, '今天天气怎么样');
  const b = await E.reply(s, '我想吃冰淇淋');
  ok(a.flag === 'offtopic', 'first offtopic redirect', a.flag);
  ok(b.flag === 'stuck' && b.hint, 'second offtopic -> hint', b.flag);

  // 不当内容
  const c = await E.reply(s, '打死你');
  ok(c.flag === 'blocked', 'blocked flagged', c.flag);

  // 3.5 模型输出质检：没有引导提问 → 降级回规则台词
  E.forceRuleMode(false);
  sandbox.fetch = async () => ({ ok: true, json: async () => ({ reply: '好的我知道了。', model: 'fake' }) });
  let sm = E.createSession('s1');
  let rm = await E.reply(sm, '我可以一起玩吗？');
  ok(rm.downgraded === true, 'no-question model reply is downgraded', rm.mode);
  ok(!!rm.text, 'downgraded reply still has text');

  // 有引导提问 → 采纳模型文本
  sandbox.fetch = async () => ({ ok: true, json: async () => ({ reply: '好呀好呀，你要不要一起来踢球？', model: 'fake' }) });
  let sm2 = E.createSession('s1');
  let rm2 = await E.reply(sm2, '我可以一起玩吗？');
  ok(rm2.mode === 'model' && rm2.text.indexOf('踢球') >= 0, 'valid model reply is used', rm2.mode);

  // 模型超时 / 网络错 → 静默回退，不抛错
  sandbox.fetch = async () => { throw new Error('network'); };
  let sm3 = E.createSession('s1');
  let rm3 = await E.reply(sm3, '我可以一起玩吗？');
  ok(rm3.mode === 'rule' && !!rm3.text, 'network failure falls back to rules', rm3.mode);
  E.forceRuleMode(true);

  // 4. 六个剧本全部通关
  const kidLines = {
    greet: '你好', request: '我可以一起玩吗', ask_what: '你们在玩什么',
    turn: '轮到我了吗', wait: '我等你', sorry: '对不起', thanks: '谢谢你',
    comfort: '你还好吗', quiet: '我们小声说话', share: '我们一起用',
    refuse: '我现在不想，谢谢', help: '帮帮我', need: '我想休息一下',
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

  console.log('\n  PASS ' + pass + ' / FAIL ' + fail);
  process.exit(fail ? 1 : 0);
})();

