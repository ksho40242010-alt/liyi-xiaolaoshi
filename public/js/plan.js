/* 自适应计划引擎
   原则：规则可解释、可复现，不用黑箱模型下判断。
   模型只负责把结论写成老师看得懂的话，不参与「孩子行不行」的判定。

   支持等级 support：3 独立完成 / 2 提示后完成 / 1 需要较多支持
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

  /* ---------- 单个主题的判定 ---------- */
  function levelOf(topicId, stats) {
    const s = stats[topicId];
    if (!s || !s.n) {
      return { level: 2, band: 'new', why: '第一次接触，先看图卡再进剧本，不急着要求说对。' };
    }
    const avg = s.avgSupport;
    if (avg >= 2.5) {
      return { level: 3, band: 'mastered', why: '最近两次都能独立完成，可以换新主题，两周后再回来复习。' };
    }
    if (avg >= 1.5) {
      return { level: 2, band: 'practice', why: '提示一次就能完成，这次少给一张提示卡，让孩子先自己试。' };
    }
    return { level: 1, band: 'support', why: '最近两次需要较多支持，这次把目标拆成两小步，先给步骤卡再示范。' };
  }

  function hintsFor(level) {
    return level === 3 ? 1 : (level === 2 ? 2 : 3);
  }

  /* ---------- 给老师的支持策略 ---------- */
  function strategies(profile, level, topicId) {
    const out = [];
    const t = topicById(topicId);
    if (profile.comm === 'picture' || profile.comm === 'aac') {
      out.push('先用图卡示范一遍，再请孩子指认或点选，不要求马上开口');
    } else if (profile.comm === 'speak') {
      out.push('先听孩子自己说，说完再补充，不打断');
    } else {
      out.push('口语和图卡一起给，孩子能用哪种就用哪种回应');
    }
    if ((profile.sensitivities || []).indexOf('噪音') >= 0) {
      out.push('选安静角落，提前告知会有什么声音');
    }
    if ((profile.sensitivities || []).indexOf('人多') >= 0) {
      out.push('先一对一练，稳定后再加一到两个同伴');
    }
    if ((profile.sensitivities || []).indexOf('被注视') >= 0) {
      out.push('让孩子背对其他人练习，减少被看着的压力');
    }
    if ((profile.sensitivities || []).indexOf('变化') >= 0) {
      out.push('开始前先说清「今天只做这一个」，结束有固定收尾动作');
    }
    if ((profile.interests || []).length) {
      out.push('用「' + profile.interests.slice(0, 2).join('、') + '」举例，孩子更容易进入');
    }
    if (level === 1) out.push('允许孩子用指、点头代替说话，先说出一半也算完成');
    if (level === 3) out.push('孩子说完后追问一句「还有别的说法吗」，扩展表达');
    if (t) out.push('练完回到图卡「' + t.sentence + '」，让孩子再复述一遍');
    return out.slice(0, 3);
  }

  /* ---------- 生成一周计划 ---------- */
  function build(profile, stats, journal) {
    const validIds = (window.CONTENT.topics || []).map(t => t.id);
    const goals = (profile.goals || []).filter(id => validIds.indexOf(id) >= 0).slice(0, 3);
    let seq = goals.slice();

    // 把已经是 mastered 的目标换掉，避免重复练已经会的
    seq = seq.map(id => {
      const lv = levelOf(id, stats);
      if (lv.band !== 'mastered') return id;
      const next = validIds.filter(x => x !== id && levelOf(x, stats).band !== 'mastered')[0];
      return next || id;
    });

    // 需要较多支持的主题，前面先插一个前置主题
    const expanded = [];
    seq.forEach(id => {
      const lv = levelOf(id, stats);
      if (lv.band === 'support') {
        const pre = (PREREQ[id] || []).filter(p => validIds.indexOf(p) >= 0)[0];
        if (pre && expanded.indexOf(pre) < 0) expanded.push(pre);
      }
      if (expanded.indexOf(id) < 0) expanded.push(id);
    });

    // 补足到 5 天
    const p0 = (window.CONTENT.topics || []).filter(t => t.level === 'P0').map(t => t.id);
    p0.forEach(id => { if (expanded.length < 5) expanded.push(id); });
    validIds.forEach(id => { if (expanded.length < 5) expanded.push(id); });

    // 最近的记录里情绪偏低 → 缩短时长、降低语言负荷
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
          ? (lowMood ? '这周情绪偏紧，最后一天改成绘画 + 复述，不出声也能练。' : '最后一天做复习，把这一周学过的用绘画串起来。')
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

  /* ---------- 周报 ---------- */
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
      advice.push('还没有记录。先陪孩子做一次图卡，再记一条，系统才知道从哪里开始。');
    } else {
      if (dates && Object.keys(dates).length >= 3) {
        advice.push('这周练了 ' + Object.keys(dates).length + ' 天，节奏是稳的，继续保持。');
      } else {
        advice.push('这周记录 ' + Object.keys(dates).length + ' 天，可以固定在同一个时段练，孩子更容易预期。');
      }
      const strong = ranked.filter(r => r.lv.band === 'mastered')[0];
      const weak = ranked.filter(r => r.lv.band === 'support')[0];
      if (strong) advice.push('「' + strong.name + '」已经能独立完成，下周可以换成新主题，两周后再复习。');
      if (weak) advice.push('「' + weak.name + '」还需要较多支持，建议拆成两小步，先让孩子做前半段。');
      if (moods[1] >= 2) advice.push('有 ' + moods[1] + ' 次情绪偏紧，练习前先给固定预告，时长缩短到 5 分钟。');
      if (!strong && !weak && week.length >= 2) advice.push('目前稳定在「提示后完成」，可以适当少给一张提示卡，试试独立完成。');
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

  /* 教师端一行摘要 */
  function summaryLine(profile, stats, journal) {
    const r = report(profile, stats, journal);
    if (!r.entries) return '还没有练习记录';
    return '近 7 天 ' + r.days + ' 天 · 平均支持等级 ' + r.avgSupport.toFixed(1) + '/3 · ' +
      (r.topics[0] ? '最近在练「' + r.topics[0].name + '」' : '');
  }

  return { PREREQ, SCRIPT_BY_TOPIC, levelOf, hintsFor, strategies, build, report, summaryLine, topicName };
})();
