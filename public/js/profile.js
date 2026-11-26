/* 儿童画像 + 每日观察记录
   全部存在本机，不收集姓名、不做测评、不上传。
   刻意不叫「性格测试」：特殊教育里给孩子贴标签的风险远大于收益，
   这里只记录「他怎么表达」「什么环境让他紧张」「现在在练什么」。 */

window.Profile = (function () {
  const PKEY = 'liyi.profile.v1';
  const JKEY = 'liyi.journal.v1';

  function blank() {
    return {
      createdAt: Date.now(),
      updatedAt: Date.now(),
      ageBand: '6-8',          // 6-8 / 9-11 / 12-15
      comm: 'mixed',            // speak 口语 / picture 图卡 / aac 沟通板 / mixed 混合
      interests: [],            // 球类 画画 音乐 车 动物 数字 绘本
      sensitivities: [],        // 噪音 人多 被注视 触摸 变化
      goals: ['join', 'wait', 'sorry'],   // 想先练的 3 个主题
      sessionLen: 10            // 单次时长（分钟）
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

  /* ---------- 每日记录 ---------- */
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
      support: Number(e.support) || 2,   // 3 独立完成 / 2 提示后完成 / 1 需要较多支持
      mood: Number(e.mood) || 2,         // 3 放松 / 2 一般 / 1 紧张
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

  /* 每个主题最近两次的支持等级、情绪、次数 */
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
