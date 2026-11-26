/* 可玩性层：今天的小任务 / 星星 / 徽章
   全部存在本地（localStorage），不需要登录，也不上传。
   设计原则：一次只给 3 个小任务，用「做完打勾 + 星星」而不是分数。 */

window.Play = (function () {
  const KEY = 'liyi.play.v1';
  const C = window.CONTENT;
  const TOPIC_IDS = C.topics.map((t) => t.id);

  /* 剧本 → 图卡主题（练完剧本，对应主题就算做过） */
  const SCRIPT_TOPIC = {
    s1: 'join', s2: 'borrow', s3: 'sorry', s4: 'comfort', s5: 'quiet',
    s6: 'thanks', s7: 'table', s8: 'help', s9: 'cough', s10: 'intro'
  };

  const BADGES = [
    { id: 'first', icon: '🌱', name: '第一步', tip: '完成第一个情境', test: (s) => s.scripts.length >= 1 },
    { id: 'three', icon: '🎯', name: '三个情境', tip: '完成 3 个不同情境', test: (s) => s.scripts.length >= 3 },
    { id: 'star6', icon: '⭐', name: '六颗星', tip: '收集 6 颗星', test: (s) => s.stars >= 6 },
    { id: 'daily', icon: '✅', name: '今日全勤', tip: '一天做完 3 个小任务', test: (s) => s.tasks.length > 0 && s.tasks.every((id) => s.done.indexOf(id) >= 0) },
    { id: 'ten', icon: '🏅', name: '十次练习', tip: '完成 10 次情境练习', test: (s) => s.scripts.length >= 10 }
  ];

  function dayKey(d) {
    const t = d || new Date();
    return t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0');
  }

  function hash(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i += 1) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return Math.abs(h);
  }

  function pickTasks(key) {
    const h = hash(key);
    const picked = [];
    let i = 0;
    while (picked.length < 3 && i < TOPIC_IDS.length * 3) {
      const idx = (h + i * 7) % TOPIC_IDS.length;
      const id = TOPIC_IDS[idx];
      if (picked.indexOf(id) < 0) picked.push(id);
      i += 1;
    }
    return picked;
  }

  function fresh() {
    return { day: '', tasks: [], done: [], stars: 0, scripts: [], badges: [], seen: {} };
  }

  let st = fresh();
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) st = Object.assign(fresh(), JSON.parse(raw) || {});
  } catch (e) { /* ignore */ }

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) { /* ignore */ }
  }

  function ensureDay() {
    const k = dayKey();
    if (st.day !== k) {
      st.day = k;
      st.tasks = pickTasks(k);
      st.done = [];
      save();
    }
    if (!st.tasks || !st.tasks.length) { st.tasks = pickTasks(dayKey()); save(); }
  }

  function newBadges() {
    const got = [];
    BADGES.forEach((b) => {
      if (st.badges.indexOf(b.id) < 0 && b.test(st)) {
        st.badges.push(b.id);
        got.push(b);
      }
    });
    if (got.length) save();
    return got;
  }

  function complete(topicId) {
    ensureDay();
    const isTask = st.tasks.indexOf(topicId) >= 0;
    const already = st.done.indexOf(topicId) >= 0;
    if (!isTask || already) return { task: isTask, already: already, star: false, badges: [] };
    st.done.push(topicId);
    st.stars += 1;
    save();
    return { task: true, already: false, star: true, badges: newBadges() };
  }

  function addScript(scriptId) {
    ensureDay();
    const first = st.scripts.indexOf(scriptId) < 0;
    if (first) st.scripts.push(scriptId);
    st.stars += 1;
    let taskStar = false;
    const topic = SCRIPT_TOPIC[scriptId];
    if (topic) {
      const r = complete(topic);
      taskStar = !!r.star;
    }
    save();
    return { first: first, star: true, taskStar: taskStar, badges: newBadges() };
  }

  function view() {
    ensureDay();
    return {
      day: st.day,
      tasks: st.tasks.map((id) => {
        const t = C.topics.filter((x) => x.id === id)[0] || { id: id, name: id, icon: '📘', sentence: '' };
        return { id: id, name: t.name, icon: t.icon, sentence: t.sentence, done: st.done.indexOf(id) >= 0 };
      }),
      stars: st.stars,
      scripts: st.scripts.length,
      badges: BADGES.map((b) => ({ id: b.id, icon: b.icon, name: b.name, tip: b.tip, got: st.badges.indexOf(b.id) >= 0 }))
    };
  }

  function reset() {
    st = fresh();
    save();
  }

  return { view: view, complete: complete, addScript: addScript, badges: BADGES, reset: reset };
})();
