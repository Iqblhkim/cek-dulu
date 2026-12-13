'use strict';
/**
 * Cek Dulu AI Wallet Bodyguard — rule engine lokal (tanpa API key).
 *
 * "AI" di produk adalah penjelasan risiko berbahasa manusia dari sinyal
 * terstruktur. Engine ini sengaja deterministik dan bisa diaudit: tidak
 * mengarang reputasi, tidak connect wallet, tidak meminta seed/private key,
 * dan tidak memberi vonis aman hanya karena tidak menemukan red flag.
 */
const { isAddress, parseInput } = require('./parse');

const EVM = /^0x[a-fA-F0-9]{40}$/;
const URL_RE = /https?:\/\/[^\s<>"']+|(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:\/[^\s<>"']*)?/gi;

const OFFICIAL = [
  'dexscreener.com','jup.ag','pump.fun','birdeye.so','solscan.io','raydium.io',
  'phantom.app','solflare.com','backpack.app','metamask.io','binance.com',
  'coinbase.com','okx.com','bybit.com','kraken.com','uniswap.org','opensea.io',
  'magiceden.io','tensor.trade','coingecko.com','coinmarketcap.com','solana.com',
  'ethereum.org','base.org','arbitrum.io','optimism.io','polygon.technology',
];
const BRANDS = ['phantom','solflare','backpack','metamask','binance','coinbase','okx','bybit','kraken','uniswap','opensea','magiceden','jupiter','raydium','dexscreener','solana','airdrop','claim'];
const SHORTENERS = new Set(['bit.ly','tinyurl.com','t.co','rb.gy','cutt.ly','s.id','shorturl.at','is.gd','rebrand.ly']);
const RISKY_TLD = new Set(['zip','mov','click','top','xyz','icu','quest','bond','cfd','sbs','rest','monster','live','online','site','fun','pro','app','io','gg','me','co','vip','win','loan','work','buzz','cam','gq','ml','tk','cf','ga']);
const LIMITS = [
  'Bodyguard membaca pola link/chat/alamat, bukan isi halaman tujuan dan bukan reputasi pemiliknya.',
  'Tidak menemukan red flag bukan bukti aman. Selalu buka layanan dari aplikasi/bookmark resmi, bukan dari link kiriman.',
  'Jangan pernah memasukkan seed phrase, private key, OTP, atau PIN ke situs/chat mana pun.',
  'Skor wallet terbatas: approval lama dan riwayat kontrak berbahaya belum dibaca tanpa indexer khusus.',
  'Riwayat wallet hanya sampel transaksi publik terakhir dari RPC/indexer; bukan seluruh aktivitas di semua chain.',
  'Riwayat nama X berasal dari arsip publik pihak ketiga (memory.lol), bukan data resmi X. Tidak ada catatan bukan bukti tidak pernah ganti nama.',
  'Ini saringan awal, bukan nasihat keuangan atau jaminan keamanan.',
];

const cleanUrl = (s) => String(s || '').replace(/[),.;!?]+$/g, '');
function extractUrls(text) {
  const found = String(text || '').match(URL_RE) || [];
  return [...new Set(found.map(cleanUrl).filter((u) => /\./.test(u) && !/\.(apk|pdf|zip|rar|exe|dmg|msi|docx?|xlsx?)$/i.test(u)))].slice(0, 5);
}
function toUrl(raw) {
  try { return new URL(/^https?:\/\//i.test(raw) ? raw : 'https://' + raw); } catch { return null; }
}
function hostOf(raw) {
  const u = toUrl(raw);
  return u ? u.hostname.toLowerCase().replace(/^www\./, '') : '';
}
function isOfficialHost(host) {
  return OFFICIAL.some((d) => host === d || host.endsWith('.' + d));
}
function levenshtein(a, b) {
  const dp = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0]; dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return dp[b.length];
}
function lookalikeBrand(host) {
  if (!host || isOfficialHost(host)) return null;
  const labels = host.split('.');
  const core = labels.slice(0, -1).join('-').replace(/[^a-z0-9]/g, '');
  const normalized = core.replace(/0/g, 'o').replace(/1/g, 'l').replace(/rn/g, 'm').replace(/vv/g, 'w');
  for (const brand of BRANDS) {
    if (normalized.includes(brand) || (brand.length >= 5 && levenshtein(normalized, brand) <= 2)) return brand;
  }
  return null;
}

function detectInput(input) {
  const raw = String(input || '').trim();
  const urls = extractUrls(raw);
  const evm = raw.match(/0x[a-fA-F0-9]{40}/g) || [];
  const parsed = parseInput(raw);
  const words = raw.split(/\s+/).filter(Boolean).length;
  const hasChatSignals = /(seed|mnemonic|private\s*key|otp|pin|claim|airdrop|connect|sign|approve|transfer|profit|jamin|apk|admin|hadiah|giveaway|wallet|dompet)/i.test(raw);
  if (urls.length && words <= 4) return { kind: 'link', urls, evm, parsed };
  if (evm.length && words <= 3) return { kind: 'wallet', chain: 'EVM', address: evm[0], urls, parsed };
  if (words >= 4 || hasChatSignals) return { kind: 'chat', urls, evm, parsed };
  if (parsed.address) return { kind: 'token', urls, evm, parsed };
  if (urls.length) return { kind: 'link', urls, evm, parsed };
  return { kind: 'unknown', urls, evm, parsed };
}

function makeResult(kind, title, subtitle, checks, extra = {}) {
  const penalties = { bad: 34, warn: 16, unknown: 7, ok: 0 };
  let score = 92;
  for (const c of checks) score -= penalties[c.status] || 0;
  score = Math.max(2, Math.min(92, Math.round(score)));
  const bad = checks.filter((c) => c.status === 'bad').length;
  const warn = checks.filter((c) => c.status === 'warn').length;
  // Tanpa red flag pun tidak boleh hijau penuh: data eksternal belum dibaca.
  let verdict = bad || score < 45 ? 'bahaya' : warn || score < 75 ? 'waspada' : 'waspada';
  let label = verdict === 'bahaya' ? 'Bahaya — Jangan Sign Dulu' : score >= 75 ? 'Tidak Ada Red Flag Jelas — Tetap Verifikasi' : 'Waspada — Verifikasi Dulu';
  const known = checks.filter((c) => c.status !== 'unknown').length;
  return {
    kind, name: title, symbol: kind.toUpperCase(), address: extra.address || title,
    displayAddress: extra.displayAddress || extra.address || title,
    score, verdict, label, checks,
    summary: extra.summary || summaryFor(kind, bad, warn),
    nextSteps: extra.nextSteps || defaultSteps(kind, verdict),
    coverage: { availablePoints: Math.round((known / Math.max(1, checks.length)) * 100), totalPoints: 100,
      knownChecks: known, totalChecks: checks.length,
      missing: checks.filter((c) => c.status === 'unknown').map((c) => c.title),
      confidence: known >= 5 ? 'sedang' : 'rendah' },
    capped: verdict !== 'bahaya', limits: LIMITS, demo: false, source: 'bodyguard-rules',
    inputSource: extra.inputSource || kind, checkedAt: new Date().toISOString(),
    priceUsd: null, priceChange24hPct: null, holderCount: null, audit: null,
  };
}
function summaryFor(kind, bad, warn) {
  if (bad) return `Ditemukan ${bad} tanda bahaya kuat pada ${kind}. Berhenti dulu: jangan connect wallet, sign, claim, atau transfer dari arahan ini.`;
  if (warn) return `Ada ${warn} tanda yang perlu diverifikasi pada ${kind}. Jangan buru-buru sign/claim sebelum membuka kanal resminya sendiri.`;
  return `Tidak ada pola penipuan yang jelas pada ${kind}, tetapi pemeriksaan ini belum membaca reputasi tujuan. Tetap verifikasi lewat kanal resmi.`;
}
function defaultSteps(kind, verdict) {
  const steps = ['Buka layanan dari aplikasi/bookmark resmi yang kamu ketik sendiri, bukan dari link kiriman.'];
  if (verdict === 'bahaya') steps.unshift('Jangan connect wallet, sign, approve, claim, atau transfer.');
  steps.push('Kalau wallet meminta sign/approve, baca aset dan izin yang keluar; batalkan bila tidak paham.');
  steps.push('Jangan kirim seed phrase, private key, OTP, atau PIN ke siapa pun.');
  if (kind === 'chat') steps.push('Hubungi pengirim lewat kanal lama yang sudah kamu percaya untuk konfirmasi.');
  return steps;
}

function analyzeLink(raw, urls = extractUrls(raw)) {
  const first = urls[0] || raw;
  const url = toUrl(first);
  const host = hostOf(first);
  const checks = [];
  const add = (status, title, detail) => checks.push({ status, title, detail, points: null, max: null });
  if (!url || !host) {
    add('bad', 'Link tidak bisa dibaca', 'Format link rusak/tidak lengkap. Jangan klik dari chat; minta sumber resmi yang bisa diverifikasi.');
    return makeResult('link', 'Link tidak dikenal', first, checks, { address: first, displayAddress: first });
  }
  const official = isOfficialHost(host);
  const brand = lookalikeBrand(host);
  const tld = host.split('.').pop();
  const pathText = decodeURIComponent((url.pathname + ' ' + url.search).toLowerCase());
  if (official) add('ok', 'Domain resmi dikenali: ' + host, 'Domain cocok dengan daftar layanan resmi yang dikenal Cek Dulu. Tetap periksa transaksi yang diminta wallet.');
  else if (brand) add('bad', 'Domain mirip brand: ' + host, `Nama domain menyerupai “${brand}” tetapi bukan domain resminya. Ini pola umum situs claim/drainer palsu.`);
  else add('warn', 'Domain belum dikenal: ' + host, 'Domain ini tidak ada di daftar resmi Cek Dulu. Belum tentu jahat, tetapi jangan connect wallet sebelum verifikasi dari kanal resmi proyek.');
  if (url.protocol !== 'https:') add('bad', 'Tidak memakai HTTPS', 'Link memakai koneksi tidak terenkripsi. Jangan login/connect wallet dari link ini.');
  else add('ok', 'Memakai HTTPS', 'Koneksi terenkripsi, tetapi HTTPS saja tidak membuktikan situsnya resmi.');
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) add('bad', 'Alamat IP langsung', 'Situs wallet/claim resmi hampir tidak pernah memakai alamat IP mentah.');
  if (host.includes('xn--')) add('bad', 'Domain punycode/karakter mirip', 'Domain memakai encoding yang sering dipakai meniru huruf domain resmi.');
  if (SHORTENERS.has(host)) add('warn', 'Link dipendekkan', 'Tujuan asli disembunyikan shortener. Buka hanya setelah tahu domain akhirnya dari sumber resmi.');
  if (!official && RISKY_TLD.has(tld)) add('warn', 'Ekstensi domain rawan: .' + tld, 'Ekstensi ini sering dipakai kampanye claim palsu. Ini sinyal tambahan, bukan vonis tunggal.');
  if (/(claim|airdrop|reward|bonus|free|giveaway|presale|mint|connect|verify|validate|sync|recover|unlock)/.test(pathText)) {
    add(official ? 'warn' : 'bad', 'Jalur link berbau claim/connect', 'URL mengandung kata claim/airdrop/connect/verify. Situs palsu biasanya menekan korban untuk connect lalu sign drainer.');
  }
  if (url.username || url.password) add('bad', 'URL menyembunyikan tujuan', 'Ada kredensial di URL, trik untuk membuat domain asli terlihat seperti domain lain.');
  if ((host.match(/-/g) || []).length >= 3) add('warn', 'Domain penuh tanda hubung', 'Domain resmi biasanya ringkas; banyak tanda hubung sering dipakai meniru brand.');
  if (urls.length > 1) add('warn', urls.length + ' link dalam satu pesan', 'Banyak link membuat korban sulit memeriksa tujuan. Periksa satu per satu dari kanal resmi.');
  return makeResult('link', host, first, checks, { address: first, displayAddress: first, inputSource: 'link' });
}

const CHAT_RULES = [
  ['bad', /(seed phrase|mnemonic|frasa pemulihan|private key|kunci privat)/i, 'Meminta seed/private key', 'Tidak ada admin/support resmi yang butuh seed phrase atau private key. Memberikannya sama dengan menyerahkan seluruh wallet.'],
  ['bad', /\b(otp|kode verifikasi|pin)\b.{0,40}\b(kirim|sebut|masukkan|input|share|bagikan)\b|\b(kirim|sebut|masukkan|input|share|bagikan)\b.{0,40}\b(otp|kode verifikasi|pin)\b/i, 'Meminta OTP/PIN', 'OTP/PIN adalah kunci akun. Support resmi tidak akan memintanya lewat chat.'],
  ['bad', /(install|pasang|download|unduh).{0,35}\.apk|\.apk.{0,35}(install|pasang)/i, 'Disuruh install APK', 'APK dari chat adalah jalur umum malware pencuri OTP dan isi HP. Pakai Play Store/App Store resmi.'],
  ['bad', /(profit|untung|return|cuan).{0,30}(pasti|dijamin|garansi|tanpa risiko|fixed)|jamin.{0,20}(profit|untung|cuan)/i, 'Janji profit pasti', 'Investasi/trading tidak bisa menjamin profit. Janji pasti adalah ciri utama investasi bodong.'],
  ['warn', /(sekarang juga|buruan|cepat|terakhir|hangus|kedaluwarsa|expire|limited|slot terbatas|jangan sampai|hari ini saja)/i, 'Tekanan waktu', 'Penipu memakai urgensi supaya korban tidak sempat memeriksa. Berhenti dan verifikasi dengan tenang.'],
  ['warn', /(connect wallet|hubungkan wallet|sign|tanda tangan|approve|setujui transaksi|claim|klaim|airdrop|giveaway|hadiah)/i, 'Arahan connect/sign/claim', 'Connect saja belum tentu aman: langkah berikutnya bisa meminta sign/approve yang mengosongkan wallet.'],
  ['warn', /(transfer|kirim|deposit|top ?up|bayar).{0,35}(dulu|admin|biaya|fee|gas|unlock|aktivasi|verifikasi)/i, 'Minta transfer/biaya dulu', 'Minta biaya aktivasi/admin/unlock sebelum hadiah cair adalah pola penipuan klasik.'],
  ['warn', /(admin|support|official|resmi|tim).{0,30}(dm|chat|hubungi|kontak)|dm.{0,20}(admin|support)/i, 'Klaim admin/support lewat DM', 'Admin palsu mudah dibuat. Verifikasi akun dari website/komunitas resmi, bukan dari DM yang datang duluan.'],
  ['warn', /(double|gandakan|2x|10x|100x).{0,30}(sol|eth|usdt|btc|token|uang|crypto)/i, 'Janji menggandakan crypto', 'Skema penggandaan aset hampir selalu penipuan.'],
];
function analyzeChat(raw) {
  const checks = [];
  for (const [status, re, title, detail] of CHAT_RULES) {
    if (re.test(raw)) checks.push({ status, title, detail, points: null, max: null });
  }
  const urls = extractUrls(raw);
  if (urls.length) {
    const link = analyzeLink(raw, urls);
    const worst = link.checks.find((c) => c.status === 'bad') || link.checks.find((c) => c.status === 'warn');
    if (worst) checks.push({ ...worst, title: 'Link di chat: ' + worst.title });
    else checks.push({ status: 'ok', title: 'Link di chat memakai domain dikenal', detail: 'Domain link cocok daftar resmi, tetapi isi arahan chat tetap harus diperiksa.', points: null, max: null });
  }
  if (!checks.length) checks.push({ status: 'unknown', title: 'Tidak ada pola scam yang cocok', detail: 'Rule engine tidak menemukan kata kunci berbahaya. Konteks pengirim dan tujuan transfer tetap belum terverifikasi.', points: null, max: null });
  const title = checks.some((c) => c.status === 'bad') ? 'Chat berisiko tinggi' : 'Analisis chat';
  return makeResult('chat', title, raw.slice(0, 90), checks, { address: 'chat', displayAddress: raw.slice(0, 120), inputSource: 'chat' });
}

const fmtDateId = (iso) => iso ? new Date(iso).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' }) : null;

function walletHistoryChecks(add, history) {
  if (!history) {
    add('unknown', 'Riwayat transaksi belum terbaca', 'Sumber riwayat publik (RPC/indexer) tidak menjawab saat dicek. Buka explorer resmi untuk melihat transaksi lama wallet ini.');
    return;
  }
  const n = history.sampleCount;
  if (history.flaggedScam) add('bad', 'Ditandai scam oleh indexer', 'Blockscout menandai alamat ini sebagai scam. Jangan transfer/kirim aset ke sini.');
  if (history.isContract) add('warn', 'Ini alamat kontrak, bukan wallet biasa', 'Alamat terdaftar sebagai smart contract di Ethereum. Pastikan memang kontrak resmi yang kamu maksud.');
  if (n === 0) {
    add('warn', 'Belum ada transaksi tercatat', `Tidak ada transaksi ${history.chain} yang tercatat untuk alamat ini. Bisa wallet baru, salah chain, atau salah alamat — periksa lagi sebelum transfer besar.`);
    return;
  }
  add('ok', `${history.complete ? n : n + '+'} transaksi ${history.chain} tercatat`,
    `${history.complete ? 'Seluruh riwayat' : n + ' transaksi terakhir'} terbaca dari ${history.source.name}. Aktivitas pertama di sampel: ${fmtDateId(history.firstAt) || 'tidak diketahui'}, terakhir: ${fmtDateId(history.lastAt) || 'tidak diketahui'}.`);
  const lastMs = history.lastAt ? Date.now() - Date.parse(history.lastAt) : null;
  if (lastMs != null && lastMs > 180 * 864e5) add('warn', 'Lama tidak aktif', `Transaksi terakhir ${fmtDateId(history.lastAt)}. Wallet lama yang tiba-tiba aktif lagi patut diverifikasi pemiliknya.`);
  else if (lastMs != null && lastMs < 864e5) add('ok', 'Baru saja aktif', `Transaksi terakhir ${fmtDateId(history.lastAt)}. Aktif bukan bukti terpercaya, hanya tanda alamat ini dipakai.`);
  if (history.complete && history.firstAt && Date.now() - Date.parse(history.firstAt) < 7 * 864e5) {
    add('warn', 'Wallet sangat baru', `Transaksi pertama baru ${fmtDateId(history.firstAt)}. Akun penjual/admin yang walletnya baru dibuat adalah pola yang sering dipakai penipu.`);
  }
  if (history.failedCount > 0) add(history.failedCount / n > 0.3 ? 'warn' : 'ok',
    `${history.failedCount} dari ${n} transaksi gagal`,
    history.failedCount / n > 0.3 ? 'Proporsi transaksi gagal tinggi di sampel ini; bisa bot/spam atau interaksi kontrak bermasalah.' : 'Ada transaksi gagal, itu wajar di wallet aktif.');
}

function analyzeWallet(address, chain = 'Solana', account = null, history = null) {
  const checks = [];
  const add = (status, title, detail) => checks.push({ status, title, detail, points: null, max: null });
  const valid = chain === 'EVM' ? EVM.test(address) : isAddress(address);
  add(valid ? 'ok' : 'bad', valid ? `Format wallet ${chain} valid` : `Format wallet ${chain} tidak valid`,
    valid ? 'Alamat bisa dibaca sebagai alamat publik. Ini tidak membuktikan pemiliknya terpercaya.' : 'Alamat tidak sesuai format jaringan ini. Jangan transfer sebelum alamat diperiksa ulang.');
  if (/^0x0{40}$/i.test(address) || /^1{32,44}$/.test(address)) add('bad', 'Alamat burn/kosong', 'Aset yang dikirim ke alamat ini kemungkinan tidak bisa kembali.');
  if (account && account.exists === false) add('warn', 'Akun belum terlihat onchain', 'RPC tidak menemukan akun ini. Bisa wallet baru, salah jaringan, atau alamat token—periksa lagi sebelum transfer besar.');
  else if (account && account.exists) add('ok', 'Akun terlihat onchain', `Akun ditemukan di Solana${account.lamports != null ? ` dengan saldo ${(account.lamports / 1e9).toLocaleString('id-ID', { maximumFractionDigits: 4 })} SOL` : ''}. Saldo bukan bukti reputasi.`);
  walletHistoryChecks(add, history);
  if (history && history.balance != null) add('ok', `Saldo ${history.balance.toLocaleString('id-ID', { maximumFractionDigits: 4 })} ${history.balanceUnit}`,
    `Saldo ${history.chain} saat dicek. Saldo besar/kecil bukan bukti pemiliknya jujur.`);
  if (!history || history.sampleCount > 0) add('warn', 'Approval lama belum diperiksa', 'Wallet bisa terlihat biasa tetapi menyimpan approval berbahaya. Cek revoke approval dari layanan resmi jaringan terkait.');
  const result = makeResult('wallet', `Wallet ${history?.chain || chain}`, address, checks, { address, displayAddress: address, inputSource: 'wallet' });
  result.history = history;
  // Tanpa tanda bahaya nyata, wallet tidak boleh divonis "bahaya" hanya
  // karena banyak data kosong (mis. wallet baru yang masih kosong).
  if (result.verdict === 'bahaya' && !checks.some((c) => c.status === 'bad')) {
    result.verdict = 'waspada'; result.label = 'Waspada — Verifikasi Dulu';
  }
  return result;
}

function analyzeXAccount(username, history) {
  const checks = [];
  const add = (status, title, detail) => checks.push({ status, title, detail, points: null, max: null });
  if (!history) {
    add('unknown', 'Arsip riwayat nama tidak menjawab', 'memory.lol dan endpoint profil X tidak bisa dijangkau saat dicek. Coba lagi nanti; jangan simpulkan apa-apa dari kegagalan ini.');
  } else {
    if (history.profileExists === true) add('ok', 'Profil @' + username + ' ada', 'Endpoint embed resmi X mengonfirmasi profil ini ada. Itu tidak membuktikan akunnya asli/resmi.');
    else if (history.profileExists === false) add('bad', 'Profil @' + username + ' tidak ditemukan', 'X tidak menemukan profil ini. Kalau ada yang mengaku akun ini, kemungkinan username-nya beda satu huruf atau akunnya sudah berganti nama/dihapus.');
    else add('unknown', 'Keberadaan profil belum terkonfirmasi', 'Endpoint profil X tidak memberi jawaban pasti saat dicek.');
    if (!history.archiveFound) {
      add('unknown', 'Tidak ada catatan di arsip publik', 'memory.lol tidak punya catatan username ini. Akses publik arsip ini terbatas, jadi ini BUKAN bukti akun tidak pernah ganti nama.');
    } else if (history.changeCount === 0) {
      add('ok', 'Satu username tercatat di arsip', 'Arsip publik hanya mencatat username ini untuk akun tersebut. Cakupan arsip tidak lengkap, jadi tetap bukan jaminan tidak pernah ganti nama.');
    } else {
      const names = history.entries.map((e) => '@' + e.username).join(' → ');
      add(history.changeCount >= 5 ? 'bad' : history.changeCount >= 3 ? 'warn' : 'warn',
        `Minimal ${history.changeCount}× ganti username tercatat`,
        `Urutan yang teramati arsip: ${names}. Sering ganti nama adalah pola akun impersonasi/scam yang berganti identitas, walau bisa juga rebranding biasa. Verifikasi dari kanal resmi proyeknya.`);
    }
    if (history.otherAccounts > 0) add('warn', 'Username ini pernah dipakai akun lain',
      `Arsip mencatat ${history.otherAccounts} akun lain (ID berbeda) pernah memakai username @${username}. Tangkapan layar lama bisa berasal dari akun yang berbeda.`);
  }
  const result = makeResult('x-account', '@' + username, 'Akun X', checks,
    { address: '@' + username, displayAddress: 'x.com/' + username, inputSource: 'x-account' });
  result.symbol = 'X';
  if (result.verdict === 'bahaya' && !checks.some((c) => c.status === 'bad')) result.verdict = 'waspada';
  result.label = history?.changeCount >= 5 ? 'Sering Ganti Nama — Verifikasi Identitas'
    : history?.archiveFound ? 'Riwayat Nama Terbaca — Tetap Verifikasi'
    : 'Riwayat Nama Tidak Tercatat — Verifikasi Identitas';
  result.history = history;
  result.summary = history?.archiveFound
    ? `Arsip publik mencatat minimal ${history.changeCount}× ganti username untuk akun ini (${history.usernameCount} username teramati). Jumlah sebenarnya bisa lebih banyak karena cakupan arsip terbatas.`
    : 'Arsip publik tidak punya catatan riwayat nama akun ini — itu bukan bukti akun tidak pernah ganti nama. Verifikasi identitas dari kanal resmi.';
  result.nextSteps = [
    'Cocokkan username huruf per huruf dengan yang tercantum di website/komunitas resmi proyek.',
    'Akun admin/support resmi tidak akan DM duluan meminta connect wallet, sign, atau transfer.',
    'Jangan percaya tangkapan layar profil lama; username bisa berpindah ke akun lain.',
  ];
  return result;
}

function analyzeBodyguard(input) {
  const raw = String(input || '').trim().slice(0, 2000);
  const detected = detectInput(raw);
  if (detected.kind === 'link') return analyzeLink(raw, detected.urls);
  if (detected.kind === 'chat') return analyzeChat(raw);
  if (detected.kind === 'wallet') return analyzeWallet(detected.address, detected.chain);
  return null;
}

module.exports = { analyzeBodyguard, analyzeLink, analyzeChat, analyzeWallet, analyzeXAccount, detectInput, extractUrls, isOfficialHost, LIMITS };
