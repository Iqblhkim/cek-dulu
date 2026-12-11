'use strict';
/**
 * Parser input Cek Dulu.
 *
 * Di grup Telegram/WhatsApp Indonesia, token hampir tidak pernah dibagikan
 * sebagai contract address mentah — yang beredar adalah LINK: DexScreener,
 * Jupiter, pump.fun, Birdeye, Solscan. Parser ini menerjemahkan link (atau
 * teks chat yang mengandung alamat) menjadi alamat mint token Solana.
 *
 * Catatan DexScreener: URL-nya berisi alamat PAIR (pool), bukan mint token.
 * Pasangan itu diterjemahkan lewat API publik DexScreener di resolveInput().
 */

const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const CANDIDATE = /[1-9A-HJ-NP-Za-km-z]{32,44}/g;
const WSOL = 'So11111111111111111111111111111111111111112';

const isAddress = (s) => typeof s === 'string' && BASE58.test(s.trim());

/** Ambil semua kandidat alamat base58 dari teks bebas, urut kemunculan. */
function candidates(text) {
  const found = String(text || '').match(CANDIDATE) || [];
  return [...new Set(found.filter(isAddress))];
}

/**
 * Parse sinkron: kenali pola link yang umum.
 * @returns {{address:string|null, source:string, kind:'mint'|'pair'|'unknown'}}
 *  kind 'pair' = alamat pool DexScreener, masih harus diterjemahkan async.
 */
function parseInput(input) {
  const raw = String(input || '').trim();
  if (!raw) return { address: null, source: 'kosong', kind: 'unknown' };
  if (isAddress(raw)) return { address: raw, source: 'alamat', kind: 'mint' };

  let url = null;
  try { url = new URL(raw.startsWith('http') ? raw : 'https://' + raw); } catch { /* teks bebas */ }

  if (url) {
    const host = url.hostname.replace(/^www\./, '').toLowerCase();
    const seg = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
    const lastAddr = [...seg].reverse().find(isAddress) || null;

    // DexScreener: dexscreener.com/solana/<pairAddress>
    if (host === 'dexscreener.com' && seg[0] === 'solana' && isAddress(seg[1] || '')) {
      return { address: seg[1], source: 'DexScreener', kind: 'pair' };
    }
    // pump.fun: pump.fun/coin/<mint> (format lama: pump.fun/<mint>)
    if (host === 'pump.fun' && lastAddr) return { address: lastAddr, source: 'pump.fun', kind: 'mint' };
    // Birdeye: birdeye.so/token/<mint>?chain=solana
    if ((host === 'birdeye.so' || host.endsWith('.birdeye.so')) && lastAddr) {
      return { address: lastAddr, source: 'Birdeye', kind: 'mint' };
    }
    // Solscan: solscan.io/token/<mint> atau /account/<mint>
    if (host === 'solscan.io' && lastAddr) return { address: lastAddr, source: 'Solscan', kind: 'mint' };
    // Jupiter: jup.ag/tokens/<mint>, jup.ag/swap/SOL-<mint>,
    //          jup.ag/swap?inputMint=...&outputMint=<mint>
    if (host === 'jup.ag' || host.endsWith('.jup.ag')) {
      const out = url.searchParams.get('outputMint');
      const inp = url.searchParams.get('inputMint');
      if (isAddress(out || '') && out !== WSOL) return { address: out, source: 'Jupiter', kind: 'mint' };
      if (isAddress(inp || '') && inp !== WSOL) return { address: inp, source: 'Jupiter', kind: 'mint' };
      const swapSeg = seg.find((s) => s.includes('-'));
      if (swapSeg) {
        const parts = swapSeg.split('-').filter(isAddress);
        const pick = parts.find((p) => p !== WSOL) || parts[0];
        if (pick) return { address: pick, source: 'Jupiter', kind: 'mint' };
      }
      if (lastAddr) return { address: lastAddr, source: 'Jupiter', kind: 'mint' };
    }
    // Link lain yang mengandung alamat di path/query.
    const inUrl = candidates(url.pathname + ' ' + url.search).filter((a) => a !== WSOL);
    if (inUrl.length) return { address: inUrl[0], source: 'link', kind: 'mint' };
    if (lastAddr) return { address: lastAddr, source: 'link', kind: 'mint' };
  }

  // Teks bebas (mis. pesan grup yang diteruskan): ambil kandidat pertama
  // yang bukan wSOL, karena wSOL biasanya pasangan swap, bukan tokennya.
  const inText = candidates(raw);
  const pick = inText.find((a) => a !== WSOL) || inText[0];
  if (pick) return { address: pick, source: 'teks', kind: 'mint' };

  return { address: null, source: 'tidak dikenali', kind: 'unknown' };
}

/**
 * Terjemahkan alamat pair DexScreener menjadi mint token lewat API publik
 * DexScreener. Kalau pair tidak ditemukan, kembalikan alamat aslinya —
 * bisa jadi user menempel mint di format link DexScreener, biar CoinGecko
 * yang memutuskan token itu ada atau tidak.
 */
async function resolvePair(pairAddress, fetchFn = fetch) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await fetchFn(
      'https://api.dexscreener.com/latest/dex/pairs/solana/' + encodeURIComponent(pairAddress),
      { headers: { accept: 'application/json' }, signal: ctrl.signal });
    if (!res.ok) return null;
    const body = await res.json().catch(() => null);
    const pair = body?.pairs?.[0] || body?.pair || null;
    if (!pair) return null;
    const base = pair.baseToken?.address;
    const quote = pair.quoteToken?.address;
    // Token yang dicek adalah sisi non-SOL dari pair.
    if (isAddress(base || '') && base !== WSOL) return base;
    if (isAddress(quote || '')) return quote;
    return isAddress(base || '') ? base : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Parse + terjemahkan sampai jadi mint.
 * @returns {Promise<{address:string|null, source:string, kind:string, pairAddress?:string}>}
 */
async function resolveInput(input, fetchFn = fetch) {
  const parsed = parseInput(input);
  if (!parsed.address || parsed.kind !== 'pair') return parsed;
  const mint = await resolvePair(parsed.address, fetchFn);
  if (mint) return { address: mint, source: parsed.source, kind: 'mint', pairAddress: parsed.address };
  // Gagal diterjemahkan: jangan mengarang. Perlakukan sebagai mint apa adanya
  // supaya pesan error berikutnya jujur (token tidak ditemukan), bukan diam.
  return { address: parsed.address, source: parsed.source, kind: 'pair-unresolved', pairAddress: parsed.address };
}

module.exports = { parseInput, resolveInput, resolvePair, isAddress, WSOL };
