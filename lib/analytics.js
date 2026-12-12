'use strict';
/* Analytics ringan & privasi-aman: hanya menghitung jumlah event per hari
   (WIB), tanpa IP, tanpa cookie, tanpa isi pesan/data pribadi.
   Counter in-memory per instance serverless (best-effort): reset saat
   cold start dan tidak digabung antar-instance. Setiap event juga dicatat
   sebagai satu baris log terstruktur "ANALYTICS {...}" agar bisa dibaca
   dari Vercel Runtime Logs. Untuk angka visitor yang akurat & persisten,
   aktifkan Vercel Web Analytics di dashboard (script sudah terpasang). */
const counts = new Map(); // "YYYY-MM-DD|event" -> n
const startedAt = new Date().toISOString();
function dayWib(d = new Date()) {
  return new Date(d.getTime() + 7 * 3600e3).toISOString().slice(0, 10);
}
const ALLOWED = new Set(['pageview', 'check', 'bot_message', 'bot_check']);
function count(event) {
  if (!ALLOWED.has(event)) return false;
  const key = dayWib() + '|' + event;
  if (counts.size > 200) counts.clear();
  counts.set(key, (counts.get(key) || 0) + 1);
  try { console.log('ANALYTICS ' + JSON.stringify({ day: dayWib(), event })); } catch {}
  return true;
}
function snapshot() {
  const today = dayWib();
  const out = {};
  for (const [k, v] of counts) {
    const [day, event] = k.split('|');
    if (day === today) out[event] = v;
  }
  return { day: today, tz: 'Asia/Jakarta', since: startedAt, counts: out,
    note: 'Counter in-memory per instance; reset saat cold start. Angka persisten: Vercel Web Analytics.' };
}
module.exports = { count, snapshot, dayWib };
