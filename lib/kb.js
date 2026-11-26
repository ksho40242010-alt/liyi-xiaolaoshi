'use strict';
/* 离线知识库
   数据：data/kb.db（SQLite，Node 内置 node:sqlite，零依赖）
   检索：中文「单字 + 相邻二字」切词 + BM25 + 门槛过滤
   不需要联网，也不需要任何模型。 */

const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const ROOT = path.join(__dirname, '..');
const KB_FILE = path.join(ROOT, 'data', 'kb.json');
const DB_FILE = path.join(ROOT, 'data', 'kb.db');

const CJK = '\u3400-\u4dbf\u4e00-\u9fff';
const CJK_RE = new RegExp('[' + CJK + ']');
const SEG_RE = new RegExp('[a-z0-9]+|[' + CJK + ']+', 'g');

const K1 = 1.4;
const B = 0.72;
const MIN_SCORE = 4.0;

const STOP_CHARS = new Set('的了吧嗎吗呢什怎这样在是有和与及或就都也很我你他它这那个上下中'.split(''));
const STOP_BIGRAMS = new Set([
  '什么', '是什', '么是', '怎麼', '怎么', '怎样', '如何', '为何', '可以', '是否',
  '有没有', '请问', '一下', '哪些', '哪个', '多少', '为什'
]);

function tokenize(text) {
  const out = [];
  const s = toSimplified(text).toLowerCase();
  let m;
  SEG_RE.lastIndex = 0;
  while ((m = SEG_RE.exec(s)) !== null) {
    const seg = m[0];
    if (!CJK_RE.test(seg[0])) { out.push(seg); continue; }
    for (const ch of seg) out.push(ch);
    for (let i = 0; i < seg.length - 1; i += 1) out.push(seg.slice(i, i + 2));
  }
  return out;
}

function queryTerms(text) {
  const terms = new Map();
  for (const tok of tokenize(text)) {
    if (tok.length === 1 && STOP_CHARS.has(tok)) continue;
    if (STOP_BIGRAMS.has(tok)) continue;
    terms.set(tok, (terms.get(tok) || 0) + 1);
  }
  return terms;
}

class Index {
  constructor(rows) {
    this.rows = rows;
    this.docs = [];
    this.head = [];
    this.df = new Map();
    for (const row of rows) {
      const q = tokenize(row.q);
      const k = tokenize(row.keywords);
      const a = tokenize(row.a);
      const toks = q.concat(q, q, k, k, a);
      this.docs.push(toks);
      this.head.push(new Set(q.concat(k)));
      for (const t of new Set(toks)) this.df.set(t, (this.df.get(t) || 0) + 1);
    }
    this.n = rows.length;
    this.avgdl = this.docs.reduce((s, d) => s + d.length, 0) / Math.max(this.n, 1) || 1;
  }

  search(query, limit) {
    const terms = queryTerms(query);
    if (!terms.size) return [];
    const strong = [...terms.keys()].filter((t) => t.length >= 2);
    const qn = String(query || '').toLowerCase().replace(/\s+/g, '');
    const hits = [];
    for (let i = 0; i < this.docs.length; i += 1) {
      const tf = new Map();
      for (const t of this.docs[i]) tf.set(t, (tf.get(t) || 0) + 1);
      const dl = this.docs[i].length || 1;
      let score = 0;
      for (const [term, qc] of terms) {
        const f = tf.get(term);
        if (!f) continue;
        const df = this.df.get(term) || 0;
        const idf = Math.log(1 + (this.n - df + 0.5) / (df + 0.5));
        score += qc * idf * (f * (K1 + 1)) / (f + K1 * (1 - B + B * dl / this.avgdl));
      }
      if (score <= 0) continue;
      const row = this.rows[i];
      if (qn) {
        if (String(row.q).toLowerCase().replace(/\s+/g, '').indexOf(qn) >= 0) score += 6;
        if (String(row.keywords || '').toLowerCase().replace(/\s+/g, '').indexOf(qn) >= 0) score += 4;
        if (String(row.a).toLowerCase().replace(/\s+/g, '').indexOf(qn) >= 0) score += 1.2;
      }
      if (score < MIN_SCORE) continue;
      if (strong.length && !strong.some((t) => this.head[i].has(t))) continue;
      hits.push({ score, row });
    }
    hits.sort((x, y) => y.score - x.score);
    return hits.slice(0, limit || 3);
  }
}

let db = null;
let cache = { stamp: 0, index: null };

function open() {
  if (db) return db;
  fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
  db = new DatabaseSync(DB_FILE);
  db.exec('PRAGMA journal_mode=WAL');
  db.exec(`CREATE TABLE IF NOT EXISTS entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    uid TEXT UNIQUE,
    topic TEXT,
    q TEXT NOT NULL,
    a TEXT NOT NULL,
    keywords TEXT,
    source TEXT DEFAULT 'kb.json',
    updated_at INTEGER
  )`);
  db.exec('CREATE INDEX IF NOT EXISTS idx_entries_topic ON entries(topic)');
  return db;
}

function loadFile() {
  if (!fs.existsSync(KB_FILE)) return [];
  const rows = JSON.parse(fs.readFileSync(KB_FILE, 'utf8'));
  return rows
    .filter((r) => (r.q || '').trim() && (r.a || '').trim())
    .map((r, i) => ({
      uid: r.uid || ('kb:' + i),
      topic: r.topic || '',
      q: String(r.q).trim(),
      a: String(r.a).trim(),
      keywords: r.k || r.keywords || '',
      source: 'kb.json'
    }));
}

function rebuild() {
  const conn = open();
  const rows = loadFile();
  conn.exec('DELETE FROM entries');
  const stmt = conn.prepare('INSERT INTO entries (uid, topic, q, a, keywords, source, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)');
  const now = Date.now();
  for (const r of rows) stmt.run(r.uid, r.topic, r.q, r.a, r.keywords, r.source, now);
  cache = { stamp: 0, index: null };
  return rows.length;
}

function init() {
  const conn = open();
  const n = conn.prepare('SELECT COUNT(*) AS c FROM entries').get().c;
  if (!n) rebuild();
  return conn.prepare('SELECT COUNT(*) AS c FROM entries').get().c;
}

function allRows() {
  return open().prepare('SELECT uid, topic, q, a, keywords FROM entries ORDER BY id').all();
}

function stats() {
  const conn = open();
  const total = conn.prepare('SELECT COUNT(*) AS c FROM entries').get().c;
  const topics = conn.prepare("SELECT DISTINCT topic FROM entries WHERE topic <> ''").all().map((r) => r.topic);
  return { entries: total, topics };
}

function search(query, limit) {
  const conn = open();
  const stamp = conn.prepare('SELECT COUNT(*) AS c, COALESCE(MAX(updated_at), 0) AS t FROM entries').get();
  const key = stamp.c * 1e13 + stamp.t;
  if (!cache.index || cache.stamp !== key) {
    cache = { stamp: key, index: new Index(allRows()) };
  }
  const hits = cache.index.search(query, limit);
  const answers = hits.map((h) => ({
    q: h.row.q, a: h.row.a, topic: h.row.topic, score: Math.round(h.score * 100) / 100
  }));
  let suggestions = [];
  if (!answers.length) {
    suggestions = conn.prepare("SELECT q FROM entries WHERE topic = '礼貌用语' LIMIT 3").all().map((r) => r.q);
  }
  return { query, answers, suggestions, entries: cache.index.n };
}

module.exports = { init, rebuild, search, stats, tokenize };

if (require.main === module) {
  const arg = process.argv[2];
  if (arg === '--rebuild') console.log('rebuilt:', rebuild());
  else console.log('entries:', init());
}


/* ---------- 繁→簡：小朋友用繁體輸入也能查到簡體條目 ---------- */
const T2S = new Map([
  ['個','个'],['們','们'],['這','这'],['說','说'],['麼','么'],['為','为'],['對','对'],
  ['會','会'],['來','来'],['時','时'],['間','间'],['開','开'],['關','关'],['聽','听'],
  ['問','问'],['學','学'],['師','师'],['飯','饭'],['車','车'],['電','电'],['話','话'],
  ['圖','图'],['書','书'],['館','馆'],['幫','帮'],['動','动'],['頭','头'],['臉','脸'],
  ['閉','闭'],['讓','让'],['謝','谢'],['錯','错'],['氣','气'],['覺','觉'],['東','东'],
  ['搶','抢'],['還','还'],['樣','样'],['點','点'],['兒','儿'],['語','语'],['識','识'],
  ['記','记'],['歡','欢'],['樂','乐'],['傷','伤'],['難','难'],['過','过'],['準','准'],
  ['備','备'],['禮','礼'],['儀','仪'],['潔','洁'],['淨','净'],['廁','厕'],['衛','卫'],
  ['環','环'],['丟','丢'],['棄','弃'],['飲','饮'],['湯','汤'],['盤','盘'],['遲','迟'],
  ['請','请'],['舉','举'],['課','课'],['業','业'],['題','题'],['寫','写'],['讀','读'],
  ['講','讲'],['談','谈'],['靜','静'],['鬧','闹'],['場','场'],['專','专'],['網','网'],
  ['頁','页'],['機','机'],['視','视'],['頻','频'],['錄','录'],['攝','摄'],['傳','传'],
  ['給','给'],['帶','带'],['換','换'],['護','护'],['溫','温'],['嚇','吓'],['擔','担'],
  ['興','兴'],['奮','奋'],['煩','烦'],['練','练'],['檢','检'],['結','结'],['論','论'],
  ['選','选'],['擇','择'],['長','长'],['輩','辈'],['聲','声'],['響','响'],['邊','边'],
  ['裡','里'],['裏','里'],['嗎','吗'],['幾','几'],['歲','岁'],['態','态'],['應','应'],
  ['該','该'],['亂','乱'],['離','离'],['處','处'],['現','现'],['實','实'],['認','认'],
  ['體','体'],['驗','验'],['鐘','钟'],['隨','随'],['總','总'],['數','数'],['據','据'],
  ['麼','么'],['過','过'],['開','开'],['關','关'],['雙','双'],['單','单'],['聽','听']
]);

function toSimplified(text) {
  let out = '';
  for (const ch of String(text || '')) out += (T2S.get(ch) || ch);
  return out;
}
