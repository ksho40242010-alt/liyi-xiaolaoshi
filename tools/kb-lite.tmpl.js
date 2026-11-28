/* 由 tools/build_kb_lite.js 从 tools/kb-lite.tmpl.js 生成，不要直接改这个文件 */
window.KB = (function () {
  const ROWS = __ROWS__;
  const CJK = '\u3400-\u4dbf\u4e00-\u9fff';
  const CJK_RE = new RegExp('[' + CJK + ']');
  const SEG_RE = new RegExp('[a-z0-9]+|[' + CJK + ']+', 'g');
  const K1 = 1.4, B = 0.72, MIN = 4.0;
  const STOP_CHARS = new Set('的了吧嗎吗呢什怎这样在是有和与及或就都也很我你他它这那个上下中'.split(''));
  const STOP_BIGRAMS = new Set(['什么', '是什', '么是', '怎麼', '怎么', '怎样', '如何', '为何', '可以', '是否', '有没有', '请问', '一下', '哪些', '哪个', '多少', '为什']);
  const PAIRS = [['個', '个'], ['們', '们'], ['這', '这'], ['說', '说'], ['麼', '么'], ['為', '为'], ['對', '对'], ['會', '会'], ['來', '来'], ['時', '时'], ['間', '间'], ['開', '开'], ['關', '关'], ['聽', '听'], ['問', '问'], ['學', '学'], ['師', '师'], ['飯', '饭'], ['車', '车'], ['電', '电'], ['話', '话'], ['圖', '图'], ['書', '书'], ['館', '馆'], ['幫', '帮'], ['動', '动'], ['頭', '头'], ['臉', '脸'], ['閉', '闭'], ['讓', '让'], ['謝', '谢'], ['錯', '错'], ['氣', '气'], ['覺', '觉'], ['東', '东'], ['搶', '抢'], ['還', '还'], ['樣', '样'], ['點', '点'], ['兒', '儿'], ['語', '语'], ['識', '识'], ['記', '记'], ['歡', '欢'], ['樂', '乐'], ['傷', '伤'], ['難', '难'], ['過', '过'], ['準', '准'], ['備', '备'], ['禮', '礼'], ['儀', '仪'], ['潔', '洁'], ['淨', '净'], ['廁', '厕'], ['衛', '卫'], ['環', '环'], ['丟', '丢'], ['棄', '弃'], ['飲', '饮'], ['湯', '汤'], ['盤', '盘'], ['遲', '迟'], ['請', '请'], ['舉', '举'], ['課', '课'], ['業', '业'], ['題', '题'], ['寫', '写'], ['讀', '读'], ['講', '讲'], ['談', '谈'], ['靜', '静'], ['鬧', '闹'], ['場', '场'], ['專', '专'], ['網', '网'], ['頁', '页'], ['機', '机'], ['視', '视'], ['頻', '频'], ['錄', '录'], ['攝', '摄'], ['傳', '传'], ['給', '给'], ['帶', '带'], ['換', '换'], ['護', '护'], ['溫', '温'], ['嚇', '吓'], ['擔', '担'], ['興', '兴'], ['奮', '奋'], ['煩', '烦'], ['練', '练'], ['檢', '检'], ['結', '结'], ['論', '论'], ['選', '选'], ['擇', '择'], ['長', '长'], ['輩', '辈'], ['聲', '声'], ['響', '响'], ['邊', '边'], ['裡', '里'], ['裏', '里'], ['嗎', '吗'], ['幾', '几'], ['歲', '岁'], ['態', '态'], ['應', '应'], ['該', '该'], ['亂', '乱'], ['離', '离'], ['處', '处'], ['現', '现'], ['實', '实'], ['認', '认'], ['體', '体'], ['驗', '验'], ['鐘', '钟'], ['隨', '随'], ['總', '总'], ['數', '数'], ['據', '据']];
  const T2S = new Map(PAIRS);
  function simplify(s) { let o = ''; for (const ch of String(s || '')) o += (T2S.get(ch) || ch); return o; }
  function tok(t) {
    const out = []; const s = simplify(t).toLowerCase(); let m;
    SEG_RE.lastIndex = 0;
    while ((m = SEG_RE.exec(s)) !== null) {
      const seg = m[0];
      if (!CJK_RE.test(seg[0])) { out.push(seg); continue; }
      for (const ch of seg) out.push(ch);
      for (let i = 0; i < seg.length - 1; i++) out.push(seg.slice(i, i + 2));
    }
    return out;
  }
  function qterms(t) {
    const m = new Map();
    for (const k of tok(t)) {
      if (k.length === 1 && STOP_CHARS.has(k)) continue;
      if (STOP_BIGRAMS.has(k)) continue;
      m.set(k, (m.get(k) || 0) + 1);
    }
    return m;
  }
  const docs = [], heads = [], df = new Map();
  for (const r of ROWS) {
    const q = tok(r[1]), k = tok(r[3]), a = tok(r[2]);
    const t = q.concat(q, q, k, k, a);
    docs.push(t);
    heads.push(new Set(q.concat(k)));
    for (const x of new Set(t)) df.set(x, (df.get(x) || 0) + 1);
  }
  const N = ROWS.length;
  const avg = docs.reduce((s, d) => s + d.length, 0) / Math.max(N, 1) || 1;

  function search(query, limit) {
    const terms = qterms(query);
    if (!terms.size) return [];
    const strong = [...terms.keys()].filter((t) => t.length >= 2);
    const qn = String(query || '').toLowerCase().replace(/\s+/g, '');
    const hits = [];
    for (let i = 0; i < docs.length; i++) {
      const tf = new Map();
      for (const t of docs[i]) tf.set(t, (tf.get(t) || 0) + 1);
      const dl = docs[i].length || 1;
      let score = 0;
      for (const [term, qc] of terms) {
        const f = tf.get(term);
        if (!f) continue;
        const dfq = df.get(term) || 0;
        const idf = Math.log(1 + (N - dfq + 0.5) / (dfq + 0.5));
        score += qc * idf * (f * (K1 + 1)) / (f + K1 * (1 - B + B * dl / avg));
      }
      if (score <= 0) continue;
      const r = ROWS[i];
      if (qn) {
        if (simplify(r[1]).toLowerCase().replace(/\s+/g, '').indexOf(qn) >= 0) score += 6;
        if (simplify(r[3]).toLowerCase().replace(/\s+/g, '').indexOf(qn) >= 0) score += 4;
        if (simplify(r[2]).toLowerCase().indexOf(qn) >= 0) score += 1.2;
      }
      if (score < MIN) continue;
      if (strong.length) {
        const matched = strong.filter((t) => heads[i].has(t)).length;
        const need = strong.length >= 4 ? 2 : 1;
        if (matched < need) continue;
        if (strong.length >= 6 && matched / strong.length < 0.3) continue;
      }
      hits.push({ score, r });
    }
    hits.sort((a, b) => b.score - a.score);
    return hits.slice(0, limit || 1).map((h) => ({ q: h.r[1], a: h.r[2], topic: h.r[0], score: Math.round(h.score * 100) / 100 }));
  }
  return { search: search, count: ROWS.length };
})();
