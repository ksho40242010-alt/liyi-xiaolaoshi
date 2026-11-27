/* 自適應計劃引擎
   原則：規則可解釋、可復現，不用黑箱模型下判斷。
   模型只負責把結論寫成老師看得懂的話，不參與「孩子行不行」的判定。

   支持等級 support：3 獨立完成 / 2 提示後完成 / 1 需要較多支持
*/

window.Plan = (function () {
  const PREREQ = {
    join: ['greet', 'turn'],
    wait: ['turn'],
    sorry: ['comfort'],
    share: ['turn'],
    queue: ['wait'],
    interrupt: ['listen'],
    help: ['greet'],
    refuse: ['need'],
    comfort: ['need'],
    thanks: ['greet'],
    greet: [], turn: [], quiet: [], listen: [], need: []
  };

  const SCRIPT_BY_TOPIC = {
    join: 's1', turn: 's1', wait: 's1', greet: 's1',
    sorry: 's3', comfort: 's4', quiet: 's5', thanks: 's6',
    interrupt: 's5', share: 's2'
  };

  function topicName(id) {
    const t = (window.CONTENT.topics || []).filter(x => x.id === id)[0];
    return t ? t.name : id;
  }

  function topicById(id) {
    return (window.CONTENT.topics || []).filter(x => x.id === id)[0] || null;
  }

  /* ---------- 單個主題的判定 ---------- */
  function levelOf(topicId, stats) {
    const s = stats[topicId];
    if (!s || !s.n) {
      return { level: 2, band: 'new', why: '第一次接觸，先看圖卡再進劇本，不急着要求說對。' };
    }
    const avg = s.avgSupport;
    if (avg >= 2.5) {
      return { level: 3, band: 'mastered', why: '最近兩次都能獨立完成，可以換新主題，兩週後再回來複習。' };
    }
    if (avg >= 1.5) {
      return { level: 2, band: 'practice', why: '提示一次就能完成，這次少給一張提示卡，讓孩子先自己試。' };
    }
    return { level: 1, band: 'support', why: '最近兩次需要較多支持，這次把目標拆成兩小步，先給步驟卡再示範。' };
  }

  function hintsFor(level) {
    return level === 3 ? 1 : (level === 2 ? 2 : 3);
  }

  /* ---------- 給老師的支持策略 ---------- */
  function strategies(profile, level, topicId) {
    const out = [];
    const t = topicById(topicId);
    if (profile.comm === 'picture' || profile.comm === 'aac') {
      out.push('先用圖卡示範一遍，再請孩子指認或點選，不要求馬上開口');
    } else if (profile.comm === 'speak') {
      out.push('先聽孩子自己說，說完再補充，不打斷');
    } else {
      out.push('口語和圖卡一起給，孩子能用哪種就用哪種回應');
    }
    if ((profile.sensitivities || []).indexOf('噪音') >= 0) {
      out.push('選安靜角落，提前告知會有什麼聲音');
    }
    if ((profile.sensitivities || []).indexOf('人多') >= 0) {
      out.push('先一對一練，穩定後再加一到兩個同伴');
    }
    if ((profile.sensitivities || []).indexOf('被注視') >= 0) {
      out.push('讓孩子背對其他人練習，減少被看着的壓力');
    }
    if ((profile.sensitivities || []).indexOf('變化') >= 0) {
      out.push('開始前先說清「今天只做這一個」，結束有固定收尾動作');
    }
    if ((profile.interests || []).length) {
      out.push('用「' + profile.interests.slice(0, 2).join('、') + '」舉例，孩子更容易進入');
    }
    if (level === 1) out.push('允許孩子用指、點頭代替說話，先說出一半也算完成');
    if (level === 3) out.push('孩子說完後追問一句「還有別的說法嗎」，擴展表達');
    if (t) out.push('練完回到圖卡「' + t.sentence + '」，讓孩子再複述一遍');
    return out.slice(0, 3);
  }

  /* ---------- 生成一週計劃 ---------- */
  function build(profile, stats, journal) {
    const validIds = (window.CONTENT.topics || []).map(t => t.id);
    const goals = (profile.goals || []).filter(id => validIds.indexOf(id) >= 0).slice(0, 3);
    let seq = goals.slice();

    // 把已經是 mastered 的目標換掉，避免重複練已經會的
    seq = seq.map(id => {
      const lv = levelOf(id, stats);
      if (lv.band !== 'mastered') return id;
      const next = validIds.filter(x => x !== id && levelOf(x, stats).band !== 'mastered')[0];
      return next || id;
    });

    // 需要較多支持的主題，前面先插一個前置主題
    const expanded = [];
    seq.forEach(id => {
      const lv = levelOf(id, stats);
      if (lv.band === 'support') {
        const pre = (PREREQ[id] || []).filter(p => validIds.indexOf(p) >= 0)[0];
        if (pre && expanded.indexOf(pre) < 0) expanded.push(pre);
      }
      if (expanded.indexOf(id) < 0) expanded.push(id);
    });

    // 補足到 5 天
    const p0 = (window.CONTENT.topics || []).filter(t => t.level === 'P0').map(t => t.id);
    p0.forEach(id => { if (expanded.length < 5) expanded.push(id); });
    validIds.forEach(id => { if (expanded.length < 5) expanded.push(id); });

    // 最近的記錄裡情緒偏低 → 縮短時長、降低語言負荷
    const recent = (journal || []).slice(0, 5);
    const lowMood = recent.length >= 2 && recent.reduce((a, e) => a + e.mood, 0) / recent.length <= 1.6;
    const len = lowMood ? Math.max(5, Math.round(profile.sessionLen * 0.6)) : profile.sessionLen;

    const days = [];
    for (let d = 0; d < 5; d++) {
      const topicId = expanded[d] || expanded[expanded.length - 1];
      const lv = levelOf(topicId, stats);
      const isReview = d === 4;
      const day = {
        day: d + 1,
        topicId: topicId,
        topicName: topicName(topicId),
        scriptId: isReview ? '' : (SCRIPT_BY_TOPIC[topicId] || 's1'),
        activity: isReview ? 'draw' : (d === 0 ? 'cards' : 'story'),
        minutes: len,
        level: lv.level,
        band: lv.band,
        hints: hintsFor(lv.level),
        why: isReview
          ? (lowMood ? '這周情緒偏緊，最後一天改成繪畫 + 複述，不出聲也能練。' : '最後一天做複習，把這一週學過的用繪畫串起來。')
          : lv.why
      };
      day.strategies = strategies(profile, lv.level, topicId);
      days.push(day);
    }

    return {
      weekStart: new Date().toISOString().slice(0, 10),
      lowMood: lowMood,
      days: days
    };
  }

  /* ---------- 週報 ---------- */
  function report(profile, stats, journal) {
    const all = journal || [];
    const week = all.filter(e => Date.now() - e.at < 7 * 864e5);
    const dates = {};
    week.forEach(e => { dates[e.date] = 1; });
    const topics = {};
    week.forEach(e => { if (e.topicId) topics[e.topicId] = (topics[e.topicId] || 0) + 1; });

    const moods = { 3: 0, 2: 0, 1: 0 };
    week.forEach(e => { if (moods[e.mood] != null) moods[e.mood] += 1; });

    const avg = week.length ? week.reduce((a, e) => a + e.support, 0) / week.length : 0;

    const ranked = Object.keys(topics).map(id => ({
      id: id, name: topicName(id), n: topics[id], lv: levelOf(id, stats)
    })).sort((a, b) => b.lv.level - a.lv.level);

    const advice = [];
    if (!week.length) {
      advice.push('還沒有記錄。先陪孩子做一次圖卡，再記一條，系統才知道從哪裡開始。');
    } else {
      if (dates && Object.keys(dates).length >= 3) {
        advice.push('這周練了 ' + Object.keys(dates).length + ' 天，節奏是穩的，繼續保持。');
      } else {
        advice.push('這週記錄 ' + Object.keys(dates).length + ' 天，可以固定在同一個時段練，孩子更容易預期。');
      }
      const strong = ranked.filter(r => r.lv.band === 'mastered')[0];
      const weak = ranked.filter(r => r.lv.band === 'support')[0];
      if (strong) advice.push('「' + strong.name + '」已經能獨立完成，下週可以換成新主題，兩週後再複習。');
      if (weak) advice.push('「' + weak.name + '」還需要較多支持，建議拆成兩小步，先讓孩子做前半段。');
      if (moods[1] >= 2) advice.push('有 ' + moods[1] + ' 次情緒偏緊，練習前先給固定預告，時長縮短到 5 分鐘。');
      if (!strong && !weak && week.length >= 2) advice.push('目前穩定在「提示後完成」，可以適當少給一張提示卡，試試獨立完成。');
    }

    return {
      days: Object.keys(dates).length,
      entries: week.length,
      topics: ranked,
      avgSupport: Math.round(avg * 100) / 100,
      mood: moods,
      advice: advice.slice(0, 3)
    };
  }

  /* 教師端一行摘要 */
  function summaryLine(profile, stats, journal) {
    const r = report(profile, stats, journal);
    if (!r.entries) return '還沒有練習記錄';
    return '近 7 天 ' + r.days + ' 天 · 平均支持等級 ' + r.avgSupport.toFixed(1) + '/3 · ' +
      (r.topics[0] ? '最近在練「' + r.topics[0].name + '」' : '');
  }

  return { PREREQ, SCRIPT_BY_TOPIC, levelOf, hintsFor, strategies, build, report, summaryLine, topicName };
})();
