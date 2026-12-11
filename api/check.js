'use strict';
// Adapter serverless Vercel: logika sama dengan server.js (lib/handler.js).
// Set COINGECKO_API_KEY di Environment Variables Vercel, bukan di repo.
const { checkInput } = require('../lib/handler');
const { rateLimited } = require('../lib/ratelimit');

module.exports = async (req, res) => {
  if (rateLimited(req, 30)) return res.status(429).json({ error: 'Terlalu banyak permintaan. Tunggu sebentar lalu coba lagi.' });
  const { status, body, cacheControl } = await checkInput(req.query.input || req.query.address);
  // Hanya sukses yang boleh di-cache CDN (per query/mint); error no-store.
  res.setHeader('cache-control', status === 200 && cacheControl ? cacheControl : 'no-store');
  res.status(status).json(body);
};
