/* 语音：朗读示范 / 语音输入 / 跟读对比 / 离线音量检测
   原则：不做评分、不贴标签，只给「哪几个字再清楚一点」和「再来一次」。 */

window.Speech = (function () {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition || null;
  const supported = !!SR;
  const MRec = !!(window.MediaRecorder && navigator.mediaDevices);
  let rec = null;
  let busy = false;

  function normalize(s) {
    return String(s || '')
      .replace(/[\s\u3000]+/g, '')
      .replace(/[，。！？、,.!?~～…"'“”‘’()（）]/g, '');
  }

  /* ---------- 逐字对齐：哪些字读到了，哪些漏了 ---------- */
  function lcsMarks(target, heard) {
    const a = normalize(target);
    const b = normalize(heard);
    const m = a.length, n = b.length;
    const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
    for (let i = 1; i <= m; i += 1) {
      for (let j = 1; j <= n; j += 1) {
        dp[i][j] = a[i - 1] === b[j - 1] ? dp[i - 1][j - 1] + 1 : Math.max(dp[i - 1][j], dp[i][j - 1]);
      }
    }
    const ok = new Array(m).fill(false);
    let i = m, j = n;
    while (i > 0 && j > 0) {
      if (a[i - 1] === b[j - 1]) { ok[i - 1] = true; i -= 1; j -= 1; }
      else if (dp[i - 1][j] >= dp[i][j - 1]) i -= 1;
      else j -= 1;
    }
    const chars = Array.from(a);
    const marks = chars.map((ch, idx) => ({ ch: ch, ok: ok[idx] }));
    const missing = marks.filter((x) => !x.ok).map((x) => x.ch);
    const ratio = (dp[m][n] || 0) / Math.max(m, 1);
    return { ratio: ratio, marks: marks, missing: missing };
  }

  function similarity(a, b) {
    const x = normalize(a), y = normalize(b);
    if (!x || !y) return 0;
    return lcsMarks(x, y).ratio;
  }

  function compare(target, heard) {
    const r = lcsMarks(target, heard);
    return {
      ratio: Math.round(r.ratio * 100) / 100,
      marks: r.marks,
      missing: r.missing,
      matched: r.ratio >= 0.6,
      text: String(heard || '')
    };
  }

  /* ---------- 识别（跟读 or 自由说） ---------- */
  function run(target, opts) {
    const o = opts || {};
    return new Promise((resolve) => {
      if (!supported) { resolve({ ok: false, reason: 'unsupported' }); return; }
      if (busy) { resolve({ ok: false, reason: 'busy' }); return; }
      busy = true;

      rec = new SR();
      rec.lang = 'zh-CN';
      rec.interimResults = !!o.onPartial;
      rec.maxAlternatives = 3;
      rec.continuous = false;

      let settled = false;
      const finish = (r) => {
        if (settled) return;
        settled = true;
        busy = false;
        try { rec.stop(); } catch (e) { /* ignore */ }
        resolve(r);
      };

      rec.onresult = (ev) => {
        const res = ev.results[ev.results.length - 1];
        const text = res[0] ? res[0].transcript : '';
        if (o.onPartial) {
          try { o.onPartial(text, res.isFinal); } catch (e) { /* ignore */ }
          if (!res.isFinal) return;
        }
        const alts = [];
        for (let i = 0; i < res.length; i += 1) alts.push(res[i].transcript);
        const confidence = res[0] && typeof res[0].confidence === 'number' ? res[0].confidence : 1;
        let best = compare(target, alts[0] || text);
        alts.forEach((t) => {
          const c = compare(target, t);
          if (c.ratio > best.ratio) best = c;
        });
        best.ok = true;
        best.confidence = confidence;
        best.target = target || '';
        finish(best);
      };
      rec.onerror = (ev) => finish({ ok: false, reason: ev.error || 'error' });
      rec.onend = () => { if (!settled) finish({ ok: false, reason: 'no-speech' }); };

      try { rec.start(); } catch (e) { finish({ ok: false, reason: 'start-failed' }); }
      setTimeout(() => { if (!settled) { try { rec.stop(); } catch (e) { /* ignore */ } } }, o.timeoutMs || 8000);
    });
  }

  function listen(target, opts) { return run(target, opts); }
  function listenFree(opts) { return run('', opts); }
  function stop() { try { if (rec) rec.stop(); } catch (e) { /* ignore */ } busy = false; }

  /* ---------- 离线兜底：只测音量与时长，判断「太小声 / 太短」 ---------- */
  function recordCheck(opts) {
    const o = opts || {};
    return new Promise((resolve) => {
      if (!MRec) { resolve({ ok: false, reason: 'unsupported' }); return; }
      navigator.mediaDevices.getUserMedia({ audio: true }).then((stream) => {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        const ctx = new Ctx();
        const src = ctx.createMediaStreamSource(stream);
        const an = ctx.createAnalyser();
        an.fftSize = 1024;
        src.connect(an);
        const buf = new Float32Array(an.fftSize);
        const t0 = performance.now();
        const maxMs = o.maxMs || 4000;
        let peak = 0;
        let voicedMs = 0;
        let raf = 0;

        const tick = () => {
          an.getFloatTimeDomainData(buf);
          let sum = 0;
          for (let i = 0; i < buf.length; i += 1) sum += buf[i] * buf[i];
          const rms = Math.sqrt(sum / buf.length);
          if (rms > peak) peak = rms;
          if (rms > 0.012) voicedMs += 16;
          if (performance.now() - t0 < maxMs) raf = requestAnimationFrame(tick);
          else finish();
        };

        const finish = () => {
          cancelAnimationFrame(raf);
          stream.getTracks().forEach((t) => t.stop());
          try { ctx.close(); } catch (e) { /* ignore */ }
          resolve({
            ok: true,
            peakDb: Math.round(20 * Math.log10(Math.max(peak, 0.00001))),
            voicedMs: Math.min(voicedMs, maxMs),
            reason: 'ok'
          });
        };

        raf = requestAnimationFrame(tick);
      }).catch(() => resolve({ ok: false, reason: 'denied' }));
    });
  }

  /* 慢速示范（用系统 TTS，离线可用） */
  function demo(text, rate) {
    if (window.Voice) return Voice.speak(text, { rate: rate || 0.68 });
    return false;
  }

  return {
    supported: supported, recordSupported: MRec,
    listen: listen, listenFree: listenFree, stop: stop,
    compare: compare, similarity: similarity, recordCheck: recordCheck, demo: demo
  };
})();
