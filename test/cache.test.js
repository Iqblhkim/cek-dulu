'use strict';
/* Cache per mint + fallback stale saat CoinGecko 429 — fetch di-stub, tanpa jaringan/key asli. */
const assert = require('assert');
process.env.COINGECKO_API_KEY = 'test-key-bukan-asli';
delete process.env.MOCK;

const MINT = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
let phase = 1, cgCalls = 0;
const jsonRes = (status, body) => ({ ok: status < 300, status, json: async () => body });
global.fetch = async (url) => {
  const u = String(url);
  if (!u.includes('coingecko.com')) return jsonRes(404, {}); // audit RPC/RugCheck gagal = null, aman
  cgCalls++;
  if (phase === 2) return jsonRes(429, {});
  if (u.includes('/info')) return jsonRes(200, { data: { attributes: { name: 'Bonk', symbol: 'BONK', gt_score: 80, mint_authority: 'no', freeze_authority: 'no', holders: { count: 1000, distribution_percentage: { top_10: 20 } } } } });
  if (u.includes('top_holders')) return jsonRes(200, { data: { attributes: { holders: [{ percentage: 5, label: '' }] } } });
  return jsonRes(200, { data: { attributes: { name: 'Bonk', symbol: 'BONK', price_usd: '0.1' } }, included: [{ type: 'pool', attributes: { reserve_in_usd: '500000', pool_created_at: '2024-01-01T00:00:00Z', transactions: { h1: { buys: 10, sells: 5 } }, price_change_percentage: { h24: 1 } } }] });
};

const { checkInput, CHECK_CACHE_CONTROL } = require('../lib/handler');
const realNow = Date.now;
(async () => {
  const a = await checkInput(MINT);
  assert.strictEqual(a.status, 200, JSON.stringify(a.body));
  assert(a.cacheControl.includes('s-maxage=45'), a.cacheControl);
  assert.strictEqual(CHECK_CACHE_CONTROL, a.cacheControl);
  const callsAfterFirst = cgCalls;
  const b = await checkInput(MINT); // fresh cache: tanpa panggilan upstream baru
  assert.strictEqual(b.status, 200);
  assert.strictEqual(cgCalls, callsAfterFirst, 'cache fresh harus menahan upstream');
  console.log('ok - cache fresh per mint + s-maxage');

  // Lewat masa fresh (45d) tapi dalam jendela stale (10m), upstream 429 -> stale berlabel.
  phase = 2;
  Date.now = () => realNow() + 60 * 1000;
  try {
    const c = await checkInput(MINT);
    assert.strictEqual(c.status, 200, JSON.stringify(c.body));
    assert.strictEqual(c.body.stale, true);
    assert(c.body.staleAgeSec >= 55 && c.body.staleNote.includes('429'));
    assert.strictEqual(c.body.score, a.body.score);
  } finally { Date.now = realNow; }
  console.log('ok - fallback stale berlabel saat CoinGecko 429');

  // Mint lain tanpa cache + 429 -> 429 jujur, bukan 404.
  phase = 2;
  const d = await checkInput('7JzJtTcUwwaWChZ1FUSGqdjKiFRnPbz8fBr5yrGSpump');
  assert.strictEqual(d.status, 429, JSON.stringify(d));
  console.log('ok - 429 tanpa cache diteruskan sebagai 429');
  console.log('cache.test.js: 3/3 lolos');
})().catch((e) => { console.error(e); process.exit(1); });
