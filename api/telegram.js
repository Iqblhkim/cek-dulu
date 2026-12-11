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
 * Daftarkan webhook sekali setelah deploy (lihat docs/TELEGRAM-BOT.md).
 */
const { handleUpdate } = require('../lib/telegram');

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

async function tg(token, method, payload) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 10000);
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
      signal: ctrl.signal,
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

module.exports = async (req, res) => {
  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'POST saja (webhook Telegram).' });
  }
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (secret && req.headers['x-telegram-bot-api-secret-token'] !== secret) {
    return res.status(401).json({ ok: false, error: 'secret tidak cocok' });
  }
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) {
    return res.status(503).json({ ok: false, error: 'Bot belum dikonfigurasi (TELEGRAM_BOT_TOKEN belum terpasang di server).' });
  }

  // Vercel mem-parse JSON otomatis; jaga-jaga bila body masih string.
  let update = req.body;
  if (typeof update === 'string') {
    try { update = JSON.parse(update); } catch { update = null; }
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
