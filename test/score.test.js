'use strict';
const assert = require('assert');
const { scoreToken } = require('../lib/score');
const { EXAMPLES } = require('../lib/mock');

// Tiga contoh demo harus jatuh di tiga vonis berbeda.
const verdicts = EXAMPLES.map((e) => scoreToken(e).verdict);
assert.deepStrictEqual(verdicts, ['aman', 'waspada', 'bahaya'], 'vonis contoh: ' + verdicts);
for (const e of EXAMPLES) {
  const r = scoreToken(e);
  assert.ok(r.score >= 0 && r.score <= 100, 'skor dalam 0-100');
  assert.strictEqual(r.checks.length, 10, 'sepuluh pemeriksaan');
  console.log(e.symbol, r.score, r.label);
}

// Data hilang tidak dikarang: komponen unknown dikeluarkan dari penyebut,
// TAPI vonis hijau dilarang bila data terlalu sedikit (skor 100 dari satu
// komponen tidak boleh disebut aman).
const partial = scoreToken({ liquidityUsd: 900000, poolAgeDays: null, mintAuthorityActive: null,
  freezeAuthorityActive: null, top10HolderPct: null, sellSharePct1h: null, gtScore: null });
assert.strictEqual(partial.score, 100, 'satu komponen sempurna diskalakan ke 100');
assert.strictEqual(partial.verdict, 'waspada', 'data terbatas tidak boleh vonis aman');
assert.strictEqual(partial.capped, true);
assert.strictEqual(partial.coverage.availablePoints, 20);
assert.strictEqual(partial.coverage.knownChecks, 1);
assert.strictEqual(partial.coverage.missing.length, 9);
assert.strictEqual(partial.coverage.confidence, 'rendah');
assert.ok(partial.checks.some((c) => c.status === 'unknown'));
assert.ok(Array.isArray(partial.limits) && partial.limits.length >= 3, 'batas skor dilaporkan');

// Data lengkap: cakupan penuh, tidak di-cap.
const full = scoreToken(EXAMPLES[0]);
assert.strictEqual(full.coverage.availablePoints, 100);
assert.strictEqual(full.coverage.confidence, 'tinggi');
assert.strictEqual(full.capped, false);

// Token rug klasik harus merah.
const rug = scoreToken({ liquidityUsd: 800, poolAgeDays: 0.05, mintAuthorityActive: true,
  freezeAuthorityActive: true, top10HolderPct: 85, sellSharePct1h: 90, gtScore: 5 });
assert.strictEqual(rug.verdict, 'bahaya');
assert.ok(rug.score < 20, 'skor rug rendah: ' + rug.score);

console.log('Semua tes lulus.');


// LP/metadata/Token-2022: rug dengan LP tidak terkunci + fee 10% harus kena.
const rug2 = scoreToken({ ...EXAMPLES[2] });
assert.ok(rug2.checks.some((c) => c.title.includes('LP terkunci') && c.status === 'bad'));
assert.ok(rug2.checks.some((c) => c.title.includes('Metadata') && c.status === 'warn'));
assert.ok(rug2.checks.some((c) => c.title.includes('Token-2022') && c.status === 'bad'));
// Ditandai rugged = vonis bahaya walau skor lain bagus.
assert.strictEqual(scoreToken({ ...EXAMPLES[0], rugged: true }).verdict, 'bahaya');
// Token-2022 bersih tidak dihukum seperti yang berisiko.
const clean2022 = scoreToken({ ...EXAMPLES[0], isToken2022: true,
  extensions: { names: [], transferFeeBps: 0, transferHookProgram: null, permanentDelegate: null,
    nonTransferable: false, defaultFrozen: false, mintCloseAuthority: null } });
assert.ok(clean2022.checks.some((c) => c.title.includes('Token-2022') && c.status === 'ok'));
console.log('Tes LP/metadata/Token-2022 lulus.');
