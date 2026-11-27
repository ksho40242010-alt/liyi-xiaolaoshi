/* 趣味層：音效 / 動效 / 打字機 / 撒花
   兩個開關，默認都開；對聲光敏感的孩子可以一鍵關掉（本地記住）。
   所有音效用 WebAudio 合成，不加載任何音頻文件，離線也能響。 */

window.Joy = (function () {
  const KEY = 'liyi.joy.v1';
  const sysReduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let cfg = { sound: true, motion: !sysReduce };
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) cfg = Object.assign(cfg, JSON.parse(raw) || {});
  } catch (e) {}

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch (e) {}
  }

  let ac = null;
  function audio() {
    if (!cfg.sound) return null;
    if (!ac) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return null;
      try { ac = new Ctx(); } catch (e) { return null; }
    }
    if (ac.state === 'suspended') { try { ac.resume(); } catch (e) {} }
    return ac;
  }

  function tone(freq, dur, type, gain, delay) {
    const a = audio();
    if (!a) return;
    const t0 = a.currentTime + (delay || 0);
    const osc = a.createOscillator();
    const g = a.createGain();
    osc.type = type || 'sine';
    osc.frequency.setValueAtTime(freq, t0);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain == null ? 0.12 : gain, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g);
    g.connect(a.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  const sfx = {
    tap() { tone(700, 0.07, 'sine', 0.08); },
    open() { tone(520, 0.09, 'sine', 0.1); tone(780, 0.11, 'sine', 0.08, 0.07); },
    send() { tone(480, 0.06, 'triangle', 0.08); },
    good() { tone(523, 0.1, 'sine', 0.1); tone(659, 0.1, 'sine', 0.09, 0.09); tone(784, 0.14, 'sine', 0.09, 0.18); },
    star() { [784, 988, 1175, 1568].forEach((f, i) => tone(f, 0.16, 'sine', 0.09, i * 0.09)); },
    oops() { tone(320, 0.12, 'sine', 0.07); tone(250, 0.14, 'sine', 0.06, 0.1); },
    pop() { tone(880, 0.06, 'square', 0.05); }
  };

  /* ---------- 打字機：一個字一個字出現，抓住視線 ---------- */
  function typewriter(el, text, done) {
    if (!el) { if (done) done(); return; }
    if (!cfg.motion) {
      el.textContent = text;
      if (done) done();
      return;
    }
    el.textContent = '';
    const chars = Array.from(text);
    let i = 0;
    const speed = Math.max(16, Math.min(40, 900 / Math.max(chars.length, 1)));
    (function step() {
      if (i >= chars.length) { if (done) done(); return; }
      el.textContent += chars[i++];
      setTimeout(step, speed);
    })();
  }

  /* ---------- 呼吸提示：指出「現在該點哪裡」 ---------- */
  function pulse(el, cls) {
    if (!el || !cfg.motion) return;
    const c = cls || 'is-hint';
    el.classList.add(c);
    setTimeout(() => el.classList.remove(c), 2400);
  }

  /* ---------- 撒花：完成一輪時的即時獎勵 ---------- */
  function confetti(n) {
    if (!cfg.motion) return;
    const count = n || 26;
    const emojis = ['⭐', '✨', '🎉', '🌟', '🎈'];
    const layer = document.createElement('div');
    layer.className = 'joy-layer';
    for (let i = 0; i < count; i++) {
      const s = document.createElement('span');
      s.textContent = emojis[i % emojis.length];
      s.style.left = (Math.random() * 100) + '%';
      s.style.fontSize = (14 + Math.random() * 18) + 'px';
      s.style.animationDelay = (Math.random() * 0.5) + 's';
      s.style.animationDuration = (1.4 + Math.random() * 0.9) + 's';
      layer.appendChild(s);
    }
    document.body.appendChild(layer);
    setTimeout(() => layer.remove(), 2800);
  }

  /* ---------- 開關 ---------- */
  function setSound(on) { cfg.sound = !!on; save(); if (on) sfx.tap(); }
  function setMotion(on) { cfg.motion = !!on; save(); }
  function get() { return { sound: cfg.sound, motion: cfg.motion }; }

  return { sfx, typewriter, pulse, confetti, setSound, setMotion, get };
})();
