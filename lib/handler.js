'use strict';
const { scoreToken } = require('./score');
const { fetchToken } = require('./coingecko');
const { fetchAudit } = require('./onchain');
const { mockCheck } = require('./mock');
const { examplesForMode } = require('./examples');
const { resolveInput, isAddress } = require('./parse');
const { analyzeBodyguard, analyzeWallet, analyzeXAccount } = require('./bodyguard');
const { parseXInput, fetchSolanaHistory, fetchEvmHistory, fetchXHistory } = require('./history');

const cache = new Map(); // address -> {at, body}
const inflight = new Map(); // address -> Promise (anti thundering herd mint sama)
const CACHE_MS = 45 * 1000; // fresh di server; CDN s-maxage sama
const STALE_MS = 10 * 60 * 1000; // fallback stale maks 10 menit saat upstream 429/5xx
const CHECK_CACHE_CONTROL = 'public, max-age=15, s-maxage=45, stale-while-revalidate=300, stale-if-error=600';
const EXAMPLES_CACHE_CONTROL = 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400';

function mode() {
  if (process.env.MOCK === '1') return 'demo';
  return process.env.COINGECKO_API_KEY ? 'live' : 'demo';
}

/**
 * Cek satu input: contract address mentah ATAU link DexScreener / Jupiter /
 * pump.fun / Birdeye / Solscan / teks chat yang mengandung alamat.
 * @returns {Promise<{status:number, body:object}>}
 */
async function checkInput(input, deps = {}) {
  const raw = String(input || '').trim().slice(0, 2000);
  if (!raw) {
    return { status: 400, body: { error: 'Tempel token, link, wallet, atau chat mencurigakan dulu.' } };
  }
  // Akun X: tracking riwayat ganti username dari arsip publik.
  const xUser = parseXInput(raw);
  if (xUser) {
    const history = await (deps.fetchXHistory || fetchXHistory)(xUser).catch(() => null);
    return { status: 200, cacheControl: 'no-store', body: analyzeXAccount(xUser, history) };
  }
  const guarded = analyzeBodyguard(raw);
  if (guarded) {
    // Wallet EVM: lengkapi dengan riwayat transaksi Ethereum publik.
    if (guarded.kind === 'wallet') {
      const history = await (deps.fetchEvmHistory || fetchEvmHistory)(guarded.address).catch(() => null);
      return { status: 200, cacheControl: 'no-store', body: analyzeWallet(guarded.address, 'EVM', null, history) };
    }
    return { status: 200, cacheControl: 'no-store', body: guarded };
  }
  const resolved = await resolveInput(raw);
  const address = resolved.address;
  if (!address || !isAddress(address)) {
    return {
      status: 400,
      body: {
        error: 'Input belum dikenali. Tempel alamat token/wallet, link, atau teks chat mencurigakan.',
      },
    };
  }

  const hit = cache.get(address);
  if (hit && Date.now() - hit.at < CACHE_MS) {
    return { status: 200, cacheControl: CHECK_CACHE_CONTROL, body: { ...hit.body, inputSource: resolved.source } };
  }
  if (inflight.has(address)) {
    const shared = await inflight.get(address);
    return shared.status === 200
      ? { ...shared, body: { ...shared.body, inputSource: resolved.source } }
      : shared;
  }
  const work = checkFresh(address, resolved, hit, deps);
  inflight.set(address, work);
  try { return await work; } finally { inflight.delete(address); }
}

async function checkFresh(address, resolved, hit, deps = {}) {

  let data = null;
  let auditData = null;
  if (mode() === 'live') {
    try {
      const [cg, audit] = await Promise.all([
        fetchToken(address, process.env.COINGECKO_API_KEY),
        fetchAudit(address).catch(() => null),
      ]);
      auditData = audit;
      data = cg ? { ...cg, ...(audit || {}),
        // Authority dari RPC onchain lebih otoritatif daripada indeks CoinGecko.
        mintAuthorityActive: audit?.rpcMintAuthority ?? cg.mintAuthorityActive,
        freezeAuthorityActive: audit?.rpcFreezeAuthority ?? cg.freezeAuthorityActive,
        audit: audit || null } : null;
    } catch (e) {
      // Upstream 429/5xx: sajikan hasil terakhir (maks 10 menit) + tandai stale,
      // jangan vonis baru dari data lama tanpa label.
      if (hit && Date.now() - hit.at < STALE_MS) {
        return { status: 200, cacheControl: 'public, max-age=0, s-maxage=15, stale-while-revalidate=60', body: { ...hit.body, inputSource: resolved.source, stale: true, staleAgeSec: Math.round((Date.now() - hit.at) / 1000), staleNote: 'Data terakhir yang berhasil diambil; sumber sedang membatasi permintaan (429/gangguan), angka bisa berubah.' } };
      }
      return { status: e?.status === 429 ? 429 : 502, body: { error: e?.status === 429 ? 'Sumber data sedang membatasi permintaan. Tunggu sebentar lalu coba lagi.' : 'Gagal mengambil data dari CoinGecko. Coba lagi sebentar.' } };
    }
    if (!data) {
      if (resolved.kind === 'pair-unresolved') {
        return { status: 404, body: { error: 'Link DexScreener itu berisi alamat pair dan gagal diterjemahkan ke tokennya. Coba tempel contract address tokennya langsung.' } };
      }
      const history = await (deps.fetchSolanaHistory || fetchSolanaHistory)(address).catch(() => null);
      const wallet = analyzeWallet(address, 'Solana', { exists: Boolean(auditData?.tokenProgram) }, history);
      wallet.summary = 'Alamat ini tidak ditemukan sebagai token Solana di CoinGecko, jadi diperiksa sebagai wallet. ' + wallet.summary;
      wallet.checks.unshift({ status: 'warn', title: 'Bukan token yang dikenal', detail: 'CoinGecko tidak menemukan token ini. Kalau maksudmu token, jangan beli dari alamat ini sebelum contract address diverifikasi dari kanal resmi.', points: null, max: null });
      return { status: 200, cacheControl: 'no-store', body: wallet };
    }
  } else {
    data = mockCheck(address);
    if (!data) {
      const history = await (deps.fetchSolanaHistory || fetchSolanaHistory)(address).catch(() => null);
      const wallet = analyzeWallet(address, 'Solana', null, history);
      wallet.summary = 'Mode demo token: alamat ini bukan contoh token, jadi diperiksa terbatas sebagai wallet. ' + wallet.summary;
      return { status: 200, cacheControl: 'no-store', body: wallet };
    }
  }

  const { score, verdict, label, checks, coverage, capped, limits } = scoreToken(data);
  const body = {
    kind: 'token',
    summary: 'Token diperiksa dari likuiditas, authority, holder, LP lock, metadata, dan ekstensi program. Hijau bukan jaminan aman.',
    nextSteps: ['Verifikasi contract address dari kanal resmi proyek.', 'Jangan sign transaksi yang tidak kamu pahami.', 'Mulai dari nominal kecil dan siap kehilangan seluruhnya.'],
    address,
    inputSource: resolved.source,
    pairAddress: resolved.pairAddress || null,
    name: data.name,
    symbol: data.symbol,
    imageUrl: data.imageUrl || null,
    priceUsd: data.priceUsd,
    priceChange24hPct: data.priceChange24hPct,
    holderCount: data.holderCount,
    score, verdict, label, checks,
    coverage, capped, limits,
    audit: data.audit ? {
      tokenProgram: data.audit.tokenProgram, isToken2022: data.audit.isToken2022,
      extensions: data.audit.extensions, lpLockedPct: data.audit.lpLockedPct,
      lockers: data.audit.lockers, metadataMutable: data.audit.metadataMutable,
      metadataUpdateAuthority: data.audit.metadataUpdateAuthority,
      rugged: data.audit.rugged, rugRisks: data.audit.rugRisks, slot: data.audit.slot,
      sources: [
        { name: 'CoinGecko Onchain', url: 'https://www.coingecko.com', detail: 'harga, pool, holder, GT Score' },
        ...(data.audit.sources || []),
      ],
      fetchedAt: data.audit.fetchedAt,
    } : (data.source === 'demo' ? {
      tokenProgram: null, isToken2022: data.isToken2022, extensions: data.extensions,
      lpLockedPct: data.lpLockedPct, lockers: data.lockers,
      metadataMutable: data.metadataMutable, metadataUpdateAuthority: null,
      rugged: false, rugRisks: [], slot: null,
      sources: [{ name: 'Data demo lokal', url: null, detail: 'contoh fiktif untuk presentasi' }],
      fetchedAt: new Date().toISOString(),
    } : null),
    source: data.source,
    demo: data.source === 'demo',
    checkedAt: new Date().toISOString(),
  };
  if (cache.size > 500) cache.delete(cache.keys().next().value);
  cache.set(address, { at: Date.now(), body });
  return { status: 200, cacheControl: CHECK_CACHE_CONTROL, body };
}

/** Kompatibilitas: alamat mentah tetap diterima. */
const checkAddress = (address) => checkInput(address);

function examples() {
  return examplesForMode(mode());
}

module.exports = { checkInput, checkAddress, examples, mode, CHECK_CACHE_CONTROL, EXAMPLES_CACHE_CONTROL };
