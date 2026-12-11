# Bot Telegram Cek Dulu

User kirim mint / link token ke bot → bot balas vonis 🟢🟡🔴 + skor +
alasan utama + tombol **Audit Penuh** (Cek Dulu) dan **Radar Launch**.
Perintah: `/cek <alamat/link>`, `/radar`, `/help`. Di grup pakai `/cek`
(bot diam untuk obrolan biasa).

## Langkah user (sekali saja, ±2 menit)

1. Buka Telegram → cari **@BotFather** → kirim `/newbot`.
2. Isi nama bot, mis. `Cek Dulu`, lalu username berakhiran `bot`,
   mis. `CekDuluBot` (kalau diambil, coba `CekDuluSolBot`).
3. BotFather membalas **token**. ⚠️ Token itu rahasia:
   **jangan kirim ke chat mana pun, jangan screenshot.**
4. Buka Vercel → project **cek-dulu** → Settings → Environment Variables →
   tambah `TELEGRAM_BOT_TOKEN` = token dari BotFather (Production) → Save.
   (Opsional tapi disarankan: tambah juga `TELEGRAM_WEBHOOK_SECRET` =
   teks acak buatan sendiri, mis. 20+ karakter acak.)
5. Kabari Novi "token sudah dipasang" — Novi yang deploy + daftarkan
   webhook-nya. Selesai, bot langsung bisa dipakai.

## Yang dilakukan Novi setelah token terpasang

Deploy, lalu daftarkan webhook lewat self-register endpoint (server
memakai token dari env untuk `setWebhook` ke URL tetapnya sendiri;
token tidak pernah dikirim/ditampilkan di luar Vercel):

```
curl -X POST https://cek-dulu-two.vercel.app/api/telegram \
  -H 'content-type: application/json' -d '{"setup":true}'
# -> {"ok":true,"setup":true,"webhook":"https://cek-dulu-two.vercel.app/api/telegram"}
```

Endpoint setup hanya bisa mendaftarkan URL tetap itu (tidak bisa
diarahkan ke alamat lain) dan di-rate-limit per IP. Bila
`TELEGRAM_WEBHOOK_SECRET` terpasang, server sekalian mendaftarkannya
sebagai `secret_token`.

Lalu tes: kirim mint token ke bot, pastikan vonis + tombol muncul.

## Opsional: auto-cek link di grup

Secara default bot hanya merespons `/cek` di grup. Kalau mau bot otomatis
mengecek setiap link/alamat token yang lewat di grup:

1. Di @BotFather: `/setprivacy` → pilih bot → **Disable**.
2. Di Vercel env: `TELEGRAM_GROUP_AUTO=1` → redeploy.
3. Masukkan bot ke grup. Bot tetap diam untuk obrolan tanpa alamat token.

## Keamanan

- Token hanya di env Vercel; tidak ada di repo/chat/log.
- Webhook menolak request bila `TELEGRAM_WEBHOOK_SECRET` terpasang dan
  header secret tidak cocok.
- Rate limit 10 cek/menit per chat.
- Bot tidak pernah meminta seed phrase/private key, tidak bisa
  memindahkan dana siapa pun — hanya membaca data publik.
- Kalau token bocor: @BotFather → `/revoke` → pasang token baru di Vercel.
