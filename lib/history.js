'use strict';
/**
 * Tracking riwayat publik untuk Cek Dulu:
 *  - Wallet Solana: JSON-RPC publik resmi (getSignaturesForAddress +
 *    getBalance). Hanya tanda tangan transaksi, bukan isi lengkap.
 *  - Wallet EVM (Ethereum mainnet): API publik Blockscout (indexer
 *    open-source). Alamat yang sama bisa aktif di chain lain; itu
 *    TIDAK dibaca di sini dan selalu dilabeli.
 *  - Akun X: arsip publik pihak ketiga memory.lol (api.memory.lol),
 *    BUKAN scraping X dan bukan data resmi X. X tidak menyediakan
 *    riwayat ganti username resmi. Akses publik memory.lol terbatas
 *    (umumnya observasi ~60 hari terakhir, sebagian akun dikecualikan),
 *    jadi "tidak ada catatan" TIDAK berarti "tidak pernah ganti nama",
 *    dan jumlah ganti nama adalah batas bawah yang teramati.
 * Semua kegagalan jaringan = null/unknown, tidak pernah dikarang.
 */
const RPC = /^https:\/\//.test(process.env.SOLANA_RPC_URL || '') ? process.env.SOLANA_RPC_URL : 'https://api.mainnet-beta.solana.com';
const BLOCKSCOUT = 'https://eth.blockscout.com/api/v2';
const MEMORY_LOL = 'https://api.memory.lol/v1/tw/';
const TX_LIMIT = 50;

async function fetchJson(url, opts = {}, ms = 9000, fetchFn = fetch) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetchFn(url, {
      ...opts,
      headers: { accept: 'application/json', 'user-agent': 'cek-dulu/0.5 (+https://cek-dulu-two.vercel.app)', ...(opts.headers || {}) },
      signal: ctrl.signal,
    });
    if (!res.ok) return { ok: false, status: res.status, body: null };
    return { ok: true, status: res.status, body: await res.json().catch(() => null) };
  } catch { return { ok: false, status: 0, body: null }; } finally { clearTimeout(timer); }
}

const shortHash = (h) => (h && h.length > 14 ? h.slice(0, 8) + '…' + h.slice(-6) : h || '');

/* ---------------- Wallet Solana ---------------- */

/** Normalisasi murni hasil getSignaturesForAddress (bisa dites offline). */
function normalizeSolanaHistory(address, sigs, balanceLamports, fetchedAt) {
  if (!Array.isArray(sigs)) return null;
  const items = sigs.slice(0, TX_LIMIT).map((s) => ({
    hash: s.signature,
    shortHash: shortHash(s.signature),
    time: s.blockTime ? new Date(s.blockTime * 1000).toISOString() : null,
    status: s.err ? 'gagal' : 'berhasil',
    slot: s.slot ?? null,
    memo: s.memo || null,
    url: 'https://solscan.io/tx/' + s.signature,
  }));
  const times = items.map((i) => i.time).filter(Boolean).sort();
  return {
    type: 'wallet', chain: 'Solana', address,
    balance: balanceLamports == null ? null : balanceLamports / 1e9,
    balanceUnit: 'SOL',
    items,
    sampleCount: items.length,
    // Kurang dari limit = RPC mengembalikan seluruh riwayat tanda tangan.
    complete: sigs.length < TX_LIMIT,
    failedCount: items.filter((i) => i.status === 'gagal').length,
    firstAt: times[0] || null,
    lastAt: times[times.length - 1] || null,
    explorerUrl: 'https://solscan.io/account/' + address,
    source: { name: 'Solana RPC publik', url: 'https://solscan.io/account/' + address, detail: 'tanda tangan transaksi + saldo (getSignaturesForAddress)' },
    fetchedAt,
  };
}

async function fetchSolanaHistory(address, fetchFn = fetch) {
  const fetchedAt = new Date().toISOString();
  const rpc = (method, params) => fetchJson(RPC, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  }, 9000, fetchFn);
  const [sigs, bal] = await Promise.all([
    rpc('getSignaturesForAddress', [address, { limit: TX_LIMIT }]),
    rpc('getBalance', [address]),
  ]);
  if (!sigs.ok || !Array.isArray(sigs.body?.result)) return null;
  const lamports = bal.ok && typeof bal.body?.result?.value === 'number' ? bal.body.result.value : null;
  return normalizeSolanaHistory(address, sigs.body.result, lamports, fetchedAt);
}

/* ---------------- Wallet EVM (Ethereum) ---------------- */

function weiToEth(wei) {
  try {
    const v = BigInt(wei);
    const whole = v / 10n ** 18n;
    const frac = (v % 10n ** 18n).toString().padStart(18, '0').slice(0, 6).replace(/0+$/, '');
    return Number(whole) + (frac ? Number('0.' + frac) : 0);
  } catch { return null; }
}

/** Normalisasi murni respons Blockscout (bisa dites offline). */
function normalizeEvmHistory(address, addrInfo, txPage, fetchedAt) {
  if (!txPage || !Array.isArray(txPage.items)) return null;
  const me = address.toLowerCase();
  const items = txPage.items.slice(0, TX_LIMIT).map((t) => {
    const from = (t.from?.hash || '').toLowerCase();
    const to = (t.to?.hash || '').toLowerCase();
    return {
      hash: t.hash,
      shortHash: shortHash(t.hash),
      time: t.timestamp || null,
      status: t.status === 'ok' || t.result === 'success' ? 'berhasil' : 'gagal',
      direction: from === me && to === me ? 'sendiri' : from === me ? 'keluar' : 'masuk',
      counterparty: from === me ? (t.to?.hash || null) : (t.from?.hash || null),
      valueEth: weiToEth(t.value),
      method: t.method && !/^0x[0-9a-f]+$/i.test(t.method) ? t.method : null,
      url: 'https://eth.blockscout.com/tx/' + t.hash,
    };
  });
  const times = items.map((i) => i.time).filter(Boolean).sort();
  return {
    type: 'wallet', chain: 'Ethereum', address,
    balance: addrInfo?.coin_balance != null ? weiToEth(addrInfo.coin_balance) : null,
    balanceUnit: 'ETH',
    isContract: typeof addrInfo?.is_contract === 'boolean' ? addrInfo.is_contract : null,
    ensName: addrInfo?.ens_domain_name || null,
    flaggedScam: addrInfo?.is_scam === true,
    items,
    sampleCount: items.length,
    complete: !txPage.next_page_params,
    failedCount: items.filter((i) => i.status === 'gagal').length,
    firstAt: times[0] || null,
    lastAt: times[times.length - 1] || null,
    explorerUrl: 'https://eth.blockscout.com/address/' + address,
    source: { name: 'Blockscout (Ethereum)', url: 'https://eth.blockscout.com/address/' + address, detail: 'indexer publik Ethereum mainnet; chain EVM lain tidak dibaca' },
    fetchedAt,
  };
}

async function fetchEvmHistory(address, fetchFn = fetch) {
  const fetchedAt = new Date().toISOString();
  const [addr, txs] = await Promise.all([
    fetchJson(`${BLOCKSCOUT}/addresses/${address}`, {}, 9000, fetchFn),
    fetchJson(`${BLOCKSCOUT}/addresses/${address}/transactions`, {}, 9000, fetchFn),
  ]);
  if (!txs.ok) return null;
  return normalizeEvmHistory(address, addr.ok ? addr.body : null, txs.body, fetchedAt);
}

/* ---------------- Akun X ---------------- */

const X_RESERVED = new Set(['home', 'explore', 'notifications', 'messages', 'i', 'search',
  'settings', 'compose', 'intent', 'share', 'login', 'signup', 'hashtag', 'tos', 'privacy',
  'about', 'download', 'jobs', 'lists', 'bookmarks', 'communities', 'verified', 'premium']);

/**
 * Kenali input akun X: "@username", "x.com/username",
 * "twitter.com/username", atau link status "x.com/username/status/123".
 * Hanya bila input memang cuma itu (bukan kalimat chat).
 */
function parseXInput(input) {
  const raw = String(input || '').trim();
  if (!raw || raw.split(/\s+/).length > 2) return null;
  let m = raw.match(/^@([A-Za-z0-9_]{1,15})$/);
  if (m && !X_RESERVED.has(m[1].toLowerCase())) return m[1];
  m = raw.match(/^(?:https?:\/\/)?(?:www\.|mobile\.)?(?:x\.com|twitter\.com)\/([A-Za-z0-9_]{1,15})(?:\/(?:status\/\d+)?)?(?:[/?#].*)?$/i);
  if (m && !X_RESERVED.has(m[1].toLowerCase())) return m[1];
  return null;
}

/** Normalisasi murni respons memory.lol (bisa dites offline). */
function normalizeXHistory(username, payload, profileExists, fetchedAt) {
  const accounts = Array.isArray(payload?.accounts) ? payload.accounts : null;
  if (!accounts) return null;
  const lower = username.toLowerCase();
  // Akun yang sekarang/terakhir memakai username ini: yang daftar namanya
  // memuat username tsb dengan tanggal observasi terakhir paling baru.
  let best = null;
  for (const acc of accounts) {
    const names = acc.screen_names || {};
    const key = Object.keys(names).find((k) => k.toLowerCase() === lower);
    if (!key) continue;
    const dates = Array.isArray(names[key]) ? names[key] : [];
    const lastSeen = dates[dates.length - 1] || '';
    if (!best || lastSeen > best.lastSeen) best = { acc, lastSeen };
  }
  const chosen = best?.acc || accounts[0] || null;
  let entries = [];
  if (chosen) {
    entries = Object.entries(chosen.screen_names || {}).map(([name, dates]) => {
      const d = Array.isArray(dates) ? dates.filter(Boolean) : [];
      return { username: name, firstSeen: d[0] || null, lastSeen: d[d.length - 1] || null, current: name.toLowerCase() === lower };
    }).sort((a, b) => String(a.firstSeen || '9999').localeCompare(String(b.firstSeen || '9999')));
  }
  return {
    type: 'x-account',
    username,
    profileUrl: 'https://x.com/' + username,
    profileExists: profileExists == null ? null : Boolean(profileExists),
    archiveFound: Boolean(chosen),
    accountId: chosen?.id_str || (chosen?.id != null ? String(chosen.id) : null),
    entries,
    // Batas bawah: arsip publik tidak lengkap.
    usernameCount: entries.length,
    changeCount: Math.max(0, entries.length - 1),
    // Username yang sama pernah dipakai akun lain (ID berbeda).
    otherAccounts: Math.max(0, accounts.length - (chosen ? 1 : 0)),
    source: { name: 'memory.lol (arsip publik pihak ketiga)', url: 'https://memory.lol', detail: 'bukan data resmi X; akses publik terbatas, cakupan tidak lengkap' },
    fetchedAt,
  };
}

async function fetchXHistory(username, fetchFn = fetch) {
  const fetchedAt = new Date().toISOString();
  const [archive, oembed] = await Promise.all([
    fetchJson(MEMORY_LOL + encodeURIComponent(username), {}, 9000, fetchFn),
    // Endpoint embed resmi X: hanya untuk memastikan profil ada.
    fetchJson('https://publish.twitter.com/oembed?url=' + encodeURIComponent('https://twitter.com/' + username), {}, 9000, fetchFn),
  ]);
  if (!archive.ok && !oembed.ok) return null;
  const profileExists = oembed.ok ? true : oembed.status === 404 ? false : null;
  return normalizeXHistory(username, archive.ok ? archive.body : { accounts: [] }, profileExists, fetchedAt);
}

module.exports = {
  parseXInput, normalizeSolanaHistory, normalizeEvmHistory, normalizeXHistory,
  fetchSolanaHistory, fetchEvmHistory, fetchXHistory, weiToEth, TX_LIMIT,
};
