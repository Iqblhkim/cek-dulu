'use strict';
/**
 * Skor keamanan "Cek Dulu" — hitungan kami sendiri dari data CoinGecko,
 * BUKAN field resmi CoinGecko. Skor 0-100, makin tinggi makin relatif aman.
 *
 * Komponen (maks 100):
 *  - Likuiditas pool teratas      25
 *  - Umur pool                     15
 *  - Mint authority sudah dilepas  15
 *  - Freeze authority dilepas      10
 *  - Konsentrasi 10 holder teratas 15
 *  - Tekanan jual 1 jam terakhir   10
 *  - GT Score CoinGecko            10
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
  'Skor tidak memeriksa likuiditas terkunci, wash trading, atau reputasi tim. Hijau artinya lolos saringan awal, bukan jaminan untung atau aman.',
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
    const pts = band(d.liquidityUsd, [[500000, 25], [100000, 20], [25000, 14], [5000, 8], [1000, 4]]);
    add(25, pts, pts >= 20 ? 'ok' : pts >= 8 ? 'warn' : 'bad',
      'Likuiditas pool: ' + fmtUsd(d.liquidityUsd),
      pts >= 20 ? 'Pool cukup dalam, harga tidak gampang digoyang satu orang.'
        : pts >= 8 ? 'Pool agak tipis. Beli/jual agak besar bisa menggerakkan harga jauh.'
        : 'Pool sangat tipis. Harga gampang dimainkan, dan keluar bisa susah.');
  } else add(25, null, 'unknown', 'Likuiditas pool', 'Data pool tidak tersedia dari CoinGecko.');

  // 2) Umur pool
  if (d.poolAgeDays != null) {
    const pts = band(d.poolAgeDays, [[180, 15], [30, 12], [7, 8], [1, 4]]);
    add(15, pts, pts >= 12 ? 'ok' : pts >= 4 ? 'warn' : 'bad',
      'Umur pool: ' + fmtAge(d.poolAgeDays),
      pts >= 12 ? 'Pool terlikuidnya sudah cukup lama bertahan, bukan pool yang baru lahir kemarin.'
        : pts >= 4 ? 'Pool terlikuidnya masih tergolong baru. Catatan: ini umur pool, bukan umur token — token lama pun bisa punya pool baru.'
        : 'Pool terlikuidnya baru lahir. Untuk token baru ini fase paling rawan rug pull; untuk token lama, cek apakah ini sekadar pool baru.');
  } else add(15, null, 'unknown', 'Umur pool', 'Tanggal pool dibuat tidak tersedia.');

  // 3) Mint authority
  if (d.mintAuthorityActive != null) {
    add(15, d.mintAuthorityActive ? 0 : 15, d.mintAuthorityActive ? 'bad' : 'ok',
      d.mintAuthorityActive ? 'Mint authority MASIH AKTIF' : 'Mint authority sudah dilepas',
      d.mintAuthorityActive
        ? 'Pembuatnya masih bisa mencetak token baru kapan saja. Supply bisa membengkak dan harga hancur.'
        : 'Supply tidak bisa dicetak lagi oleh pembuatnya.');
  } else add(15, null, 'unknown', 'Mint authority', 'Belum terkonfirmasi dari data CoinGecko.');

  // 4) Freeze authority
  if (d.freezeAuthorityActive != null) {
    add(10, d.freezeAuthorityActive ? 0 : 10, d.freezeAuthorityActive ? 'bad' : 'ok',
      d.freezeAuthorityActive ? 'Freeze authority MASIH AKTIF' : 'Freeze authority sudah dilepas',
      d.freezeAuthorityActive
        ? 'Token di wallet kamu bisa dibekukan sepihak, jadi tidak bisa dijual.'
        : 'Tidak ada yang bisa membekukan token di wallet kamu.');
  } else add(10, null, 'unknown', 'Freeze authority', 'Belum terkonfirmasi dari data CoinGecko.');

  // 5) Konsentrasi holder
  if (d.top10HolderPct != null) {
    const p = d.top10HolderPct;
    const pts = p <= 20 ? 15 : p <= 35 ? 11 : p <= 50 ? 7 : p <= 70 ? 3 : 0;
    add(15, pts, pts >= 11 ? 'ok' : pts >= 3 ? 'warn' : 'bad',
      '10 wallet teratas pegang ' + p.toFixed(1).replace('.', ',') + '% supply',
      (pts >= 11 ? 'Kepemilikan cukup menyebar, tidak dikuasai segelintir wallet.'
        : pts >= 3 ? 'Agak terkonsentrasi. Kalau wallet besar jual, harga bisa jatuh dalam.'
        : 'Dikuasai segelintir wallet. Satu kali mereka jual, harga bisa ambruk.')
      + (d.top10ExcludesLp ? ' Wallet berlabel LP tidak dihitung.' : ' Angka ini bisa termasuk wallet pool/bursa.'));
  } else add(15, null, 'unknown', 'Konsentrasi holder', 'Data holder teratas tidak tersedia.');

  // 6) Tekanan jual 1 jam
  if (d.sellSharePct1h != null) {
    const p = d.sellSharePct1h;
    const pts = p <= 45 ? 10 : p <= 55 ? 7 : p <= 65 ? 4 : p <= 75 ? 2 : 0;
    add(10, pts, pts >= 7 ? 'ok' : pts >= 2 ? 'warn' : 'bad',
      'Tekanan jual 1 jam: ' + Math.round(p) + '% transaksi adalah jual',
      pts >= 7 ? 'Pembeli dan penjual relatif seimbang.'
        : pts >= 2 ? 'Penjual mulai dominan. Hati-hati mengejar harga.'
        : 'Hampir semua orang sedang jual. Jangan jadi yang terakhir memegang.');
  } else add(10, null, 'unknown', 'Tekanan jual 1 jam', 'Data transaksi terakhir tidak tersedia.');

  // 7) GT Score
  if (d.gtScore != null) {
    const pts = Math.round(Math.max(0, Math.min(100, d.gtScore)) / 10);
    add(10, pts, pts >= 7 ? 'ok' : pts >= 4 ? 'warn' : 'bad',
      'GT Score CoinGecko: ' + Math.round(d.gtScore) + '/100',
      'Skor kepercayaan pool dari CoinGecko (likuiditas, volume, aktivitas).');
  } else add(10, null, 'unknown', 'GT Score CoinGecko', 'Tidak tersedia untuk token ini.');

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

  let verdict = score >= 70 ? 'aman' : score >= 45 ? 'waspada' : 'bahaya';
  let label = verdict === 'aman' ? 'Relatif Aman'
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
