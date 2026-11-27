/* 動畫層：讓台上兩個小人有動作
   不加載任何圖片/視頻，用 CSS 關鍵幀做「揮手、點頭、鞠躬、思考、歡呼」等。 */

window.Anim = (function () {
  const CLS = ['wave', 'bow', 'nod', 'shake', 'think', 'cheer', 'walkin', 'offer', 'point', 'comfort', 'talk', 'cry'];

  function avatars(who) {
    const wrap = document.querySelector('.stage-who');
    if (!wrap) return [];
    const list = Array.prototype.slice.call(wrap.querySelectorAll('.avatar'));
    if (who === 'ai') return list.slice(1, 2);
    if (who === 'both') return list;
    return list.slice(0, 1);
  }

  function reset(el) {
    CLS.forEach((c) => el.classList.remove('av-' + c));
    void el.offsetWidth;
  }

  function act(name, who) {
    if (!name || CLS.indexOf(name) < 0) return false;
    const els = avatars(who);
    if (!els.length) return false;
    els.forEach((el) => {
      reset(el);
      el.classList.add('av-' + name);
      const done = () => el.classList.remove('av-' + name);
      el.addEventListener('animationend', done, { once: true });
      setTimeout(done, 2000);
    });
    return true;
  }

  /* 換場景時整塊淡入，給孩子一個「換地方了」的提示 */
  function enter() {
    const stage = document.querySelector('.stage');
    if (!stage) return;
    stage.classList.remove('stage-in');
    void stage.offsetWidth;
    stage.classList.add('stage-in');
  }

  /* 氣泡：小人說話時輕輕跳一下 */
  function talk(who) {
    act('talk', who || 'ai');
  }

  return { act: act, enter: enter, talk: talk, list: CLS };
})();
