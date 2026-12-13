'use strict';
const assert = require('assert');
const { parseXInput, normalizeSolanaHistory, normalizeEvmHistory, normalizeXHistory, weiToEth } = require('../lib/history');
const { analyzeWallet, analyzeXAccount } = require('../lib/bodyguard');
const { checkInput } = require('../lib/handler');
let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok', name); };

// Deteksi akun X
t('@username terdeteksi', () => assert.equal(parseXInput('@Zaka0912'), 'Zaka0912'));
t('link x.com terdeteksi', () => assert.equal(parseXInput('https://x.com/Zaka0912'), 'Zaka0912'));
t('link status mengekstrak username', () => assert.equal(parseXInput('https://x.com/Venomz0_/status/2131804513229037642'), 'Venomz0_'));
t('halaman sistem bukan akun', () => assert.equal(parseXInput('https://x.com/home'), null));
t('kalimat chat bukan akun X', () => assert.equal(parseXInput('cek akun @Zaka0912 dong bang tolong'), null));
t('email bukan akun X', () => assert.equal(parseXInput('halo@gmail.com'), null));

// Normalisasi riwayat nama X (fixture bentuk respons memory.lol)
const archive = { accounts: [{ id_str: '123', screen_names: {
  nama_lama: ['2020-11-10'], nama_tengah: ['2021-01-31', '2021-02-23'], nama_baru: ['2021-04-27', '2026-07-15'],
} }] };
t('riwayat nama: urutan + jumlah ganti', () => {
  const h = normalizeXHistory('nama_baru', archive, true, '2026-12-13T00:00:00Z');
  assert.equal(h.archiveFound, true);
  assert.equal(h.changeCount, 2);
  assert.equal(h.entries[0].username, 'nama_lama');
  assert.equal(h.entries[2].current, true);
});
t('arsip kosong = tidak ada catatan, bukan vonis bersih', () => {
  const h = normalizeXHistory('siapa', { accounts: [] }, true, '2026-12-13T00:00:00Z');
  assert.equal(h.archiveFound, false);
  const r = analyzeXAccount('siapa', h);
  assert(r.checks.some((c) => c.status === 'unknown' && /BUKAN bukti/.test(c.detail)));
});
t('sering ganti nama = peringatan impersonasi', () => {
  const many = { accounts: [{ id_str: '9', screen_names: { a1: ['2020-01-01'], a2: ['2020-02-01'], a3: ['2020-03-01'], a4: ['2020-04-01'] } }] };
  const r = analyzeXAccount('a4', normalizeXHistory('a4', many, true, '2026-12-13T00:00:00Z'));
  assert(r.checks.some((c) => c.status === 'warn' && /ganti username/.test(c.title)));
  assert.equal(r.kind, 'x-account');
});
t('username dipakai akun lain terdeteksi', () => {
  const reused = { accounts: [
    { id_str: '1', screen_names: { target: ['2019-01-01', '2020-01-01'] } },
    { id_str: '2', screen_names: { target: ['2024-01-01', '2026-01-01'], lain: ['2023-01-01'] } },
  ] };
  const h = normalizeXHistory('target', reused, true, '2026-12-13T00:00:00Z');
  assert.equal(h.otherAccounts, 1);
  assert.equal(h.accountId, '2'); // yang terakhir memakai username
});

// Riwayat wallet Solana
t('solana: sampel lengkap + gagal dihitung', () => {
  const sigs = [
    { signature: 'sigB'.padEnd(44, 'x'), blockTime: 1797000000, err: null, slot: 2, memo: null },
    { signature: 'sigA'.padEnd(44, 'y'), blockTime: 1796000000, err: { InstructionError: [] }, slot: 1, memo: 'halo' },
  ];
  const h = normalizeSolanaHistory('addr', sigs, 1500000000, '2026-12-13T00:00:00Z');
  assert.equal(h.complete, true);
  assert.equal(h.failedCount, 1);
  assert.equal(h.balance, 1.5);
  assert(h.firstAt < h.lastAt);
  const r = analyzeWallet('11111111111111111111111111111111', 'Solana', null, h);
  assert(r.checks.some((c) => /transaksi Solana tercatat/.test(c.title)));
  assert.equal(r.history.sampleCount, 2);
});
t('solana: tanpa transaksi = peringatan wallet baru/salah chain', () => {
  const h = normalizeSolanaHistory('addr', [], 0, '2026-12-13T00:00:00Z');
  const r = analyzeWallet('11111111111111111111111111111111', 'Solana', null, h);
  assert(r.checks.some((c) => c.status === 'warn' && /Belum ada transaksi/.test(c.title)));
});

// Riwayat wallet EVM
t('evm: arah + nilai + flag scam', () => {
  const me = '0x1111111111111111111111111111111111111111';
  const page = { items: [
    { hash: '0xabc', timestamp: '2026-12-12T00:00:00Z', status: 'ok', value: '500000000000000000',
      from: { hash: me }, to: { hash: '0x2222222222222222222222222222222222222222' }, method: 'transfer' },
    { hash: '0xdef', timestamp: '2026-12-11T00:00:00Z', status: 'error', value: '0',
      from: { hash: '0x3333333333333333333333333333333333333333' }, to: { hash: me }, method: '0x12345678' },
  ], next_page_params: { block_number: 1 } };
  const h = normalizeEvmHistory(me, { coin_balance: '2000000000000000000', is_contract: false, is_scam: true }, page, '2026-12-13T00:00:00Z');
  assert.equal(h.complete, false);
  assert.equal(h.items[0].direction, 'keluar');
  assert.equal(h.items[0].valueEth, 0.5);
  assert.equal(h.items[1].direction, 'masuk');
  assert.equal(h.balance, 2);
  const r = analyzeWallet(me, 'EVM', null, h);
  assert(r.checks.some((c) => c.status === 'bad' && /scam/.test(c.title)));
});
t('weiToEth aman untuk nilai besar', () => assert.equal(weiToEth('123456789000000000000'), 123.456789));

// Handler dengan fetcher suntikan (tanpa jaringan)
(async () => {
  const rx = await checkInput('@nama_baru', {
    fetchXHistory: async (u) => normalizeXHistory(u, archive, true, '2026-12-13T00:00:00Z'),
  });
  assert.equal(rx.status, 200); assert.equal(rx.body.kind, 'x-account');
  assert.equal(rx.body.history.changeCount, 2); n++; console.log('ok handler akun X');

  const me = '0x1111111111111111111111111111111111111111';
  const rw = await checkInput(me, {
    fetchEvmHistory: async (a) => normalizeEvmHistory(a, { coin_balance: '0' }, { items: [] }, '2026-12-13T00:00:00Z'),
  });
  assert.equal(rw.body.kind, 'wallet');
  assert(rw.body.checks.some((c) => /Belum ada transaksi/.test(c.title)));
  n++; console.log('ok handler wallet EVM + riwayat');

  const rf = await checkInput('@siapa', { fetchXHistory: async () => null });
  assert(rf.body.checks.some((c) => c.status === 'unknown'));
  n++; console.log('ok handler X sumber gagal = unknown jujur');

  console.log(`\n${n} tes history lolos`);
})().catch((e) => { console.error(e); process.exit(1); });
