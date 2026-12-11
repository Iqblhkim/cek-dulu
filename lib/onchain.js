'use strict';
/**
 * Audit onchain tambahan dari data publik, tanpa API key:
 *  - Solana RPC publik (getAccountInfo jsonParsed): program token
 *    (SPL klasik vs Token-2022), mint/freeze authority, ekstensi
 *    Token-2022 (transfer fee/hook, permanent delegate, dll).
 *  - Laporan publik RugCheck (api.rugcheck.xyz): % LP terkunci/terbakar,
 *    metadata mutable + update authority, locker + tanggal unlock.
 * Semua kegagalan = null/unknown, tidak pernah dikarang. Sumber dan
 * timestamp pengambilan selalu dilaporkan ke UI untuk audit.
 */
const RPC = /^https:\/\//.test(process.env.SOLANA_RPC_URL || '') ? process.env.SOLANA_RPC_URL : 'https://api.mainnet-beta.solana.com';
const TOKEN_PROGRAM = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const TOKEN_2022_PROGRAM = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';
const SYSTEM_PROGRAM = '11111111111111111111111111111111';

async function fetchJson(url, opts = {}, ms = 8000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch(url, { ...opts, signal: ctrl.signal });
    if (!res.ok) return null;
    return await res.json();
  } catch { return null; } finally { clearTimeout(timer); }
}

const num = (v) => (v == null || v === '' || isNaN(Number(v)) ? null : Number(v));
const authorityActive = (v) => (v == null || v === SYSTEM_PROGRAM ? false : true);

function parseExtensions(list) {
  const ext = {};
  for (const e of Array.isArray(list) ? list : []) {
    if (e && e.extension) ext[e.extension] = e.state || {};
  }
  const fee = ext.transferFeeConfig || null;
  const feeBps = fee
    ? Math.max(num(fee.newerTransferFee?.transferFeeBasisPoints) || 0,
               num(fee.olderTransferFee?.transferFeeBasisPoints) || 0)
    : null;
  return {
    names: Object.keys(ext),
    transferFeeBps: feeBps,
    transferFeeAuthority: fee ? (fee.transferFeeConfigAuthority || null) : null,
    transferHookProgram: ext.transferHook?.programId || null,
    transferHookAuthority: ext.transferHook?.authority || null,
    permanentDelegate: ext.permanentDelegate?.delegate || null,
    nonTransferable: 'nonTransferable' in ext,
    defaultFrozen: ext.defaultAccountState?.state === 'frozen',
    mintCloseAuthority: ext.mintCloseAuthority?.closeAuthority || null,
    metadataUpdateAuthority: ext.tokenMetadata?.updateAuthority || null,
  };
}

/** Normalisasi murni (bisa dites tanpa jaringan). */
function normalizeAudit(address, rpc, rug, rugSummary, fetchedAt) {
  const sources = [];
  let tokenProgram = null, isToken2022 = null, extensions = null;
  let rpcMintAuthority = null, rpcFreezeAuthority = null, slot = null;
  const value = rpc?.result?.value;
  if (value) {
    slot = num(rpc.result?.context?.slot);
    tokenProgram = value.owner || null;
    isToken2022 = tokenProgram === TOKEN_2022_PROGRAM ? true
      : tokenProgram === TOKEN_PROGRAM ? false : null;
    const info = value.data?.parsed?.info || {};
    if ('mintAuthority' in info) rpcMintAuthority = authorityActive(info.mintAuthority);
    if ('freezeAuthority' in info) rpcFreezeAuthority = authorityActive(info.freezeAuthority);
    extensions = parseExtensions(info.extensions);
    sources.push({ name: 'Solana RPC publik', url: 'https://solscan.io/token/' + address,
      detail: 'program token, authority, ekstensi Token-2022' + (slot ? ' · slot ' + slot : '') });
  }

  let lpLockedPct = null, lpDataAvailable = false, lockers = [], metadataMutable = null;
  let metadataUpdateAuthority = null, rugged = null, rugRisks = [];
  if (rugSummary && num(rugSummary.lpLockedPct) != null) {
    lpLockedPct = num(rugSummary.lpLockedPct);
  }
  if (rug) {
    const marketLiquidity = num(rug.totalMarketLiquidity);
    // LP 0% hanya bermakna bila RugCheck menemukan market; token tanpa
    // market (SOL/USDC) tidak boleh dihukum karena data kosong.
    lpDataAvailable = (marketLiquidity != null && marketLiquidity > 0)
      || (Array.isArray(rug.markets) && rug.markets.length > 0);
    if (lpLockedPct == null && num(rug.lpLockedPct) != null) lpLockedPct = num(rug.lpLockedPct);
    lockers = Object.values(rug.lockers || {}).map((l) => ({
      type: l.type || 'locker',
      unlockDate: num(l.unlockDate) ? new Date(num(l.unlockDate) * 1000).toISOString() : null,
      usdcLocked: num(l.usdcLocked),
      uri: l.uri || null,
    }));
    const meta = rug.tokenMeta;
    if (meta && typeof meta.mutable === 'boolean') {
      metadataUpdateAuthority = meta.updateAuthority || null;
      metadataMutable = meta.mutable && authorityActive(meta.updateAuthority);
    }
    rugged = typeof rug.rugged === 'boolean' ? rug.rugged : null;
    rugRisks = (Array.isArray(rug.risks) ? rug.risks : [])
      .map((r) => ({ name: r.name || '', level: r.level || '', value: r.value || '' }))
      .filter((r) => r.name);
    sources.push({ name: 'RugCheck (laporan publik)', url: 'https://rugcheck.xyz/tokens/' + address,
      detail: 'LP terkunci/terbakar, metadata, locker' });
  }
  // Token-2022: metadata di dalam mint; update authority menentukan mutable.
  if (extensions?.metadataUpdateAuthority) {
    metadataUpdateAuthority = extensions.metadataUpdateAuthority;
    metadataMutable = authorityActive(extensions.metadataUpdateAuthority);
  }
  if (!lpDataAvailable) lpLockedPct = null;

  return {
    tokenProgram, isToken2022, extensions,
    rpcMintAuthority, rpcFreezeAuthority, slot,
    lpLockedPct, lpDataAvailable, lockers,
    metadataMutable, metadataUpdateAuthority,
    rugged, rugRisks, sources, fetchedAt,
  };
}

async function fetchAudit(address) {
  const fetchedAt = new Date().toISOString();
  const [rpc, rug, rugSummary] = await Promise.all([
    fetchJson(RPC, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getAccountInfo',
        params: [address, { encoding: 'jsonParsed', commitment: 'confirmed' }] }),
    }),
    fetchJson('https://api.rugcheck.xyz/v1/tokens/' + encodeURIComponent(address) + '/report'),
    fetchJson('https://api.rugcheck.xyz/v1/tokens/' + encodeURIComponent(address) + '/report/summary'),
  ]);
  return normalizeAudit(address, rpc, rug, rugSummary, fetchedAt);
}

module.exports = { fetchAudit, normalizeAudit, parseExtensions, TOKEN_2022_PROGRAM };
