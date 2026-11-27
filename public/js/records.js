/* 學習記錄：本地保存，不聯網、不上傳
   本機 localStorage 上限 200 條，老師可一鍵導出 CSV。 */

window.Records = (function () {
  const KEY = 'liyi.records.v1';
  const MAX = 200;

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch (e) { return []; }
  }

  function save(rec) {
    const all = load();
    const item = {
      at: rec.at || Date.now(),
      title: rec.title || '',
      goal: rec.goal || '',
      done: rec.done || 0,
      total: rec.total || 0,
      hints: rec.hints || 0,
      seconds: rec.seconds || 0,
      spoken: rec.spoken || 0,
      turns: (rec.turns || []).slice(-20)
    };
    all.unshift(item);
    const trimmed = all.slice(0, MAX);
    try { localStorage.setItem(KEY, JSON.stringify(trimmed)); } catch (e) {}
    return item;
  }

  function list() { return load(); }

  function clear() {
    try { localStorage.removeItem(KEY); } catch (e) {}
  }

  function fmtTime(ts) {
    const d = new Date(ts);
    const p = (n) => (n < 10 ? '0' + n : '' + n);
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) +
      ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }

  /* 導出 CSV：帶 BOM，Excel 直接打開不亂碼 */
  function toCSV() {
    const rows = [['時間', '劇本', '目標', '完成環節', '總環節', '提示次數', '用時(秒)', '跟讀次數']];
    load().forEach(r => {
      rows.push([
        fmtTime(r.at), r.title, r.goal, r.done, r.total, r.hints, r.seconds, r.spoken
      ]);
    });
    const csv = rows.map(line => line.map(v => {
      const s = String(v == null ? '' : v);
      return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    }).join(',')).join('\r\n');
    return '\uFEFF' + csv;
  }

  function toJSON() {
    return JSON.stringify({
      exportedAt: new Date().toISOString(),
      records: load()
    }, null, 2);
  }

  return { save, list, clear, toCSV, toJSON, fmtTime };
})();
