'use strict';
/* Beacon + baca counter analytics sederhana.
   POST {e:"pageview"|"check"} -> tambah hitungan (tanpa data pribadi).
   GET -> snapshot hitungan hari ini (WIB) dari instance ini. */
const { count, snapshot } = require('../lib/analytics');
const { rateLimited } = require('../lib/ratelimit');
module.exports = async (req, res) => {
  res.setHeader('cache-control', 'no-store');
  if (req.method === 'GET') return res.status(200).json(snapshot());
  if (req.method !== 'POST') return res.status(405).json({ ok: false });
  if (rateLimited(req, 30)) return res.status(429).json({ ok: false });
  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = null; } }
  const ok = count(body && body.e);
  return res.status(ok ? 200 : 400).json({ ok });
};
