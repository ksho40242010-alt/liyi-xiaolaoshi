'use strict';
/* 自适应计划引擎测试：判定规则、计划生成、周报、隐私边界
   用法：node test_plan.js */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const store = {};
const sandbox = {
  window: {}, console, Date, JSON, Math,
  localStorage: {
    getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; }
  }
};
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
['public/js/content.js', 'public/js/profile.js', 'public/js/plan.js'].forEach(f => {
  vm.runInContext(fs.readFileSync(path.join(__dirname, f), 'utf8'), sandbox, { filename: f });
});
const C = sandbox.window.CONTENT;
const P = sandbox.window.Plan;
const Pr = sandbox.window.Profile;

let pass = 0, fail = 0;
const ok = (c, name, extra) => {
  if (c) { pass++; }
  else { fail++; console.log('  FAIL: ' + name + (extra !== undefined ? ' | ' + extra : '')); }
};
const eq = (a, b, name) => ok(a === b, name, 'got ' + a + ' want ' + b);

function reset() { Pr.clearJournal(); }

/* ---------- 1. 判定规则 ---------- */
reset();
let st = Pr.stats();
let lv = P.levelOf('join', st);
eq(lv.band, 'new', 'no record -> new');
eq(lv.level, 2, 'new -> level 2');

function addTwo(topic, support, mood) {
  Pr.addEntry({ topicId: topic, support: support, mood: mood || 2 });
  Pr.addEntry({ topicId: topic, support: support, mood: mood || 2 });
}

reset(); addTwo('join', 3);
st = Pr.stats();
lv = P.levelOf('join', st);
eq(lv.band, 'mastered', 'two independent -> mastered');
eq(P.hintsFor(lv.level), 1, 'mastered -> 1 hint');

reset(); addTwo('join', 2);
lv = P.levelOf('join', Pr.stats());
eq(lv.band, 'practice', 'two prompted -> practice');
eq(P.hintsFor(lv.level), 2, 'practice -> 2 hints');

reset(); addTwo('join', 1);
lv = P.levelOf('join', Pr.stats());
eq(lv.band, 'support', 'two supported -> support');
eq(P.hintsFor(lv.level), 3, 'support -> 3 hints');

// 只看最近两次：3,3,1,1 -> 最近两次是 1,1 -> support
reset();
Pr.addEntry({ topicId: 'join', support: 1 });
Pr.addEntry({ topicId: 'join', support: 1 });
Pr.addEntry({ topicId: 'join', support: 3 });
Pr.addEntry({ topicId: 'join', support: 3 });
eq(P.levelOf('join', Pr.stats()).band, 'mastered', 'only latest two matter');

/* ---------- 2. 计划生成 ---------- */
reset();
const profile = Pr.save({ goals: ['join', 'wait', 'sorry'], sessionLen: 10, comm: 'picture', interests: ['汽车'], sensitivities: ['噪音'] });

let plan = P.build(Pr.load(), Pr.stats(), Pr.listJournal());
eq(plan.days.length, 5, 'plan has 5 days');
ok(plan.days.every(d => C.topics.some(t => t.id === d.topicId)), 'all topic ids valid');
ok(plan.days.every(d => d.strategies.length === 3), 'each day 3 strategies');
eq(plan.days[0].minutes, 10, 'minutes from profile');
eq(plan.days[4].activity, 'draw', 'day5 is drawing review');
ok(plan.days[0].strategies.join('').indexOf('图卡') >= 0, 'picture comm -> card strategy');
ok(plan.days[0].strategies.join('').indexOf('安静') >= 0, 'noise sensitivity -> quiet corner');

/* 需要支持的主题前面会插前置主题 */
reset();
addTwo('join', 1);
plan = P.build(Pr.load(), Pr.stats(), Pr.listJournal());
const ids = plan.days.map(d => d.topicId);
ok(ids.indexOf('greet') >= 0 || ids.indexOf('turn') >= 0, 'prerequisite inserted before supported topic', ids.join(','));
ok(ids.indexOf('join') > ids.indexOf('greet') || ids.indexOf('join') > ids.indexOf('turn'),
  'prerequisite comes before target', ids.join(','));

/* 已掌握的目标会被换掉 */
reset();
addTwo('join', 3);
plan = P.build(Pr.load(), Pr.stats(), Pr.listJournal());
ok(plan.days[0].topicId !== 'join' && C.topics.some(t => t.id === plan.days[0].topicId), 'mastered goal replaced by another topic', plan.days[0].topicId);

/* 情绪偏低 -> 时长缩短 + 最后一天绘画 */
reset();
Pr.addEntry({ topicId: 'join', support: 2, mood: 1 });
Pr.addEntry({ topicId: 'wait', support: 2, mood: 1 });
plan = P.build(Pr.load(), Pr.stats(), Pr.listJournal());
eq(plan.lowMood, true, 'low mood detected');
ok(plan.days[0].minutes < 10, 'minutes reduced on low mood', plan.days[0].minutes);
eq(plan.days[4].activity, 'draw', 'low mood -> day5 drawing');

/* ---------- 3. 周报 ---------- */
reset();
let r = P.report(Pr.load(), Pr.stats(), []);
eq(r.entries, 0, 'empty report entries');
ok(r.advice.length >= 1 && r.advice[0].indexOf('还没有') >= 0, 'empty report gives starting advice');

reset();
Pr.addEntry({ topicId: 'join', support: 3, mood: 3 });
Pr.addEntry({ topicId: 'join', support: 3, mood: 3 });
Pr.addEntry({ topicId: 'wait', support: 1, mood: 1 });
Pr.addEntry({ topicId: 'wait', support: 1, mood: 1 });
r = P.report(Pr.load(), Pr.stats(), Pr.listJournal());
eq(r.entries, 4, 'report counts entries this week');
eq(r.days, 1, 'report counts distinct days');
ok(r.avgSupport > 0 && r.avgSupport <= 3, 'avg support in range', r.avgSupport);
ok(r.advice.length >= 2, 'advice generated', r.advice.length);
ok(r.advice.join('').indexOf('已经能独立完成') >= 0, 'advice mentions mastered topic');
ok(r.advice.join('').indexOf('需要较多支持') >= 0, 'advice mentions supported topic');

/* ---------- 4. 隐私边界 ---------- */
const p = Pr.load();
const keys = Object.keys(p);
ok(!keys.some(k => /name|姓名|id号码|phone|phone|address|email/i.test(k)), 'profile stores no identity fields', keys.join(','));
ok(JSON.stringify(p).indexOf('@') < 0, 'profile contains no email-like string');

/* ---------- 5. 教师端摘要 ---------- */
const line = P.summaryLine(Pr.load(), Pr.stats(), Pr.listJournal());
ok(typeof line === 'string' && line.length > 0, 'teacher summary non-empty', line);

console.log('\n  PASS ' + pass + ' / FAIL ' + fail);
process.exit(fail ? 1 : 0);

