'use strict';
/**
 * Data DEMO untuk pengembangan & presentasi sebelum API key CoinGecko aktif.
 * Token contoh ini FIKTIF dan selalu dilabeli "data demo" di UI.
 * Begitu COINGECKO_API_KEY terisi di .env server, mode live mengambil
 * data asli dari CoinGecko dan file ini tidak dipakai lagi.
 */
const EXAMPLES = [
  {
    id: 'aman',
    address: 'KopiKoinDemo1111111111111111111111111111111',
    name: 'KopiKoin (contoh demo)',
    symbol: 'KOPI',
    priceUsd: 0.0421,
    priceChange24hPct: 3.8,
    liquidityUsd: 842000,
    poolAgeDays: 214,
    mintAuthorityActive: false,
    freezeAuthorityActive: false,
    top10HolderPct: 18.4,
    sellSharePct1h: 44,
    gtScore: 86,
    holderCount: 12480,
  },
  {
    id: 'waspada',
    address: 'BecakTokenDemo22222222222222222222222222222',
    name: 'BecakToken (contoh demo)',
    symbol: 'BCK',
    priceUsd: 0.00187,
    priceChange24hPct: -12.4,
    liquidityUsd: 38500,
    poolAgeDays: 9,
    mintAuthorityActive: false,
    freezeAuthorityActive: true,
    top10HolderPct: 41.2,
    sellSharePct1h: 61,
    gtScore: 52,
    holderCount: 1930,
  },
  {
    id: 'bahaya',
    address: 'MoonRugDemo33333333333333333333333333333333',
    name: 'MoonRug (contoh demo)',
    symbol: 'RUGX',
    priceUsd: 0.00000312,
    priceChange24hPct: 412.0,
    liquidityUsd: 2400,
    poolAgeDays: 0.16,
    mintAuthorityActive: true,
    freezeAuthorityActive: true,
    top10HolderPct: 78.9,
    sellSharePct1h: 83,
    gtScore: 14,
    holderCount: 212,
  },
];

function mockCheck(address) {
  const found = EXAMPLES.find((e) => e.address === address);
  if (found) return { ...found, source: 'demo' };
  // Alamat lain di mode demo: jangan mengarang vonis.
  return null;
}

module.exports = { EXAMPLES, mockCheck };
