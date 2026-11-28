/* 離線緩存：課堂斷網、平板安裝後照樣能用
   改了前端文件記得把 VERSION 加一，否則瀏覽器還會用舊緩存。 */

const VERSION = 'liyi-v32';
const SHELL = [
  './',
  'index.html',
  'css/app.css',
  'css/skin.css',
  'js/content.js',
  'js/kb-lite.js',
  'js/voice.js',
  'js/anim.js',
  'js/play.js',
  'js/persona.js',
  'js/scene-art.js',
  'js/engine.js',
  'js/speech.js',
  'js/records.js',
  'js/profile.js',
  'js/plan.js',
  'js/joy.js',
  'js/app.js',
  'favicon.svg',
  'manifest.webmanifest',
  'assets/irasutoya/angry.png',
  'assets/irasutoya/ask.png',
  'assets/irasutoya/bus.png',
  'assets/irasutoya/bye.png',
  'assets/irasutoya/comfort.png',
  'assets/irasutoya/cough.jpg',
  'assets/irasutoya/crosswalk.jpg',
  'assets/irasutoya/draw.png',
  'assets/irasutoya/greet.png',
  'assets/irasutoya/happy.png',
  'assets/irasutoya/hello.png',
  'assets/irasutoya/help.png',
  'assets/irasutoya/hero.png',
  'assets/irasutoya/join.png',
  'assets/irasutoya/makeup.png',
  'assets/irasutoya/play.png',
  'assets/irasutoya/queue.png',
  'assets/irasutoya/quiet.png',
  'assets/irasutoya/refuse.png',
  'assets/irasutoya/sad.png',
  'assets/irasutoya/scared.png',
  'assets/irasutoya/school.png',
  'assets/irasutoya/share.png',
  'assets/irasutoya/sorry.png',
  'assets/irasutoya/table.png',
  'assets/irasutoya/thanks.png',
  'assets/irasutoya/wait.png',
  'assets/irasutoya/wash.jpg',
  'assets/icons/turn.svg',
  'assets/icons/wait.svg',
  'assets/icons/join.svg',
  'assets/icons/sorry.svg',
  'assets/icons/thanks.svg',
  'assets/icons/interrupt.svg',
  'assets/icons/share.svg',
  'assets/icons/quiet.svg',
  'assets/icons/listen.svg',
  'assets/icons/need.svg',
  'assets/icons/refuse.svg',
  'assets/icons/comfort.svg',
  'assets/icons/queue.svg',
  'assets/icons/greet.svg',
  'assets/icons/help.svg',
  'assets/icons/borrow.svg',
  'assets/icons/visit.svg',
  'assets/icons/table.svg',
  'assets/icons/cough.svg',
  'assets/icons/hygiene.svg',
  'assets/icons/safety.svg',
  'assets/icons/intro.svg',
  'assets/icons/bye.svg',
  'assets/icons/feel.svg'
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(VERSION)
      .then((c) => c.addAll(SHELL).catch(() => null))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.indexOf('/api/') === 0) return;   // 接口永遠走網絡

  // 頁面導航：先網絡，斷了就用緩存的首屏
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).catch(() => caches.match('index.html')));
    return;
  }

  const isCode = /\.(?:js|css|webmanifest)$/.test(url.pathname);

  // 程式碼類（js/css）：先網絡。這樣修好的新版立刻生效，不會被舊緩存卡住
  if (isCode) {
    e.respondWith(
      fetch(req).then((res) => {
        if (res && res.ok) caches.open(VERSION).then((c) => c.put(req, res.clone()));
        return res;
      }).catch(() => caches.match(req))
    );
    return;
  }

  // 圖片等資源：先用緩存，同時後臺更新
  e.respondWith(
    caches.match(req).then((hit) => {
      const net = fetch(req).then((res) => {
        if (res && res.ok) caches.open(VERSION).then((c) => c.put(req, res.clone()));
        return res;
      }).catch(() => hit);
      return hit || net;
    })
  );
});









