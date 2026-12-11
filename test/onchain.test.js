'use strict';
const assert = require('assert');
const { normalizeAudit, parseExtensions } = require('../lib/onchain');
const T22 = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';
const rpc = { result: { context: { slot: 123 }, value: { owner: T22, data: { parsed: { info: {
  mintAuthority: null, freezeAuthority: 'FreezeAuth1111111111111111111111111111111',
  extensions: [
    { extension: 'transferFeeConfig', state: { newerTransferFee: { transferFeeBasisPoints: 250 },
      olderTransferFee: { transferFeeBasisPoints: 100 }, transferFeeConfigAuthority: 'FeeAuth' } },
    { extension: 'tokenMetadata', state: { updateAuthority: 'MetaAuth' } },
  ] } } } } } };
const rug = { totalMarketLiquidity: 50000, markets: [{}],
  lockers: { a: { type: 'jupiter_locker', unlockDate: 1893456000, usdcLocked: 1000, uri: 'https://example.com' } },
  tokenMeta: { mutable: true, updateAuthority: 'MetaAuth' }, rugged: false,
  risks: [{ name: 'Mutable metadata', level: 'warn', value: '' }] };
const a = normalizeAudit('Mint111', rpc, rug, { lpLockedPct: 87.5 }, '2026-12-11T00:00:00Z');
assert.strictEqual(a.isToken2022, true);
assert.strictEqual(a.rpcMintAuthority, false);
assert.strictEqual(a.rpcFreezeAuthority, true);
assert.strictEqual(a.extensions.transferFeeBps, 250);
assert.strictEqual(a.lpLockedPct, 87.5);
assert.strictEqual(a.metadataMutable, true);
assert.strictEqual(a.lockers[0].unlockDate, '2030-01-01T00:00:00.000Z');
assert.strictEqual(a.sources.length, 2);
// Tanpa market: LP 0% tidak boleh jadi vonis — harus unknown/null.
const b = normalizeAudit('Mint111', null, { totalMarketLiquidity: 0, markets: [], lockers: {} },
  { lpLockedPct: 0 }, '2026-12-11T00:00:00Z');
assert.strictEqual(b.lpLockedPct, null);
assert.strictEqual(b.isToken2022, null);
assert.deepStrictEqual(parseExtensions(null).names, []);
console.log('Tes audit onchain lulus.');
