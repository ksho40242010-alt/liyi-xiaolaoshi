/* 場景插圖：把對話內容對應到本地圖片
   圖片來源：いらすとや（https://www.irasutoya.com/），已下載到 assets/irasutoya/
   使用範圍見 assets/irasutoya/README.md */
window.SceneArt = (function () {
  const BASE = 'assets/irasutoya/';
  const FILES = {
    angry: 'angry.png', ask: 'ask.png', bus: 'bus.png', bye: 'bye.png',
    comfort: 'comfort.png', cough: 'cough.jpg', crosswalk: 'crosswalk.jpg',
    draw: 'draw.png', greet: 'greet.png', happy: 'happy.png', hello: 'hello.png',
    help: 'help.png', hero: 'hero.png', join: 'join.png', makeup: 'makeup.png',
    play: 'play.png', queue: 'queue.png', quiet: 'quiet.png', refuse: 'refuse.png',
    sad: 'sad.png', scared: 'scared.png', school: 'school.png', share: 'share.png',
    sorry: 'sorry.png', table: 'table.png', thanks: 'thanks.png', wait: 'wait.png',
    wash: 'wash.jpg'
  };

  const ALT = {
    greet: '小禮在打招呼', hello: '小禮在說你好', bye: '小禮在說再見',
    thanks: '小禮在說謝謝', sorry: '小禮在說對不起', makeup: '兩個小朋友和好了',
    help: '小朋友在幫忙做家事', share: '一家人一起分飲料',
    wait: '在路口等綠燈', play: '小朋友在玩捉迷藏', join: '兩個好朋友搭着肩',
    refuse: '小朋友不想上學', comfort: '朋友在安慰難過的人',
    quiet: '圖書館裡安靜看書', ask: '小朋友舉手發問',
    table: '小朋友在吃午餐', bus: '一輛校車', queue: '排隊結帳',
    cough: '打噴嚏時用手肘擋住', wash: '用肥皂洗手',
    crosswalk: '小朋友在過馬路', school: '教室裡的小朋友',
    draw: '小禮在畫畫', happy: '開心地擊掌', sad: '忍住眼淚的人',
    angry: '生氣的小倉鼠', scared: '被雷聲嚇到的小女孩',
    hero: '小朋友一起看書'
  };

  const TOPIC_TAG = {
    '打招呼': 'greet', '禮貌用語': 'thanks', '交流': 'hello', '一起玩': 'play',
    '情緒': 'comfort', '吃飯': 'table', '公共場所': 'queue', '做客': 'join',
    '學校': 'school', '互相幫助': 'help', '衛生': 'wash', '安全': 'crosswalk',
    '日常': 'hero'
  };

  const SCRIPT_TAG = {
    s1: 'play', s2: 'share', s3: 'sorry', s4: 'comfort', s5: 'quiet',
    s6: 'thanks', s7: 'table', s8: 'bus', s9: 'cough', s10: 'greet'
  };

  const INTENT_TAG = {
    greet: 'greet', request: 'ask', ask_what: 'ask', turn: 'wait', wait: 'wait',
    sorry: 'sorry', thanks: 'thanks', comfort: 'comfort', quiet: 'quiet',
    share: 'share', help: 'help', need: 'ask', listen: 'quiet', yes: 'happy',
    borrow: 'ask', visit: 'join', listen_more: 'quiet', refuse: 'refuse'
  };

  /* 先具體、後抽象，避免「圖書館」被「安靜」搶走 */
  const KEYWORDS = [
    ['sorry', ['對不起', '抱歉', '不好意思', '拍謝']],
    ['makeup', ['和好', '仲好', '原諒', '沒事了']],
    ['thanks', ['謝謝', '感謝', '多謝']],
    ['bye', ['再見', '拜拜', '慢走', '下次見']],
    ['greet', ['你好', '您好', '早安', '打招呼', '見到你']],
    ['hello', ['嗨', '哈囉', '想問', '聊聊']],
    ['quiet', ['圖書館', '安靜', '小聲', '靜靜']],
    ['crosswalk', ['過馬路', '紅綠燈', '斑馬線']],
    ['wash', ['洗手', '肥皂', '搓手']],
    ['cough', ['咳嗽', '打噴嚏', '紙巾', '感冒']],
    ['table', ['吃飯', '餐桌', '筷子', '慢用', '吃飽', '午餐']],
    ['bus', ['巴士', '公交', '公車', '讓座']],
    ['queue', ['排隊', '順序', '插隊']],
    ['wait', ['等一下', '等一會', '再等']],
    ['ask', ['舉手', '舉起手', '發問', '問老師']],
    ['school', ['上課', '教室', '老師', '作業']],
    ['draw', ['畫畫', '畫圖', '顏色']],
    ['share', ['分享', '分給', '一起用']],
    ['help', ['幫忙', '幫助', '我幫你', '需要我']],
    ['comfort', ['安慰', '陪著', '陪你', '別哭']],
    ['sad', ['難過', '傷心', '想哭', '眼淚']],
    ['angry', ['生氣', '發脾氣', '不高興']],
    ['scared', ['害怕', '緊張', '擔心', '怕']],
    ['refuse', ['不想', '不要', '拒絕', '不用了']],
    ['happy', ['開心', '太棒', '做得好', '成功', '好耶']],
    ['play', ['一起玩', '玩遊戲', '加入', '輪流']],
    ['join', ['朋友', '同學', '一起']]
  ];

  const NEIGHBORS = {
    greet: ['hello', 'bye', 'happy'], hello: ['greet', 'join', 'happy'],
    bye: ['greet', 'happy'], thanks: ['happy', 'sorry', 'makeup'],
    sorry: ['makeup', 'sad', 'comfort'], makeup: ['happy', 'comfort', 'thanks'],
    help: ['ask', 'comfort', 'happy'], share: ['play', 'happy', 'join'],
    wait: ['queue', 'quiet', 'ask'], play: ['join', 'happy', 'share'],
    join: ['play', 'happy', 'greet'], refuse: ['angry', 'sad', 'quiet'],
    comfort: ['sad', 'makeup', 'help'], quiet: ['school', 'wait', 'ask'],
    ask: ['school', 'help', 'happy'], table: ['share', 'thanks', 'happy'],
    bus: ['queue', 'crosswalk', 'quiet'], queue: ['wait', 'bus', 'quiet'],
    cough: ['wash', 'quiet', 'scared'], wash: ['cough', 'table', 'happy'],
    crosswalk: ['bus', 'scared', 'help'], school: ['ask', 'quiet', 'draw'],
    draw: ['happy', 'school', 'play'], happy: ['play', 'thanks', 'join'],
    sad: ['comfort', 'sorry', 'refuse'], angry: ['refuse', 'scared', 'comfort'],
    scared: ['comfort', 'crosswalk', 'help'], hero: ['school', 'play', 'greet']
  };

  let rotation = 0;

  function normalize(text) {
    return String(text || '').toLowerCase();
  }

  function src(tag) { return BASE + (FILES[tag] || FILES.hero); }
  function alt(tag) { return ALT[tag] || '小禮的插圖'; }
  function tagOf(text, fallback) {
    const t = normalize(text);
    for (let i = 0; i < KEYWORDS.length; i++) {
      const tag = KEYWORDS[i][0];
      const words = KEYWORDS[i][1];
      for (let j = 0; j < words.length; j++) {
        if (t.indexOf(words[j]) >= 0) return tag;
      }
    }
    return fallback || 'hello';
  }

  function art(tag) {
    tag = FILES[tag] ? tag : 'hero';
    return { tag: tag, src: src(tag), alt: alt(tag) };
  }

  function forReply(text, baseTag, lastTag) {
    let tag = tagOf(text, baseTag || 'hello');
    if (lastTag && tag === lastTag) {
      const list = NEIGHBORS[tag] || [];
      tag = list.find(function (x) { return x !== lastTag; }) || tag;
    }
    /* 仍然重複時，往後輪一張，保證每句都有變化 */
    if (lastTag && tag === lastTag) {
      const all = Object.keys(FILES);
      rotation = (rotation + 1) % all.length;
      tag = all[rotation];
    }
    return art(tag);
  }

  function forTopic(topic) {
    return art(TOPIC_TAG[topic] || tagOf(topic, 'school'));
  }

  function forScript(scriptId) {
    return art(SCRIPT_TAG[scriptId] || 'hero');
  }

  function forIntent(intent) {
    return INTENT_TAG[intent] || null;
  }

  return {
    files: FILES,
    tagOf: tagOf,
    art: art,
    forReply: forReply,
    forTopic: forTopic,
    forScript: forScript,
    forIntent: forIntent
  };
})();
