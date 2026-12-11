'use strict';
/**
 * Skor keamanan "Cek Dulu" — hitungan kami sendiri dari data CoinGecko,
 * BUKAN field resmi CoinGecko. Skor 0-100, makin tinggi makin relatif aman.
 *
 * Komponen (maks 100):
 *  - Likuiditas pool teratas       20
 *  - Umur pool                     10
 *  - Mint authority sudah dilepas  12
 *  - Freeze authority dilepas       8
 *  - Konsentrasi 10 holder teratas 12
 *  - Tekanan jual 1 jam terakhir    8
 *  - GT Score CoinGecko             5
 *  - LP terkunci/terbakar (RugCheck) 15
 *  - Metadata tidak bisa diubah     5
 *  - Ekstensi Token-2022 aman       5
 * Komponen yang datanya tidak tersedia dikeluarkan dari penyebut,
 * lalu skor diskalakan ke 100. Tidak ada data yang dikarang.
 *
 * Batas skor (sengaja dibuat eksplisit, bukan disembunyikan):
 *  - Skor diskalakan dari data yang ADA. Satu komponen sempurna bisa jadi
 *    100 — karena itu vonis "aman" dilarang bila data < 60/100 poin, dan
 *    cakupan data (coverage) selalu dilaporkan ke UI.
 *  - Umur pool = umur pool terlikuid saat ini, BUKAN umur token. Token lama
 *    (SOL, USDC) bisa punya pool baru dan kena potong di sini.
 *  - Konsentrasi holder mengecualikan wallet berlabel LP bila CoinGecko
 *    melabelinya, tapi wallet bursa/treasury tanpa label tetap terhitung.
 *  - Stablecoin (USDC/USDT) memang mempertahankan mint/freeze authority
 *    untuk kepatuhan — vonis kuning di sana adalah batas model, bukan
 *    tanda stablecoin-nya penipuan.
 *  - Skor tidak melihat: kontrak honeypot di luar authority, wash trading,
 *    likuiditas terkunci/tidak, atau siapa timnya. Hijau = lolos saringan
 *    awal, bukan jaminan aman.
 */

const LIMITS = [
  'Umur yang dihitung adalah umur pool terlikuid saat ini, bukan umur tokennya. Token lama bisa punya pool baru.',
  '10 wallet teratas bisa berisi wallet bursa atau treasury proyek, bukan hanya "whale" berbahaya. Wallet berlabel LP dikecualikan bila terlabeli.',
  'Stablecoin seperti USDC memang mempertahankan mint/freeze authority — vonis kuning di sana adalah batas model skor ini.',
  'LP terkunci/terbakar dan metadata berasal dari laporan publik RugCheck; program/ekstensi token dari Solana RPC publik. Keduanya bisa terlambat atau tidak mencakup semua pool/locker.',
  'Skor tidak memeriksa wash trading, insider/bundler, atau reputasi tim. Hijau artinya lolos saringan awal, bukan jaminan untung atau aman.',
];

function band(value, steps) {
  for (const [min, pts] of steps) if (value >= min) return pts;
  return 0;
}

function fmtUsd(n) {
  if (n == null || !isFinite(n)) return 'tidak diketahui';
  const dec = (v, d) => v.toFixed(d).replace('.', ',');
  if (n >= 1e9) return '$' + dec(n / 1e9, 2) + ' miliar';
  if (n >= 1e6) return '$' + dec(n / 1e6, 2) + ' juta';
  if (n >= 1e3) return '$' + dec(n / 1e3, 1) + ' ribu';
  return '$' + Math.round(n).toLocaleString('id-ID');
}

function fmtAge(days) {
  if (days == null || !isFinite(days)) return 'tidak diketahui';
  if (days < 1) return Math.max(1, Math.round(days * 24)) + ' jam';
  if (days < 30) return Math.round(days) + ' hari';
  if (days < 365) return Math.round(days / 30) + ' bulan';
  return (days / 365).toFixed(1).replace('.', ',') + ' tahun';
}

/**
 * @param {object} d data ternormalisasi:
 *  { liquidityUsd, poolAgeDays, mintAuthorityActive (bool|null),
 *    freezeAuthorityActive (bool|null), top10HolderPct, sellSharePct1h, gtScore }
 * @returns {{score:number, verdict:string, label:string, checks:Array}}
 */
function scoreToken(d) {
  const checks = [];
  let earned = 0, available = 0;
  const add = (max, pts, status, title, detail) => {
    if (pts != null) { earned += pts; available += max; }
    checks.push({ title, detail, status, points: pts, max });
  };

  // 1) Likuiditas
  if (d.liquidityUsd != null) {
    const pts = band(d.liquidityUsd, [[500000, 20], [100000, 16], [25000, 11], [5000, 6], [1000, 3]]);
    add(20, pts, pts >= 16 ? 'ok' : pts >= 6 ? 'warn' : 'bad',
      'Likuiditas pool: ' + fmtUsd(d.liquidityUsd),
      pts >= 16 ? 'Pool cukup dalam, harga tidak gampang digoyang satu orang.'
        : pts >= 6 ? 'Pool agak tipis. Beli/jual agak besar bisa menggerakkan harga jauh.'
        : 'Pool sangat tipis. Harga gampang dimainkan, dan keluar bisa susah.');
  } else add(20, null, 'unknown', 'Likuiditas pool', 'Data pool tidak tersedia dari CoinGecko.');

  // 2) Umur pool
  if (d.poolAgeDays != null) {
    const pts = band(d.poolAgeDays, [[180, 10], [30, 8], [7, 5], [1, 3]]);
    add(10, pts, pts >= 8 ? 'ok' : pts >= 3 ? 'warn' : 'bad',
      'Umur pool: ' + fmtAge(d.poolAgeDays),
      pts >= 8 ? 'Pool terlikuidnya sudah cukup lama bertahan, bukan pool yang baru lahir kemarin.'
        : pts >= 3 ? 'Pool terlikuidnya masih tergolong baru. Catatan: ini umur pool, bukan umur token — token lama pun bisa punya pool baru.'
        : 'Pool terlikuidnya baru lahir. Untuk token baru ini fase paling rawan rug pull; untuk token lama, cek apakah ini sekadar pool baru.');
  } else add(10, null, 'unknown', 'Umur pool', 'Tanggal pool dibuat tidak tersedia.');

  // 3) Mint authority
  if (d.mintAuthorityActive != null) {
    add(12, d.mintAuthorityActive ? 0 : 12, d.mintAuthorityActive ? 'bad' : 'ok',
      d.mintAuthorityActive ? 'Mint authority MASIH AKTIF' : 'Mint authority sudah dilepas',
      d.mintAuthorityActive
        ? 'Pembuatnya masih bisa mencetak token baru kapan saja. Supply bisa membengkak dan harga hancur.'
        : 'Supply tidak bisa dicetak lagi oleh pembuatnya.');
  } else add(12, null, 'unknown', 'Mint authority', 'Belum terkonfirmasi dari data CoinGecko.');

  // 4) Freeze authority
  if (d.freezeAuthorityActive != null) {
    add(8, d.freezeAuthorityActive ? 0 : 8, d.freezeAuthorityActive ? 'bad' : 'ok',
      d.freezeAuthorityActive ? 'Freeze authority MASIH AKTIF' : 'Freeze authority sudah dilepas',
      d.freezeAuthorityActive
        ? 'Token di wallet kamu bisa dibekukan sepihak, jadi tidak bisa dijual.'
        : 'Tidak ada yang bisa membekukan token di wallet kamu.');
  } else add(8, null, 'unknown', 'Freeze authority', 'Belum terkonfirmasi dari data CoinGecko.');

  // 5) Konsentrasi holder
  if (d.top10HolderPct != null) {
    const p = d.top10HolderPct;
    const pts = p <= 20 ? 12 : p <= 35 ? 9 : p <= 50 ? 6 : p <= 70 ? 2 : 0;
    add(12, pts, pts >= 9 ? 'ok' : pts >= 2 ? 'warn' : 'bad',
      '10 wallet teratas pegang ' + p.toFixed(1).replace('.', ',') + '% supply',
      (pts >= 9 ? 'Kepemilikan cukup menyebar, tidak dikuasai segelintir wallet.'
        : pts >= 2 ? 'Agak terkonsentrasi. Kalau wallet besar jual, harga bisa jatuh dalam.'
        : 'Dikuasai segelintir wallet. Satu kali mereka jual, harga bisa ambruk.')
      + (d.top10ExcludesLp ? ' Wallet berlabel LP tidak dihitung.' : ' Angka ini bisa termasuk wallet pool/bursa.'));
  } else add(12, null, 'unknown', 'Konsentrasi holder', 'Data holder teratas tidak tersedia.');

  // 6) Tekanan jual 1 jam
  if (d.sellSharePct1h != null) {
    const p = d.sellSharePct1h;
    const pts = p <= 45 ? 8 : p <= 55 ? 6 : p <= 65 ? 3 : p <= 75 ? 1 : 0;
    add(8, pts, pts >= 6 ? 'ok' : pts >= 1 ? 'warn' : 'bad',
      'Tekanan jual 1 jam: ' + Math.round(p) + '% transaksi adalah jual',
      pts >= 6 ? 'Pembeli dan penjual relatif seimbang.'
        : pts >= 1 ? 'Penjual mulai dominan. Hati-hati mengejar harga.'
        : 'Hampir semua orang sedang jual. Jangan jadi yang terakhir memegang.');
  } else add(8, null, 'unknown', 'Tekanan jual 1 jam', 'Data transaksi terakhir tidak tersedia.');

  // 7) GT Score
  if (d.gtScore != null) {
    const pts = Math.round(Math.max(0, Math.min(100, d.gtScore)) / 20);
    add(5, pts, pts >= 4 ? 'ok' : pts >= 2 ? 'warn' : 'bad',
      'GT Score CoinGecko: ' + Math.round(d.gtScore) + '/100',
      'Skor kepercayaan pool dari CoinGecko (likuiditas, volume, aktivitas).');
  } else add(5, null, 'unknown', 'GT Score CoinGecko', 'Tidak tersedia untuk token ini.');

  // 8) LP terkunci/terbakar (laporan publik RugCheck)
  if (d.lpLockedPct != null) {
    const p = d.lpLockedPct;
    const pts = p >= 80 ? 15 : p >= 50 ? 11 : p >= 25 ? 7 : p > 0 ? 3 : 0;
    const lockNote = d.lockers && d.lockers.length
      ? ' ' + d.lockers.length + ' locker terdeteksi' +
        (d.lockers.some((l) => l.unlockDate)
          ? ', unlock terdekat ' + d.lockers.filter((l) => l.unlockDate).sort((a,b)=>a.unlockDate<b.unlockDate?-1:1)[0].unlockDate.slice(0,10) + '.'
          : '.')
      : '';
    add(15, pts, pts >= 11 ? 'ok' : pts >= 3 ? 'warn' : 'bad',
      'LP terkunci/terbakar: ' + p.toFixed(1).replace('.', ',') + '%',
      (pts >= 11 ? 'Sebagian besar likuiditas tidak bisa ditarik sepihak oleh pembuatnya.'
        : pts >= 3 ? 'Baru sebagian likuiditas yang terkunci. Sisanya masih bisa ditarik.'
        : 'Likuiditas tidak terkunci. Pembuatnya bisa menarik pool dan harga bisa nol.')
      + lockNote + ' Sumber: RugCheck.');
  } else add(15, null, 'unknown', 'LP terkunci/terbakar', 'RugCheck tidak menemukan market/locker untuk token ini, jadi tidak dinilai.');

  // 9) Metadata mutable
  if (d.metadataMutable != null) {
    add(5, d.metadataMutable ? 1 : 5, d.metadataMutable ? 'warn' : 'ok',
      d.metadataMutable ? 'Metadata MASIH BISA DIUBAH' : 'Metadata tidak bisa diubah',
      d.metadataMutable
        ? 'Nama, simbol, dan gambar token masih bisa diganti pemilik update authority. Waspada token meniru identitas token lain.'
        : 'Nama, simbol, dan gambar token sudah terkunci.');
  } else add(5, null, 'unknown', 'Metadata token', 'Status metadata tidak tersedia dari data publik.');

  // 10) Program token / ekstensi Token-2022 (Solana RPC publik)
  if (d.isToken2022 != null) {
    if (!d.isToken2022) {
      add(5, 5, 'ok', 'Program SPL klasik',
        'Bukan Token-2022, jadi tidak ada transfer fee/hook/permanent delegate tersembunyi di level program.');
    } else {
      const e = d.extensions || {};
      const risks = [];
      let pts = 4;
      if (e.nonTransferable) { pts = 0; risks.push('token tidak bisa ditransfer (non-transferable)'); }
      if (e.transferFeeBps != null && e.transferFeeBps > 0) {
        risks.push('transfer fee ' + (e.transferFeeBps / 100).toFixed(2).replace('.', ',') + '%');
        pts = Math.min(pts, e.transferFeeBps >= 500 ? 0 : 2);
      }
      if (e.transferHookProgram) { risks.push('transfer hook aktif (program bisa menolak transfer)'); pts = Math.min(pts, 1); }
      if (e.permanentDelegate) { risks.push('permanent delegate (pihak tertentu bisa memindahkan/membakar token)'); pts = Math.min(pts, 2); }
      if (e.defaultFrozen) { risks.push('akun baru default dibekukan'); pts = Math.min(pts, 1); }
      if (e.mintCloseAuthority) { risks.push('mint close authority aktif'); pts = Math.min(pts, 3); }
      add(5, pts, pts >= 4 ? 'ok' : pts >= 2 ? 'warn' : 'bad',
        risks.length ? 'Token-2022 dengan ekstensi berisiko' : 'Token-2022 tanpa ekstensi berbahaya',
        risks.length
          ? 'Ekstensi terdeteksi: ' + risks.join('; ') + '. Stablecoin teregulasi memang memakai sebagian ekstensi ini untuk kepatuhan — konteks tetap penting.'
          : 'Token-2022, tapi tidak ada transfer fee, hook, atau permanent delegate yang aktif.');
    }
  } else add(5, null, 'unknown', 'Program token / Token-2022', 'Solana RPC publik tidak merespons, jadi ekstensi tidak dinilai.');

  const score = available > 0 ? Math.round((earned / available) * 100) : 0;

  // Cakupan data: berapa poin pemeriksaan yang benar-benar punya data.
  // Skor diskalakan dari yang ada, jadi vonis hijau menuntut data cukup —
  // token yang cuma diketahui likuiditasnya tidak boleh disebut aman.
  const missing = checks.filter((c) => c.status === 'unknown').map((c) => c.title);
  const coverage = {
    availablePoints: available,
    totalPoints: 100,
    knownChecks: checks.length - missing.length,
    totalChecks: checks.length,
    missing,
    confidence: available >= 85 ? 'tinggi' : available >= 60 ? 'sedang' : 'rendah',
  };

  let verdict = d.rugged ? 'bahaya' : score >= 70 ? 'aman' : score >= 45 ? 'waspada' : 'bahaya';
  let label = d.rugged ? 'Bahaya — Ditandai Rugged' : verdict === 'aman' ? 'Relatif Aman'
    : verdict === 'waspada' ? 'Waspada, Cek Lagi' : 'Bahaya, Hindari Dulu';
  let capped = false;
  if (verdict === 'aman' && available < 60) {
    verdict = 'waspada';
    capped = true;
    label = available < 40 ? 'Data Terbatas — Waspada Dulu' : 'Waspada — Data Belum Lengkap';
  }

  return { score, verdict, label, checks, coverage, capped, limits: LIMITS };
}

module.exports = { scoreToken, fmtUsd, fmtAge, LIMITS };
