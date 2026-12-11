'use strict';
/**
 * Klien CoinGecko Onchain API (Solana) — hanya berjalan di server.
 * API key dibaca dari environment variable COINGECKO_API_KEY dan
 * tidak pernah dikirim ke browser, tidak pernah ditulis ke log.
 *
 * Endpoint yang dipakai (base https://pro-api.coingecko.com/api/v3):
 *  - /onchain/networks/solana/tokens/{address}/info
 *      nama, simbol, logo, GT Score, mint/freeze authority, jumlah holder
 *  - /onchain/networks/solana/tokens/{address}?include=top_pools
 *      harga, perubahan 24 jam, pool teratas (likuiditas, umur pool,
 *      transaksi beli/jual 1 jam)
 *  - /onchain/networks/solana/tokens/{address}/top_holders
 *      konsentrasi 10 wallet teratas
 */
const BASE = ['https://pro-api.coingecko.com/api/v3','https://api.coingecko.com/api/v3'].includes(process.env.COINGECKO_API_BASE) ? process.env.COINGECKO_API_BASE : 'https://pro-api.coingecko.com/api/v3'; // allowlist: API key tidak boleh terkirim ke host lain
const NETWORK = 'solana';

async function cgGet(path, apiKey) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 9000);
  try {
    const res = await fetch(BASE + path, {
      headers: { 'x-cg-pro-api-key': apiKey, accept: 'application/json' },
      signal: ctrl.signal,
    });
    if (res.status === 404) return null;
    if (!res.ok) { const e = new Error('CoinGecko HTTP ' + res.status); e.status = res.status; throw e; }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

const num = (v) => (v == null || v === '' || isNaN(Number(v)) ? null : Number(v));

/** Ambil + normalisasi data token. Field yang tidak ada = null (tidak dikarang). */
async function fetchToken(address, apiKey) {
  const enc = encodeURIComponent(address);
  const [info, token, holders] = await Promise.allSettled([
    cgGet(`/onchain/networks/${NETWORK}/tokens/${enc}/info`, apiKey),
    cgGet(`/onchain/networks/${NETWORK}/tokens/${enc}?include=top_pools`, apiKey),
    cgGet(`/onchain/networks/${NETWORK}/tokens/${enc}/top_holders`, apiKey),
  ]);
  const infoA = info.status === 'fulfilled' && info.value?.data?.attributes || {};
  const tokenA = token.status === 'fulfilled' && token.value?.data?.attributes || {};
  const pools = token.status === 'fulfilled' && Array.isArray(token.value?.included)
    ? token.value.included.filter((i) => i.type === 'pool') : [];
  const topPool = pools
    .slice()
    .sort((a, b) => (num(b.attributes?.reserve_in_usd) || 0) - (num(a.attributes?.reserve_in_usd) || 0))[0];
  const poolA = topPool?.attributes || {};

  if (!infoA.name && !tokenA.name && !topPool) {
    // Bedakan "token tidak ada" (404/semua kosong) dari upstream 429/5xx:
    // yang kedua dilempar agar handler bisa menyajikan cache stale.
    const bad = [info, token, holders].find((r) => r.status === 'rejected' && (r.reason?.status === 429 || r.reason?.status >= 500));
    if (bad) throw bad.reason;
    return null; // token tidak ditemukan
  }

  // Umur pool dari tanggal dibuat pool teratas.
  let poolAgeDays = null;
  if (poolA.pool_created_at) {
    const t = Date.parse(poolA.pool_created_at);
    if (!isNaN(t)) poolAgeDays = Math.max(0, (Date.now() - t) / 86400000);
  }

  // Tekanan jual 1 jam dari transaksi pool teratas.
  let sellSharePct1h = null;
  const tx = poolA.transactions?.h1;
  if (tx && (num(tx.buys) != null || num(tx.sells) != null)) {
    const buys = num(tx.buys) || 0, sells = num(tx.sells) || 0;
    if (buys + sells > 0) sellSharePct1h = (sells / (buys + sells)) * 100;
  }

  // Konsentrasi 10 holder teratas (% supply).
  // Bentuk asli API (terverifikasi live 11 Des 2026): data.attributes.holders[].
  let top10HolderPct = null;
  let top10ExcludesLp = false;
  const holderData = holders.status === 'fulfilled' ? holders.value?.data : null;
  const holderRows = Array.isArray(holderData?.attributes?.holders)
    ? holderData.attributes.holders
    : (Array.isArray(holderData) ? holderData : null);
  if (holderRows && holderRows.length) {
    // Wallet pool likuiditas (label "LP") bukan whale: mengecualikannya
    // membuat konsentrasi lebih jujur (terverifikasi live: wSOL LP 29,96%).
    // Wallet bursa/treasury tanpa label tetap terhitung — itu batas skor.
    const isLp = (h) => /^(lp|liquidity|pool)\b/i.test(String(h.label ?? h.attributes?.label ?? '').trim());
    const nonLp = holderRows.filter((h) => !isLp(h));
    top10ExcludesLp = nonLp.length !== holderRows.length;
    const pcts = nonLp
      .map((h) => num(h.percentage ?? h.percent ?? h.attributes?.percentage ?? h.attributes?.percent))
      .filter((p) => p != null)
      .sort((a, b) => b - a)
      .slice(0, 10);
    if (pcts.length) top10HolderPct = pcts.reduce((s, p) => s + p, 0);
  }
  if (top10HolderPct == null) {
    top10HolderPct = num(infoA.holders?.distribution_percentage?.top_10);
  }

  // API mengembalikan "no" bila authority sudah dicabut, "yes"/alamat bila aktif.
  const authority = (v) => {
    if (v === undefined || v === 'unknown') return null;
    if (v === null || v === '' || v === false || v === 'no' || v === 'false') return false;
    return true;
  };

  return {
    address,
    name: infoA.name || tokenA.name || 'Token tanpa nama',
    symbol: (infoA.symbol || tokenA.symbol || '?').toUpperCase(),
    imageUrl: /^https:\/\//.test(infoA.image_url || tokenA.image_url || '') ? (infoA.image_url || tokenA.image_url) : null,
    priceUsd: num(tokenA.price_usd),
    priceChange24hPct: num(poolA.price_change_percentage?.h24),
    liquidityUsd: num(poolA.reserve_in_usd),
    poolAgeDays,
    mintAuthorityActive: authority(infoA.mint_authority),
    freezeAuthorityActive: authority(infoA.freeze_authority),
    top10HolderPct,
    top10ExcludesLp,
    sellSharePct1h,
    gtScore: num(infoA.gt_score ?? poolA.gt_score),
    holderCount: num(infoA.holders?.count ?? infoA.holder_count),
    source: 'coingecko',
  };
}

module.exports = { fetchToken };
