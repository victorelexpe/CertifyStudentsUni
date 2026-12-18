'use strict';
// Requiere la red en marcha (npm run fabric:up). Se ejecuta con: npm run test:fabric
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes, randomUUID } = require('node:crypto');
const { createFabricLedger } = require('../src/services/fabricLedger');
const { loadConfig } = require('../src/config');

const { fabric } = loadConfig({
  MONGODB_URI: 'no-se-usa', SESSION_SECRET: 'x'.repeat(32), AUTH_MODE: 'demo', LEDGER_MODE: 'fabric',
  FABRIC_CRYPTO_PATH: '.fabric/fabric-samples/test-network/organizations/peerOrganizations/org1.example.com',
});

test('emitir, consultar y revocar en una red Fabric real', async () => {
  const ledger = await createFabricLedger(fabric);
  after(() => ledger.close());
  const id = randomUUID();
  const hash = randomBytes(32).toString('hex');

  assert.equal(await ledger.read(id), null);
  const { txId } = await ledger.issue(id, hash);
  assert.match(txId, /^[0-9a-f]{64}$/);
  const entry = await ledger.read(id);
  assert.equal(entry.hash, hash);
  assert.equal(entry.status, 'ISSUED');
  await assert.rejects(ledger.issue(id, hash));
  await ledger.revoke(id);
  assert.equal((await ledger.read(id)).status, 'REVOKED');
});
