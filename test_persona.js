'use strict';
/* 人格層一致性測試：瀏覽器與伺服器必須用同一份 persona.js */
const assert = require('assert');
const P = require('./public/js/persona');
const core = require('./lib/chat-core');

let n = 0;
function ok(name, fn) {
  try { fn(); n++; console.log('  PASS ' + name); }
  catch (e) { console.error('  FAIL ' + name + ' -> ' + e.message); process.exitCode = 1; }
}

ok('名字是「小禮」', () => assert.strictEqual(P.NAME, '小禮'));

ok('自由對話提示包含特殊教育與 30 字限制', () => {
  assert.ok(P.FREE_SYSTEM.indexOf('特殊教育需要') >= 0);
  assert.ok(P.FREE_SYSTEM.indexOf('30 個中文字') >= 0);
});

ok('提示要求不評價、不貼標籤、二選一', () => {
  assert.ok(P.FREE_SYSTEM.indexOf('不評價') >= 0);
  assert.ok(P.FREE_SYSTEM.indexOf('不貼標籤') >= 0);
  assert.ok(P.FREE_SYSTEM.indexOf('兩個簡單選擇') >= 0);
});

ok('情境提示會帶入場景、目標與孩子的話', () => {
  const s = P.STORY_SYSTEM('操場', '請求加入', '我可以玩嗎');
  assert.ok(s.indexOf('操場') >= 0 && s.indexOf('請求加入') >= 0 && s.indexOf('我可以玩嗎') >= 0);
});

ok('改寫提示會帶入知識庫答案', () => {
  const s = P.REWRITE_SYSTEM('先深呼吸，再說出自己的感受。');
  assert.ok(s.indexOf('先深呼吸') >= 0);
  assert.ok(s.indexOf('不要新增事實') >= 0);
});

ok('cleanReply 去掉 AI 開場、markdown、emoji', () => {
  const t = P.cleanReply('**作為一個人工智能**，你好呀 😊', 30);
  assert.ok(t.indexOf('人工智能') < 0);
  assert.ok(t.indexOf('*') < 0);
  assert.ok(t.indexOf('😊') < 0);
  assert.ok(t.length <= 30);
});

ok('cleanReply 去掉開頭的舞台指示', () => {
  const t = P.cleanReply('（輕聲）緊張是正常的，我在這裡陪你。', 40);
  assert.ok(t.indexOf('輕聲') < 0);
  assert.ok(t.indexOf('緊張') >= 0);
});

ok('cleanReply 對純英文回覆回空，讓上層走兜底', () => {
  assert.strictEqual(P.cleanReply('I am sorry, I cannot help with that.', 60), '');
});

ok('cleanReply 超長會截短', () => {
  const t = P.cleanReply('這是一句很長很長的話。'.repeat(10), 30);
  assert.ok(t.length <= 30);
});

ok('blocked 詞會攔截', () => {
  assert.strictEqual(P.isBlocked('我想自殺'), true);
  assert.strictEqual(P.isBlocked('我想和你一起玩'), false);
});

ok('伺服器與瀏覽器共用同一份人格', () => {
  assert.strictEqual(core.PERSONA, P.NAME);
  assert.strictEqual(core.PERSONA_DOC.FREE_SYSTEM, P.FREE_SYSTEM);
  assert.strictEqual(core.PERSONA_DOC.REWRITE_SYSTEM('x'), P.REWRITE_SYSTEM('x'));
});

ok('AI 新情境的設計提示是 JSON 且含圖片標籤', () => {
  assert.ok(P.SCENE_DESIGN_SYSTEM.indexOf('JSON') >= 0);
  assert.ok(P.SCENE_DESIGN_SYSTEM.indexOf('tag') >= 0);
  assert.ok(P.SCENE_TAGS.indexOf('play') >= 0);
});

ok('AI 新情境的角色提示會帶入場景與目標', () => {
  const s = P.SCENE_ROLEPLAY('公園排隊', '公園的滑梯前很多人', '練習排隊', 'queue');
  assert.ok(s.indexOf('公園的滑梯前很多人') >= 0);
  assert.ok(s.indexOf('練習排隊') >= 0);
  assert.ok(s.indexOf('queue') >= 0);
});

console.log('\n  PASS ' + n + ' / FAIL ' + (process.exitCode ? 1 : 0));
