'use strict';
/**
 * Contoh token siap klik.
 *
 * Mode live: token NYATA yang stabil dan sudah lama ada, diverifikasi lewat
 * CoinGecko onchain API pada 11 Des 2026. Vonisnya TIDAK dijanjikan di sini —
 * dihitung live saat diklik, karena data token berubah. Warna titik hanya
 * perkiraan kasar dari hasil verifikasi terakhir:
 *  - JUP  (Jupiter)     skor 84 Relatif Aman
 *  - BONK (Bonk)        skor 75 Relatif Aman
 *  - SOL  (Wrapped SOL) skor 81 Relatif Aman (pool teratas masih baru, wallet LP dikecualikan)
 *  - USDC (USD Coin)    skor 47 Waspada — contoh batas skor: stablecoin
 *    memang mempertahankan mint/freeze authority, jadi vonisnya kuning
 *    walaupun USDC token besar. Itu pelajaran, bukan bug.
 *
 * Mode demo: token fiktif berlabel jelas dari lib/mock.js.
 */
const { EXAMPLES: DEMO_EXAMPLES } = require('./mock');

const REAL_EXAMPLES = [
  { id: 'aman', address: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN', name: 'Jupiter', symbol: 'JUP', real: true },
  { id: 'aman', address: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263', name: 'Bonk', symbol: 'BONK', real: true },
  { id: 'aman', address: 'So11111111111111111111111111111111111111112', name: 'Wrapped SOL', symbol: 'SOL', real: true },
  { id: 'waspada', address: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', name: 'USD Coin (stablecoin)', symbol: 'USDC', real: true },
];

function examplesForMode(mode) {
  if (mode === 'live') {
    return {
      mode,
      note: 'Contoh token nyata — vonis dihitung live dari data CoinGecko saat diklik.',
      examples: REAL_EXAMPLES,
    };
  }
  return {
    mode,
    note: 'Contoh token fiktif untuk mode demo — vonis dari data contoh.',
    examples: DEMO_EXAMPLES.map(({ id, address, name, symbol }) => ({ id, address, name, symbol, real: false })),
  };
}

module.exports = { REAL_EXAMPLES, examplesForMode };
