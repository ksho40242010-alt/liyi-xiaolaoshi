/* 声音层：朗读（系统 TTS，离线可用）+ 自动朗读开关
   不加载任何音频文件；用系统自带的中文语音，没网也能读。
   与 Joy 的音效开关联动：关掉声音就一起安静。 */

window.Voice = (function () {
  const KEY = 'liyi.voice.v1';
  const supported = typeof window !== 'undefined' && 'speechSynthesis' in window;

  let enabled = true;
  try {
    const raw = localStorage.getItem(KEY);
    if (raw !== null) enabled = raw === '1';
  } catch (e) { /* 隐私模式忽略 */ }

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
    /* iOS/Chrome 需要一次用户手势后才能出声：第一次点屏幕时预热 */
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

  function setEnabled(on) {
    enabled = !!on;
    try { localStorage.setItem(KEY, enabled ? '1' : '0'); } catch (e) { /* ignore */ }
    if (!enabled) stop();
  }

  function isEnabled() { return enabled; }

  return {
    speak: speak, stop: stop, setEnabled: setEnabled, isEnabled: isEnabled,
    supported: supported, get voiceName() { return voice ? voice.name : ''; }
  };
})();
