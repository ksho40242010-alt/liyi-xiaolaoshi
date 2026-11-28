'use strict';
/* 本地服務器：靜態託管 + /api/chat 代理
   運行：node server.js   （默認 http://127.0.0.1:7860） */

const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { handleChat, cfg } = require('./lib/chat-core');
const kb = require('./lib/kb');

const ROOT = path.join(__dirname, 'public');
const PORT = Number(process.env.PORT || 7860);
const HOST = process.env.HOST || '127.0.0.1';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg'
};

function loadEnv() {
  const p = path.join(__dirname, '.env');
  if (!fs.existsSync(p)) return;
  fs.readFileSync(p, 'utf8').split(/\r?\n/).forEach(line => {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (!m) return;
    if (!process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  });
}
loadEnv();

/* 離線知識庫（SQLite）首次啓動自動建表並導入 data/kb.json */
let kbEntries = 0;
try {
  kbEntries = kb.init();
  console.log('  KB      ' + kbEntries + ' 條（data/kb.db）');
} catch (e) {
  console.warn('  KB      初始化失敗：' + e.message);
}

/* 簡易限流：每 IP 每分鐘 40 次 */
const hits = new Map();
function rateOk(ip) {
  const now = Date.now();
  const rec = hits.get(ip) || { at: now, n: 0 };
  if (now - rec.at > 60000) { rec.at = now; rec.n = 0; }
  rec.n += 1;
  hits.set(ip, rec);
  return rec.n <= 40;
}

/* 每日模型調用上限：公開頁面用同一個 Key 時，防止額度被跑光 */
const daily = new Map();
function dayKey() { return new Date().toISOString().slice(0, 10); }
function dailyLimit() {
  const n = Number(process.env.DAILY_MODEL_LIMIT || 1000);
  return Number.isFinite(n) && n >= 0 ? n : 1000;
}
function dailyUsed() { return daily.get(dayKey()) || 0; }
function dailyOk() {
  const k = dayKey();
  const cur = daily.get(k) || 0;
  const limit = dailyLimit();
  if (limit > 0 && cur >= limit) return false;
  daily.set(k, cur + 1);
  return true;
}

function sendJson(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function serveStatic(req, res, urlPath) {
  let rel = decodeURIComponent(urlPath.split('?')[0]);
  if (rel === '/' || rel === '') rel = '/index.html';
  const file = path.normalize(path.join(ROOT, rel));
  if (!file.startsWith(ROOT)) { res.writeHead(403); res.end('forbidden'); return; }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('404');
      return;
    }
    const ext = path.extname(file).toLowerCase();
    const type = MIME[ext] || 'application/octet-stream';
    const isText = /^(text\/|application\/(javascript|json|manifest))/.test(type);
    const accepts = String(req.headers['accept-encoding'] || '').indexOf('gzip') >= 0;
    /* sw.js 必須每次覈對，否則更新了前端卻還跑舊緩存 */
    const cache = ext === '.html' || rel === '/sw.js' ? 'no-store' : 'public, max-age=300';

    if (isText && accepts && st.size > 1024) {
      fs.readFile(file, (e2, buf) => {
        if (e2) { res.writeHead(500); res.end(); return; }
        const gz = zlib.gzipSync(buf);
        res.writeHead(200, {
          'Content-Type': type,
          'Content-Encoding': 'gzip',
          'Content-Length': gz.length,
          'Vary': 'Accept-Encoding',
          'Cache-Control': cache
        });
        if (req.method === 'HEAD') { res.end(); return; }
        res.end(gz);
      });
      return;
    }

    res.writeHead(200, {
      'Content-Type': type,
      'Content-Length': st.size,
      'Cache-Control': cache
    });
    if (req.method === 'HEAD') { res.end(); return; }
    fs.createReadStream(file).pipe(res);
  });
}

const server = http.createServer((req, res) => {
  const url = req.url || '/';

  if (req.method === 'GET' && url.startsWith('/api/health')) {
    const c = cfg();
    return sendJson(res, 200, {
      ok: true,
      modelConfigured: !!(c.base && c.key),
      model: c.model,
      provider: /modelarts-maas/.test(c.base) ? 'huawei-maas' : (/deepseek/.test(c.base) ? 'deepseek' : 'openai-compatible'),
      dailyLimit: dailyLimit(),
      dailyUsed: dailyUsed(),
      kbEntries,
      note: c.base && c.key ? '已配置模型，前端可聯網' : '未配置模型，前端自動走規則庫'
    });
  }

  if (req.method === 'GET' && url.startsWith('/api/kb/')) {
    const ip = (req.socket.remoteAddress || 'local');
    if (!rateOk(ip)) return sendJson(res, 429, { error: 'rate-limited' });
    const u = new URL(url, 'http://local');
    try {
      if (u.pathname === '/api/kb/stats') return sendJson(res, 200, kb.stats());
      const q = (u.searchParams.get('q') || '').trim().slice(0, 100);
      if (!q) return sendJson(res, 400, { error: 'empty-query' });
      const limit = Math.min(5, Math.max(1, Number(u.searchParams.get('limit') || 3) || 3));
      return sendJson(res, 200, kb.search(q, limit));
    } catch (e) {
      return sendJson(res, 500, { error: 'kb-failed', detail: String(e.message || e) });
    }
  }

  if (req.method === 'POST' && url.startsWith('/api/chat')) {
    const ip = (req.socket.remoteAddress || 'local');
    if (!rateOk(ip)) return sendJson(res, 429, { reply: '', fallback: true, reason: 'rate-limited' });
    if (!dailyOk()) return sendJson(res, 429, { reply: '', fallback: true, reason: 'daily-limit' });

    let body = '';
    req.on('data', chunk => {
      body += chunk;
      if (body.length > 20000) { req.destroy(); }
    });
    req.on('end', async () => {
      let parsed = {};
      try { parsed = JSON.parse(body || '{}'); } catch (e) { return sendJson(res, 400, { error: 'bad-json' }); }
      const out = await handleChat(parsed);
      sendJson(res, 200, out);
    });
    return;
  }

  if (req.method === 'GET' || req.method === 'HEAD') return serveStatic(req, res, url);
  res.writeHead(405); res.end('method not allowed');
});

server.listen(PORT, HOST, () => {
  const c = cfg();
  console.log('');
  console.log('  齊做禮儀小老師 · 本地預覽');
  console.log('  兒童端  http://' + HOST + ':' + PORT + '/');
  console.log('  教師端  http://' + HOST + ':' + PORT + '/?role=teacher');
  console.log('  模型    ' + (c.base && c.key ? c.model + ' (已配置)' : '未配置 → 自動使用規則庫'));
  console.log('');
});
