'use strict';
/* Tes bot Telegram dengan mock checkInput — tanpa token, tanpa jaringan. */
const assert = require('assert');
const { handleUpdate, formatVerdict } = require('../lib/telegram');
const telegramEndpoint = require('../api/telegram');

const MINT = '7JzJtTcUwwaWChZ1FUSGqdjKiFRnPbz8fBr5yrGSpump';
const fakeBody = {
  address: MINT, name: 'bob <script>', symbol: 'bob', score: 73,
  verdict: 'aman', label: 'Relatif Aman', demo: false,
  coverage: { knownChecks: 10, totalChecks: 10, confidence: 'tinggi' },
  checks: [
    { title: 'Likuiditas pool: $20,7 ribu', status: 'warn', points: 6, max: 20 },
    { title: 'Mint authority sudah dilepas', status: 'ok', points: 12, max: 12 },
    { title: 'LP terkunci/terbakar: 100,0%', status: 'ok', points: 15, max: 15 },
    { title: 'Metadata MASIH BISA DIUBAH', status: 'warn', points: 1, max: 5 },
  ],
};
const okCheck = async () => ({ status: 200, body: fakeBody });
const errCheck = async () => ({ status: 404, body: { error: 'Token tidak ditemukan.' } });
const boomCheck = async () => { throw new Error('upstream mati'); };

const upd = (text, type = 'private') => ({
  message: { message_id: 7, text, chat: { id: 123, type }, from: { id: 1, is_bot: false } },
});

(async () => {
  let n = 0;
  const t = (name, fn) => { fn(); n++; console.log('ok -', name); };

  // formatVerdict: skor, alasan warn dulu, escape HTML, tombol audit+radar
  const v = formatVerdict(fakeBody);
  t('verdict memuat skor & label', () => {
    assert(v.text.includes('73/100') && v.text.includes('Relatif Aman'));
    assert(v.text.includes('10/10 pemeriksaan'));
  });
  t('nama token di-escape (anti HTML injection)', () => {
    assert(!v.text.includes('<script>') && v.text.includes('&lt;script&gt;'));
  });
  t('alasan peringatan tampil sebelum yang lolos', () => {
    assert(v.text.indexOf('Likuiditas') < v.text.indexOf('Mint authority'));
  });
  t('tombol Audit Penuh + Radar dengan mint', () => {
    const btns = v.reply_markup.inline_keyboard[0];
    assert(btns[0].url.includes('cek-dulu-two.vercel.app/?q=' + MINT));
    assert(btns[1].url.includes('radar-launch.vercel.app/?token=' + MINT));
  });

  // /start & /help & /radar
  for (const cmd of ['/start', '/help']) {
    const out = await handleUpdate(upd(cmd), { checkInput: okCheck });
    t(cmd + ' membalas bantuan', () => assert(out.text.includes('Cek Dulu') && out.chatId === 123));
  }
  const radar = await handleUpdate(upd('/radar'), { checkInput: okCheck });
  t('/radar membalas tombol Radar', () =>
    assert(radar.reply_markup.inline_keyboard[0][0].url.includes('radar-launch')));

  // Mint mentah, link, dan /cek
  for (const input of [MINT, 'https://pump.fun/coin/' + MINT, '/cek ' + MINT, '/cek@CekDuluBot ' + MINT]) {
    const out = await handleUpdate(upd(input), { checkInput: okCheck });
    t('cek via: ' + input.slice(0, 32), () => assert(out.text.includes('73/100') && out.replyTo === 7));
  }

  // /cek tanpa argumen
  const bare = await handleUpdate(upd('/cek'), { checkInput: okCheck });
  t('/cek kosong minta alamat', () => assert(bare.text.includes('/cek')));

  // Teks tanpa alamat di chat pribadi -> bantuan; di grup -> diam
  const junk = await handleUpdate(upd('halo bang'), { checkInput: okCheck });
  t('teks acak pribadi dibalas bantuan', () => assert(junk.text.includes('Input belum dikenali')));
  assert.strictEqual(await handleUpdate(upd('halo bang', 'supergroup'), { checkInput: okCheck }), null);
  n++; console.log('ok - teks acak di grup: bot diam');

  // Grup: /cek jalan; link token hanya bila groupAuto
  const g1 = await handleUpdate(upd('/cek ' + MINT, 'supergroup'), { checkInput: okCheck });
  t('/cek di grup jalan', () => assert(g1.text.includes('73/100')));
  assert.strictEqual(await handleUpdate(upd(MINT, 'supergroup'), { checkInput: okCheck }), null);
  n++; console.log('ok - mint polos di grup tanpa auto: diam');
  const g2 = await handleUpdate(upd('gas ' + MINT, 'supergroup'), { checkInput: okCheck, groupAuto: true });
  t('mint di grup dengan auto: dicek', () => assert(g2.text.includes('73/100')));

  // Error dari handler & upstream mati -> pesan jujur, bukan crash
  const e1 = await handleUpdate(upd(MINT), { checkInput: errCheck });
  t('token tidak ditemukan diteruskan jujur', () => assert(e1.text.includes('tidak ditemukan')));
  const e2 = await handleUpdate(upd(MINT), { checkInput: boomCheck });
  t('upstream mati tidak crash', () => assert(e2.text.includes('gagal mengambil data')));

  // Update bukan pesan / dari bot -> diam
  assert.strictEqual(await handleUpdate({}, { checkInput: okCheck }), null);
  assert.strictEqual(await handleUpdate(
    { message: { text: MINT, chat: { id: 1, type: 'private' }, from: { is_bot: true } } },
    { checkInput: okCheck }), null);
  n += 2; console.log('ok - update kosong & pesan bot lain: diam');

  // Self-register webhook: POST {setup:true} -> setWebhook URL tetap,
  // token dari env saja, tidak muncul di respons.
  {
    const prevToken = process.env.TELEGRAM_BOT_TOKEN;
    const prevSecret = process.env.TELEGRAM_WEBHOOK_SECRET;
    const prevFetch = global.fetch;
    process.env.TELEGRAM_BOT_TOKEN = 'TEST_TOKEN_NOT_REAL';
    process.env.TELEGRAM_WEBHOOK_SECRET = 'test-webhook-secret';
    const calls = [];
    let tgOk = true;
    global.fetch = async (url, opts) => {
      calls.push({ url, payload: JSON.parse(opts.body) });
      return { ok: tgOk, json: async () => ({ ok: tgOk, result: tgOk }) };
    };
    const call = async (body, headers = {}) => {
      const out = {};
      const res = {
        status(code) { out.code = code; return this; },
        json(b) { out.body = b; return this; },
      };
      await telegramEndpoint({ method: 'POST', headers, body }, res);
      return out;
    };
    try {
      const setup = await call({ setup: true }, { 'x-forwarded-for': '192.0.2.1' });
      t('setup: balas ok + webhook tetap, tanpa token', () => {
        assert.strictEqual(setup.code, 200);
        assert.strictEqual(setup.body.ok, true);
        assert.strictEqual(setup.body.webhook, 'https://cek-dulu-two.vercel.app/api/telegram');
        assert(!JSON.stringify(setup.body).includes('TEST_TOKEN_NOT_REAL'));
      });
      t('setup: setWebhook pakai URL tetap + secret_token dari env', () => {
        assert.strictEqual(calls.length, 1);
        assert(calls[0].url.endsWith('/setWebhook'));
        assert.strictEqual(calls[0].payload.url, 'https://cek-dulu-two.vercel.app/api/telegram');
        assert.strictEqual(calls[0].payload.secret_token, 'test-webhook-secret');
        assert.deepStrictEqual(calls[0].payload.allowed_updates, ['message']);
      });
      tgOk = false;
      const gagal = await call({ setup: true }, { 'x-forwarded-for': '192.0.2.2' });
      t('setup: Telegram gagal -> 502 tanpa token', () => {
        assert.strictEqual(gagal.code, 502);
        assert(!JSON.stringify(gagal.body).includes('TEST_TOKEN_NOT_REAL'));
      });
      const before = calls.length;
      const noSecret = await call(upd('/start'), { 'x-forwarded-for': '192.0.2.3' });
      t('update biasa tanpa header secret tetap ditolak 401', () => {
        assert.strictEqual(noSecret.code, 401);
        assert.strictEqual(calls.length, before);
      });
    } finally {
      global.fetch = prevFetch;
      if (prevToken === undefined) delete process.env.TELEGRAM_BOT_TOKEN;
      else process.env.TELEGRAM_BOT_TOKEN = prevToken;
      if (prevSecret === undefined) delete process.env.TELEGRAM_WEBHOOK_SECRET;
      else process.env.TELEGRAM_WEBHOOK_SECRET = prevSecret;
    }
  }

  console.log(`\n${n}/${n} tes telegram lolos`);
})().catch((e) => { console.error(e); process.exit(1); });
