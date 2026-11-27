/* 兒童畫像 + 每日觀察記錄
   全部存在本機，不收集姓名、不做測評、不上傳。
   刻意不叫「性格測試」：特殊教育裡給孩子貼標籤的風險遠大於收益，
   這裡只記錄「他怎麼表達」「什麼環境讓他緊張」「現在在練什麼」。 */

window.Profile = (function () {
  const PKEY = 'liyi.profile.v1';
  const JKEY = 'liyi.journal.v1';

  function blank() {
    return {
      createdAt: Date.now(),
      updatedAt: Date.now(),
      ageBand: '6-8',          // 6-8 / 9-11 / 12-15
      comm: 'mixed',            // speak 口語 / picture 圖卡 / aac 溝通板 / mixed 混合
      interests: [],            // 球類 畫畫 音樂 車 動物 數字 繪本
      sensitivities: [],        // 噪音 人多 被注視 觸摸 變化
      goals: ['join', 'wait', 'sorry'],   // 想先練的 3 個主題
      sessionLen: 10            // 單次時長（分鐘）
    };
  }

  function load() {
    try {
      const raw = localStorage.getItem(PKEY);
      if (!raw) return blank();
      const o = JSON.parse(raw);
      return Object.assign(blank(), o || {});
    } catch (e) { return blank(); }
  }

  function save(p) {
    const o = Object.assign(blank(), p || {});
    o.updatedAt = Date.now();
    try { localStorage.setItem(PKEY, JSON.stringify(o)); } catch (e) {}
    return o;
  }

  /* ---------- 每日記錄 ---------- */
  function listJournal() {
    try {
      const raw = localStorage.getItem(JKEY);
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch (e) { return []; }
  }

  function addEntry(e) {
    const all = listJournal();
    const item = {
      at: e.at || Date.now(),
      date: e.date || new Date().toISOString().slice(0, 10),
      topicId: e.topicId || '',
      scriptId: e.scriptId || '',
      support: Number(e.support) || 2,   // 3 獨立完成 / 2 提示後完成 / 1 需要較多支持
      mood: Number(e.mood) || 2,         // 3 放鬆 / 2 一般 / 1 緊張
      note: String(e.note || '').slice(0, 80)
    };
    all.unshift(item);
    const keep = all.slice(0, 400);
    try { localStorage.setItem(JKEY, JSON.stringify(keep)); } catch (err) {}
    return item;
  }

  function clearJournal() {
    try { localStorage.removeItem(JKEY); } catch (e) {}
  }

  /* 每個主題最近兩次的支持等級、情緒、次數 */
  function stats() {
    const all = listJournal();
    const by = {};
    all.forEach(e => {
      if (!e.topicId) return;
      const s = by[e.topicId] || (by[e.topicId] = { topicId: e.topicId, n: 0, last: [], moods: [] });
      s.n += 1;
      if (s.last.length < 2) s.last.push(e.support);
      s.moods.push(e.mood);
    });
    Object.keys(by).forEach(k => {
      const s = by[k];
      s.avgSupport = s.last.length ? s.last.reduce((a, b) => a + b, 0) / s.last.length : 0;
      s.avgMood = s.moods.length ? s.moods.reduce((a, b) => a + b, 0) / s.moods.length : 0;
    });
    return by;
  }

  return { blank, load, save, listJournal, addEntry, clearJournal, stats };
})();
