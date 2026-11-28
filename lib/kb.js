'use strict';
/* 離線知識庫
   數據：data/kb.db（SQLite，Node 內置 node:sqlite，零依賴）
   檢索：中文「單字 + 相鄰二字」切詞 + BM25 + 門檻過濾
   不需要聯網，也不需要任何模型。 */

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

const STOP_CHARS = new Set('的了吧嗎嗎呢什怎這樣在是有和與及或就都也很我你他它這那個上下中'.split(''));
const STOP_BIGRAMS = new Set([
  '什麼', '是什', '麼是', '怎麼', '怎麼', '怎樣', '如何', '爲何', '可以', '是否',
  '有沒有', '請問', '一下', '哪些', '哪個', '多少', '爲什'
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
      if (strong.length) {
        const matched = strong.filter((t) => this.head[i].has(t)).length;
        const need = strong.length >= 4 ? 2 : 1;
        if (matched < need) continue;
        if (strong.length >= 6 && matched / strong.length < 0.3) continue;
      }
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
    suggestions = conn.prepare("SELECT q FROM entries WHERE topic = '禮貌用語' LIMIT 3").all().map((r) => r.q);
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
  ['個','個'],['們','們'],['這','這'],['說','說'],['麼','麼'],['為','爲'],['對','對'],
  ['會','會'],['來','來'],['時','時'],['間','間'],['開','開'],['關','關'],['聽','聽'],
  ['問','問'],['學','學'],['師','師'],['飯','飯'],['車','車'],['電','電'],['話','話'],
  ['圖','圖'],['書','書'],['館','館'],['幫','幫'],['動','動'],['頭','頭'],['臉','臉'],
  ['閉','閉'],['讓','讓'],['謝','謝'],['錯','錯'],['氣','氣'],['覺','覺'],['東','東'],
  ['搶','搶'],['還','還'],['樣','樣'],['點','點'],['兒','兒'],['語','語'],['識','識'],
  ['記','記'],['歡','歡'],['樂','樂'],['傷','傷'],['難','難'],['過','過'],['準','準'],
  ['備','備'],['禮','禮'],['儀','儀'],['潔','潔'],['淨','淨'],['廁','廁'],['衛','衛'],
  ['環','環'],['丟','丟'],['棄','棄'],['飲','飲'],['湯','湯'],['盤','盤'],['遲','遲'],
  ['請','請'],['舉','舉'],['課','課'],['業','業'],['題','題'],['寫','寫'],['讀','讀'],
  ['講','講'],['談','談'],['靜','靜'],['鬧','鬧'],['場','場'],['專','專'],['網','網'],
  ['頁','頁'],['機','機'],['視','視'],['頻','頻'],['錄','錄'],['攝','攝'],['傳','傳'],
  ['給','給'],['帶','帶'],['換','換'],['護','護'],['溫','溫'],['嚇','嚇'],['擔','擔'],
  ['興','興'],['奮','奮'],['煩','煩'],['練','練'],['檢','檢'],['結','結'],['論','論'],
  ['選','選'],['擇','擇'],['長','長'],['輩','輩'],['聲','聲'],['響','響'],['邊','邊'],
  ['裡','裡'],['裡','裡'],['嗎','嗎'],['幾','幾'],['歲','歲'],['態','態'],['應','應'],
  ['該','該'],['亂','亂'],['離','離'],['處','處'],['現','現'],['實','實'],['認','認'],
  ['體','體'],['驗','驗'],['鐘','鍾'],['隨','隨'],['總','總'],['數','數'],['據','據'],
  ['麼','麼'],['過','過'],['開','開'],['關','關'],['雙','雙'],['單','單'],['聽','聽']
]);

function toSimplified(text) {
  let out = '';
  for (const ch of String(text || '')) out += (T2S.get(ch) || ch);
  return out;
}
