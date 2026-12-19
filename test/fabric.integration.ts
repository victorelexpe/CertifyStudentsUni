// Requiere la red en marcha (npm run fabric:up). Se ejecuta con: npm run test:fabric
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { createFabricLedger } from '../src/services/fabricLedger.ts';
import { loadConfig } from '../src/config.ts';
import type { Ledger, LedgerRecord } from '../src/types.ts';

const { fabric } = loadConfig({
  MONGODB_URI: 'no-se-usa', AUTH_MODE: 'demo', LEDGER_MODE: 'fabric',
  FABRIC_CRYPTO_PATH: '.fabric/fabric-samples/test-network/organizations/peerOrganizations/org1.example.com',
  FABRIC_RECTORATE_CRYPTO_PATH: '.fabric/fabric-samples/test-network/organizations/peerOrganizations/org2.example.com',
});

let ledger: Ledger;
before(async () => { ledger = await createFabricLedger(fabric); });
after(() => ledger.close());

test('emitir, consultar y revocar en una red Fabric real', async () => {
  const id = randomUUID();
  const hash = randomBytes(32).toString('hex');

  assert.equal(await ledger.read(id), null);
  const { txId } = await ledger.issue(id, hash);
  assert.match(txId, /^[0-9a-f]{64}$/);
  const entry = (await ledger.read(id))!;
  assert.equal(entry.hash, hash);
  assert.equal(entry.status, 'ISSUED');
  await assert.rejects(ledger.issue(id, hash));
  await ledger.revoke(id);
  assert.equal((await ledger.read(id))!.status, 'REVOKED');
});

test('la escuela propone y el rectorado firma con otra identidad', async () => {
  const [id, other, direct] = [randomUUID(), randomUUID(), randomUUID()];
  const hash = randomBytes(32).toString('hex');
  await Promise.all([ledger.propose(id, hash), ledger.propose(other, hash), ledger.issue(direct, hash)]);
  assert.equal((await ledger.read(id))!.status, 'PROPOSED');
  await assert.rejects(ledger.revoke(id));
  await assert.rejects(ledger.approve(id, 'b'.repeat(64)));
  await Promise.all([ledger.approve(id, hash), ledger.reject(other)]);
  // El nodo de la escuela puede tardar un instante en recibir el bloque que confirmó el del rectorado.
  await new Promise((resolve) => { setTimeout(resolve, 1000); });
  const entry = await ledger.read(id) as LedgerRecord & { issuerMsp: string; approverMsp: string };
  assert.deepEqual([entry.status, entry.issuerMsp, entry.approverMsp], ['ISSUED', 'Org1MSP', 'Org2MSP']);
  assert.ok(entry.approvedAt instanceof Date); // igual que el registro local
  assert.equal((await ledger.read(other))!.status, 'REJECTED');
  assert.equal((await ledger.read(direct))!.approvedAt, undefined);
});
