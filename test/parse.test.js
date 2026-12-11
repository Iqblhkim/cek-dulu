'use strict';
const assert = require('assert');
const { parseInput, resolveInput } = require('../lib/parse');

const MINT = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263'; // BONK
const PAIR = '31p1hptjhFo6ZD8oBqkfutNXQKGGPyi7YcEAfsyKW777';
const WSOL = 'So11111111111111111111111111111111111111112';

// Alamat mentah
assert.deepStrictEqual(parseInput(MINT), { address: MINT, source: 'alamat', kind: 'mint' });
assert.strictEqual(parseInput('  ' + MINT + '  ').address, MINT);

// DexScreener: berisi alamat pair, harus ditandai untuk diterjemahkan
assert.deepStrictEqual(
  parseInput(`https://dexscreener.com/solana/${PAIR}`),
  { address: PAIR, source: 'DexScreener', kind: 'pair' });
assert.strictEqual(parseInput(`dexscreener.com/solana/${PAIR}?maker=abc`).kind, 'pair');

// pump.fun
assert.strictEqual(parseInput(`https://pump.fun/coin/${MINT}`).address, MINT);
assert.strictEqual(parseInput(`https://pump.fun/coin/${MINT}`).source, 'pump.fun');
assert.strictEqual(parseInput(`https://pump.fun/${MINT}`).address, MINT);

// Birdeye
assert.strictEqual(parseInput(`https://birdeye.so/token/${MINT}?chain=solana`).address, MINT);
assert.strictEqual(parseInput(`https://birdeye.so/solana/token/${MINT}`).source, 'Birdeye');

// Solscan
assert.strictEqual(parseInput(`https://solscan.io/token/${MINT}`).address, MINT);
assert.strictEqual(parseInput(`https://solscan.io/account/${MINT}`).source, 'Solscan');

// Jupiter: swap SOL-<mint>, query outputMint, halaman token
assert.strictEqual(parseInput(`https://jup.ag/swap/SOL-${MINT}`).address, MINT);
assert.strictEqual(parseInput(`https://jup.ag/swap?inputMint=${WSOL}&outputMint=${MINT}`).address, MINT);
assert.strictEqual(parseInput(`https://jup.ag/tokens/${MINT}`).source, 'Jupiter');

// Teks chat yang diteruskan dari grup
assert.strictEqual(
  parseInput(`gas bro ${MINT} mumpung masih murah, pair sama ${WSOL}`).address, MINT);

// Sampah / kosong tidak dikarang jadi alamat
assert.strictEqual(parseInput('').address, null);
assert.strictEqual(parseInput('halo apa kabar').address, null);
assert.strictEqual(parseInput('https://example.com/tidak-ada-alamat').address, null);

(async () => {
  // Terjemahan pair DexScreener via API publik (fetch disuntik untuk tes).
  const fakeFetch = async () => ({
    ok: true,
    json: async () => ({ pairs: [{ baseToken: { address: MINT }, quoteToken: { address: WSOL } }] }),
  });
  const r = await resolveInput(`https://dexscreener.com/solana/${PAIR}`, fakeFetch);
  assert.strictEqual(r.address, MINT);
  assert.strictEqual(r.pairAddress, PAIR);
  assert.strictEqual(r.source, 'DexScreener');

  // Pair SOL/token terbalik: ambil sisi non-SOL.
  const fakeFetch2 = async () => ({
    ok: true,
    json: async () => ({ pairs: [{ baseToken: { address: WSOL }, quoteToken: { address: MINT } }] }),
  });
  assert.strictEqual((await resolveInput(`https://dexscreener.com/solana/${PAIR}`, fakeFetch2)).address, MINT);

  // API gagal: jujur pair-unresolved, tidak mengarang mint.
  const failFetch = async () => { throw new Error('offline'); };
  const r3 = await resolveInput(`https://dexscreener.com/solana/${PAIR}`, failFetch);
  assert.strictEqual(r3.kind, 'pair-unresolved');
  assert.strictEqual(r3.address, PAIR);

  console.log('Semua tes parser lulus.');
})().catch((e) => { console.error(e); process.exit(1); });
