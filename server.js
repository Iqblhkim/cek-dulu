'use strict';
/**
 * Server Cek Dulu — tanpa dependency (Node >= 18).
 * Menyajikan UI statis dari public/ dan API proxy /api/check.
 * API key CoinGecko hanya ada di .env server ini, tidak pernah ke browser.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');

// Muat .env sederhana (KEY=value per baris) tanpa dependency.
try {
  for (const line of fs.readFileSync(path.join(__dirname, '.env'), 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
} catch { /* .env tidak wajib: tanpa key aplikasi jalan mode demo */ }

const { checkInput, examples, mode } = require('./lib/handler');
const brandAssets = require('./lib/brand-assets');
const telegramWebhook = require('./api/telegram');
const BRAND_ROUTES = { '/logo.png': 'logo', '/apple-touch-icon.png': 'apple-touch-icon', '/favicon-32.png': 'favicon-32' };

const PORT = process.env.PORT || 3000;
const PUBLIC = path.join(__dirname, 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };

// Rate limit sederhana per IP: 30 cek / menit.
const hits = new Map();
function rateLimited(ip) {
  const now = Date.now();
  const arr = (hits.get(ip) || []).filter((t) => now - t < 60000);
  arr.push(now);
  hits.set(ip, arr);
  return arr.length > 30;
}

const json = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');

  const brand = BRAND_ROUTES[url.pathname] || (url.pathname === '/api/asset' ? url.searchParams.get('name') : null);
  if (brand && brandAssets[brand]) {
    const buf = Buffer.from(brandAssets[brand], 'base64');
    res.writeHead(200, { 'content-type': 'image/png', 'content-length': buf.length, 'cache-control': 'public, max-age=86400, immutable' });
    return res.end(buf);
  }
  if (url.pathname === '/api/telegram') {
    // Adaptor Node http -> handler gaya Vercel (res.status().json(), req.body).
    let raw = '';
    req.on('data', (c) => { raw += c; if (raw.length > 100000) req.destroy(); });
    req.on('end', async () => {
      try { req.body = raw ? JSON.parse(raw) : {}; } catch { req.body = null; }
      res.status = (code) => { res.statusCode = code; return res; };
      res.json = (body) => json(res, res.statusCode || 200, body);
      await telegramWebhook(req, res);
    });
    return;
  }
  if (url.pathname === '/api/health') return json(res, 200, { ok: true, mode: mode() });
  if (url.pathname === '/api/examples') return json(res, 200, examples());
  if (url.pathname === '/api/check') {
    if (rateLimited(req.socket.remoteAddress || '?')) {
      return json(res, 429, { error: 'Terlalu banyak permintaan. Tunggu sebentar lalu coba lagi.' });
    }
    const { status, body } = await checkInput(url.searchParams.get('input') || url.searchParams.get('address'));
    return json(res, status, body);
  }

  // File statis (dengan perlindungan path traversal).
  const rel = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
  const file = path.normalize(path.join(PUBLIC, rel));
  if (file !== PUBLIC && !file.startsWith(PUBLIC + path.sep)) { res.writeHead(403); return res.end('Forbidden'); }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }); return res.end('Tidak ditemukan'); }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(buf);
  });
});

server.listen(PORT, () => {
  console.log(`Cek Dulu jalan di http://localhost:${PORT} (mode: ${mode()})`);
});
