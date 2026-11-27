/* 聲音層：朗讀（系統 TTS，離線可用）+ 自動朗讀開關
   不加載任何音頻文件；用系統自帶的中文語音，沒網也能讀。
   與 Joy 的音效開關聯動：關掉聲音就一起安靜。 */

window.Voice = (function () {
  const KEY = 'liyi.voice.v1';
  const supported = typeof window !== 'undefined' && 'speechSynthesis' in window;

  let enabled = true;
  try {
    const raw = localStorage.getItem(KEY);
    if (raw !== null) enabled = raw === '1';
  } catch (e) { /* 隱私模式忽略 */ }

  let voice = null;
  let unlocked = false;

  function pickVoice() {
    if (!supported) return;
    const list = speechSynthesis.getVoices() || [];
    if (!list.length) return;
    const score = (v) => {
      const lang = String(v.lang || '').toLowerCase().replace('_', '-');
      let s = 0;
      if (lang.indexOf('zh') === 0) s += 10;
      if (/cn|hans/.test(lang)) s += 4;
      if (/tw|hk|hant/.test(lang)) s += 2;
      if (/xiaoxiao|huihui|yaoyao|tingting|mei|female/i.test(v.name)) s += 3;
      if (v.localService) s += 1;
      return s;
    };
    voice = list.slice().sort((a, b) => score(b) - score(a))[0] || null;
  }

  if (supported) {
    pickVoice();
    speechSynthesis.onvoiceschanged = pickVoice;
    /* iOS/Chrome 需要一次用戶手勢後才能出聲：第一次點屏幕時預熱 */
    const unlock = () => {
      if (unlocked) return;
      unlocked = true;
      try {
        const u = new SpeechSynthesisUtterance(' ');
        u.volume = 0;
        speechSynthesis.speak(u);
        speechSynthesis.cancel();
      } catch (e) { /* ignore */ }
      document.removeEventListener('pointerdown', unlock);
      document.removeEventListener('keydown', unlock);
    };
    document.addEventListener('pointerdown', unlock, { once: true });
    document.addEventListener('keydown', unlock, { once: true });
  }

  function clean(text) {
    return String(text || '')
      .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, '')
      .replace(/[「」『』（）()\[\]【】]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function speak(text, opts) {
    if (!supported || !enabled) return false;
    const t = clean(text);
    if (!t) return false;
    const o = opts || {};
    try {
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(t);
      u.lang = 'zh-CN';
      u.rate = o.rate || 0.92;
      u.pitch = o.pitch || 1.05;
      u.volume = o.volume == null ? 1 : o.volume;
      if (voice) u.voice = voice;
      speechSynthesis.speak(u);
      return true;
    } catch (e) {
      return false;
    }
  }

  function stop() {
    if (!supported) return;
    try { speechSynthesis.cancel(); } catch (e) { /* ignore */ }
  }

  /* 連續朗讀：先說話，再讀場景，再接一句提問。
     小朋友不識字時，主要靠這一串語音跟上。 */
  function speakList(items, opts) {
    if (!supported || !enabled) return false;
    const list = (Array.isArray(items) ? items : [items]).map(clean).filter(Boolean);
    if (!list.length) return false;
    const o = opts || {};
    try { speechSynthesis.cancel(); } catch (e) { /* ignore */ }
    let i = 0;
    const next = () => {
      if (i >= list.length) return;
      const t = list[i++];
      try {
        const u = new SpeechSynthesisUtterance(t);
        u.lang = 'zh-CN';
        u.rate = o.rate || 0.92;
        u.pitch = o.pitch || 1.05;
        u.volume = o.volume == null ? 1 : o.volume;
        if (voice) u.voice = voice;
        u.onend = next;
        u.onerror = next;
        speechSynthesis.speak(u);
      } catch (e) { /* ignore */ }
    };
    next();
    return true;
  }

  function setEnabled(on) {
    enabled = !!on;
    try { localStorage.setItem(KEY, enabled ? '1' : '0'); } catch (e) { /* ignore */ }
    if (!enabled) stop();
  }

  function isEnabled() { return enabled; }

  return {
    speak: speak, speakList: speakList, stop: stop, setEnabled: setEnabled, isEnabled: isEnabled,
    supported: supported, get voiceName() { return voice ? voice.name : ''; }
  };
})();
