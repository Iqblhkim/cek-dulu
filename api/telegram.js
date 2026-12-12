'use strict';
/**
 * Webhook bot Telegram Cek Dulu (Vercel serverless).
 *
 * Env yang dibutuhkan (Vercel > Settings > Environment Variables):
 *  - TELEGRAM_BOT_TOKEN   (wajib; dari @BotFather, JANGAN commit/chat)
 *  - TELEGRAM_WEBHOOK_SECRET (opsional tapi disarankan; nilai acak buatan
 *    sendiri, sama dengan secret_token saat setWebhook)
 *  - TELEGRAM_GROUP_AUTO=1 (opsional; bot auto-cek link token di grup,
 *    perlu /setprivacy Disable di BotFather)
 *
 * Daftarkan webhook sekali setelah deploy: POST {"setup":true} ke endpoint
 * ini. Server memakai env token untuk setWebhook ke URL tetap di bawah,
 * jadi token tidak pernah perlu dikirim/ditampilkan di luar Vercel.
 */
const { handleUpdate } = require('../lib/telegram');
const analytics = require('../lib/analytics');

const WEBHOOK_URL = 'https://cek-dulu-two.vercel.app/api/telegram';

// Rate limit per chat: 10 pesan/menit (per instance, best-effort).
const hits = new Map();
function chatLimited(chatId) {
  const now = Date.now();
  const arr = (hits.get(chatId) || []).filter((t) => now - t < 60000);
  arr.push(now);
  if (hits.size > 5000) hits.clear();
  hits.set(chatId, arr);
  return arr.length > 10;
}

// Rate limit setup per IP: endpoint setup publik tapi hanya bisa
// mendaftarkan URL tetap yang sama (idempoten); batasi spam ke Telegram.
const setupHits = new Map();
function setupLimited(ip) {
  const now = Date.now();
  const arr = (setupHits.get(ip) || []).filter((t) => now - t < 60000);
  arr.push(now);
  if (setupHits.size > 5000) setupHits.clear();
  setupHits.set(ip, arr);
  return arr.length > 5;
}

async function tgJson(token, method, payload) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 10000);
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
      signal: ctrl.signal,
    });
    const body = await res.json().catch(() => null);
    return body && typeof body === 'object' ? body : { ok: res.ok };
  } catch {
    return { ok: false };
  } finally {
    clearTimeout(timer);
  }
}

async function tg(token, method, payload) {
  return (await tgJson(token, method, payload)).ok === true;
}

module.exports = async (req, res) => {
  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'POST saja (webhook Telegram).' });
  }
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  const token = process.env.TELEGRAM_BOT_TOKEN;

  // Vercel mem-parse JSON otomatis; jaga-jaga bila body masih string.
  let update = req.body;
  if (typeof update === 'string') {
    try { update = JSON.parse(update); } catch { update = null; }
  }

  // Self-register webhook: POST {"setup":true}. URL tujuan TETAP (tidak
  // bisa diarahkan pemanggil), token hanya dari env dan tidak pernah
  // masuk respons. Bila secret terpasang, sekalian didaftarkan sebagai
  // secret_token supaya update Telegram berikutnya lolos verifikasi.
  if (update && update.setup === true) {
    if (!token) {
      return res.status(503).json({ ok: false, error: 'Bot belum dikonfigurasi (TELEGRAM_BOT_TOKEN belum terpasang di server).' });
    }
    const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim()
      || (req.socket && req.socket.remoteAddress) || 'unknown';
    if (setupLimited(ip)) {
      return res.status(429).json({ ok: false, error: 'Terlalu sering, coba lagi sebentar lagi.' });
    }
    const result = await tgJson(token, 'setWebhook', {
      url: WEBHOOK_URL,
      allowed_updates: ['message'],
      ...(secret ? { secret_token: secret } : {}),
    });
    if (result.ok !== true) {
      return res.status(502).json({ ok: false, error: 'setWebhook gagal di sisi Telegram.' });
    }
    return res.status(200).json({ ok: true, setup: true, webhook: WEBHOOK_URL });
  }

  if (secret && req.headers['x-telegram-bot-api-secret-token'] !== secret) {
    return res.status(401).json({ ok: false, error: 'secret tidak cocok' });
  }
  if (!token) {
    return res.status(503).json({ ok: false, error: 'Bot belum dikonfigurasi (TELEGRAM_BOT_TOKEN belum terpasang di server).' });
  }
  const chatId = update && update.message && update.message.chat && update.message.chat.id;

  // Selalu balas 200 ke Telegram supaya update tidak dikirim ulang
  // berkali-kali; kegagalan kirim pesan dicatat lewat status internal saja.
  try {
    if (chatId != null && chatLimited(chatId)) {
      await tg(token, 'sendMessage', {
        chat_id: chatId,
        text: '⏳ Pelan-pelan ya, maks 10 cek per menit. Tunggu sebentar lalu coba lagi.',
      });
      return res.status(200).json({ ok: true, limited: true });
    }
    if (chatId != null) {
      // Indikator "mengetik…" selagi data diambil (best-effort).
      tg(token, 'sendChatAction', { chat_id: chatId, action: 'typing' }).catch(() => {});
    }
    // Hitung penggunaan bot per hari (tanpa menyimpan isi pesan/chat id).
    if (chatId != null) {
      analytics.count('bot_message');
      const txt = String((update.message && update.message.text) || '');
      if (/^\/cek\b/.test(txt) || /[1-9A-HJ-NP-Za-km-z]{32,44}/.test(txt)) analytics.count('bot_check');
    }
    const out = await handleUpdate(update);
    if (out) {
      await tg(token, 'sendMessage', {
        chat_id: out.chatId,
        text: out.text,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
        ...(out.replyTo ? { reply_to_message_id: out.replyTo } : {}),
        ...(out.reply_markup ? { reply_markup: out.reply_markup } : {}),
      });
    }
    return res.status(200).json({ ok: true });
  } catch {
    return res.status(200).json({ ok: true });
  }
};
