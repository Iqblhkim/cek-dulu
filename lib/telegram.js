'use strict';
/**
 * Bot Telegram Cek Dulu — logika murni, tanpa dependency.
 *
 * Alur: user kirim mint / link token (DexScreener, Jupiter, pump.fun,
 * Birdeye, Solscan) atau teks chat yang mengandung alamat -> bot balas
 * vonis + skor + alasan utama + tombol Audit Penuh (Cek Dulu) dan
 * Radar Launch.
 *
 * Token bot TIDAK ada di kode: hanya env TELEGRAM_BOT_TOKEN di Vercel.
 * File ini tidak pernah membaca/menampilkan token; pengiriman pesan
 * dilakukan api/telegram.js.
 */
const { checkInput } = require('./handler');
const { parseInput } = require('./parse');
const { detectInput } = require('./bodyguard');
const { parseXInput } = require('./history');

const SITE = process.env.CEK_DULU_URL || 'https://cek-dulu-two.vercel.app';
const RADAR = process.env.RADAR_URL || 'https://radar-launch.vercel.app';

const EMOJI = { aman: '🟢', waspada: '🟡', bahaya: '🔴' };
const MARK = { ok: '✅', warn: '⚠️', bad: '⛔', unknown: '❔' };

const esc = (s) => String(s ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const HELP = [
  '🛡️ <b>Cek Dulu AI Wallet Bodyguard</b> — cek sebelum sign.',
  '',
  'Kirim salah satu ini, langsung kubalas vonisnya:',
  '• Contract address (mint) token',
  '• Wallet Solana/EVM — sekalian riwayat transaksinya',
  '• @username X — riwayat ganti nama dari arsip publik',
  '• Link DexScreener / Jupiter / pump.fun / Birdeye / Solscan',
  '• Teks pesan grup yang mengandung alamat token',
  '',
  'Perintah: /cek &lt;alamat/link&gt; · /radar · /help',
  '',
  'Vonis hijau/kuning/merah dari 10 pemeriksaan: likuiditas, umur pool,',
  'mint &amp; freeze authority, konsentrasi holder, tekanan jual, GT Score,',
  'LP terkunci/terbakar, metadata, dan ekstensi Token-2022.',
  '',
  '⚠️ Bukan nasihat keuangan. Hijau = lolos saringan awal, bukan jaminan aman.',
  'Bot ini tidak pernah meminta seed phrase / private key.',
].join('\n');

/** Format hasil checkInput jadi pesan Telegram (HTML) + tombol link. */
function formatVerdict(body) {
  const emoji = EMOJI[body.verdict] || '⚪';
  const cov = body.coverage
    ? ` · data ${body.coverage.knownChecks}/${body.coverage.totalChecks} pemeriksaan (keyakinan ${body.coverage.confidence})`
    : '';
  const lines = [
    `${emoji} <b>${esc(body.name)} (${esc(body.symbol)})</b>`,
    `<b>${esc(body.label)} — skor ${body.score}/100</b>${cov}`,
  ];
  if (body.demo) lines.push('🧪 <i>Mode demo: data contoh, bukan data asli.</i>');

  // Alasan utama: yang buruk/peringatan dulu, maks 5 baris.
  const checks = Array.isArray(body.checks) ? body.checks : [];
  const rank = { bad: 0, warn: 1, unknown: 2, ok: 3 };
  const reasons = [...checks]
    .sort((a, b) => (rank[a.status] ?? 2) - (rank[b.status] ?? 2))
    .slice(0, 5);
  if (reasons.length) {
    lines.push('');
    for (const c of reasons) lines.push(`${MARK[c.status] || '•'} ${esc(c.title)}`);
  }
  const okCount = checks.filter((c) => c.status === 'ok').length;
  if (okCount) lines.push(`✅ ${okCount} pemeriksaan lain lolos — detailnya di audit penuh.`);

  const h = body.history;
  if (h && h.type === 'wallet') {
    lines.push('', h.sampleCount
      ? `🧾 Riwayat ${esc(h.chain)}: ${h.complete ? h.sampleCount + ' transaksi total' : h.sampleCount + ' transaksi terakhir'}, terakhir ${esc((h.lastAt || '').slice(0, 10) || 'tidak diketahui')}.`
      : `🧾 Riwayat ${esc(h.chain)}: belum ada transaksi tercatat.`);
  }
  if (h && h.type === 'x-account') {
    lines.push('', h.archiveFound
      ? `🧾 Arsip publik mencatat minimal ${h.changeCount}× ganti username: ${h.entries.map((e) => '@' + esc(e.username)).join(' → ')}`
      : '🧾 Arsip publik tidak punya catatan riwayat nama akun ini (bukan bukti tidak pernah ganti nama).');
  }
  if (body.summary) lines.push('', esc(body.summary));
  if (body.nextSteps?.length) lines.push('', '<b>Langkah aman:</b>', ...body.nextSteps.slice(0,3).map((x,i)=>`${i+1}. ${esc(x)}`));
  lines.push('', `${!body.kind || body.kind === 'token' ? 'Mint' : 'Objek'}: <code>${esc(body.displayAddress || body.address)}</code>`);
  lines.push('⚠️ Bukan nasihat keuangan. Risiko dulu, FOMO belakangan.');

  return {
    text: lines.join('\n'),
    reply_markup: {
      inline_keyboard: [[
        { text: '🛡️ Audit Penuh', url: !body.kind || body.kind === 'token' ? `${SITE}/?q=${encodeURIComponent(body.address)}` : SITE },
        { text: '📡 Radar Launch', url: `${RADAR}/?token=${encodeURIComponent(body.address)}` },
      ]],
    },
  };
}

function radarMessage() {
  return {
    text: '📡 <b>Radar Launch</b> — token Solana yang baru launching, ' +
      'dengan skor risiko, chart, dan transaksi buy/sell.\n' +
      'Risiko dulu, FOMO belakangan.',
    reply_markup: { inline_keyboard: [[{ text: '📡 Buka Radar Launch', url: RADAR }]] },
  };
}

/**
 * Tangani satu update Telegram.
 * @param {object} update payload webhook Telegram
 * @param {object} [deps] { checkInput, groupAuto } untuk tes mock
 * @returns {Promise<null|{chatId:number|string, text:string, reply_markup?:object, replyTo?:number}>}
 *   null = diam saja (bukan pesan untuk bot).
 */
async function handleUpdate(update, deps = {}) {
  const check = deps.checkInput || checkInput;
  const groupAuto = deps.groupAuto ?? process.env.TELEGRAM_GROUP_AUTO === '1';
  const msg = update && update.message;
  if (!msg || !msg.chat || typeof msg.text !== 'string') return null;
  if (msg.from && msg.from.is_bot) return null;

  const chatId = msg.chat.id;
  const isGroup = msg.chat.type === 'group' || msg.chat.type === 'supergroup';
  const text = msg.text.trim().slice(0, 2000);
  const reply = (out) => ({ chatId, replyTo: msg.message_id, ...out });

  // Perintah: /start, /help, /radar, /cek <input> (boleh /cek@NamaBot).
  const cmd = text.match(/^\/(start|help|radar|cek)(?:@\w+)?(?:\s+([\s\S]+))?$/i);
  if (cmd) {
    const name = cmd[1].toLowerCase();
    if (name === 'start' || name === 'help') return reply({ text: HELP });
    if (name === 'radar') return reply(radarMessage());
    if (!cmd[2]) {
      return reply({ text: 'Kirim begini: <code>/cek &lt;alamat mint atau link token&gt;</code>\nAtau tempel saja alamat/link-nya langsung.' });
    }
    return reply(await verdictFor(cmd[2], check));
  }
  if (text.startsWith('/')) return isGroup ? null : reply({ text: HELP });

  // Pesan biasa: di grup bot diam kecuali mode auto-check diaktifkan
  // (TELEGRAM_GROUP_AUTO=1 + privacy mode dimatikan di BotFather),
  // supaya bot tidak menyambar semua obrolan grup.
  const parsed = parseInput(text);
  const detected = detectInput(text);
  if (isGroup && !groupAuto) return null;
  if (!parsed.address && detected.kind === 'unknown' && !parseXInput(text)) {
    if (isGroup) return null;
    return reply({
      text: 'Input belum dikenali.\nTempel token, link, wallet, @username X, atau chat mencurigakan.\n\n' + HELP,
    });
  }
  return reply(await verdictFor(text, check));
}

async function verdictFor(input, check) {
  let result;
  try {
    result = await check(input);
  } catch {
    return { text: '⚠️ Lagi gagal mengambil data. Coba lagi sebentar lagi ya.' };
  }
  if (!result || result.status !== 200) {
    const err = result && result.body && result.body.error;
    return { text: '⚠️ ' + esc(err || 'Token tidak bisa dicek. Coba alamat/link lain.') };
  }
  return formatVerdict(result.body);
}

module.exports = { handleUpdate, formatVerdict, radarMessage, HELP, esc };
