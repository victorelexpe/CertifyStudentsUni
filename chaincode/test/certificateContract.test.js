'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const CertificateContract = require('../lib/certificateContract');

const ID = '3f1c1f0e-6f0f-4c57-9d1e-0d6f0c8a1b2c';
const HASH = 'a'.repeat(64);

function setup() {
  const state = new Map();
  const ctx = (msp = 'Org1MSP') => ({
    clientIdentity: { getMSPID: () => msp },
    stub: {
      getState: async (key) => state.get(key) || Buffer.alloc(0),
      putState: async (key, value) => { state.set(key, value); },
      getTxTimestamp: () => ({ seconds: 1767225600, nanos: 0 }),
    },
  });
  return { contract: new CertificateContract(), ctx };
}

test('emite y consulta un certificado', async () => {
  const { contract, ctx } = setup();
  await contract.IssueCertificate(ctx(), ID, HASH);
  assert.deepEqual(JSON.parse(await contract.ReadCertificate(ctx(), ID)), {
    id: ID, hash: HASH, issuerMsp: 'Org1MSP', status: 'ISSUED', issuedAt: '2026-01-01T00:00:00.000Z',
  });
});

test('devuelve vacío si no existe', async () => {
  const { contract, ctx } = setup();
  assert.equal(await contract.ReadCertificate(ctx(), ID), '');
});

test('no permite sobrescribir', async () => {
  const { contract, ctx } = setup();
  await contract.IssueCertificate(ctx(), ID, HASH);
  await assert.rejects(contract.IssueCertificate(ctx(), ID, 'b'.repeat(64)), /ya existe/);
});

test('rechaza datos con formato incorrecto', async () => {
  const { contract, ctx } = setup();
  await assert.rejects(contract.IssueCertificate(ctx(), 'x', HASH), /Identificador/);
  await assert.rejects(contract.IssueCertificate(ctx(), ID, 'Ana García'), /huella/);
});

test('solo revoca la organización emisora, y una sola vez', async () => {
  const { contract, ctx } = setup();
  await contract.IssueCertificate(ctx(), ID, HASH);
  await assert.rejects(contract.RevokeCertificate(ctx('Org2MSP'), ID), /emitió/);
  await contract.RevokeCertificate(ctx(), ID);
  assert.equal(JSON.parse(await contract.ReadCertificate(ctx(), ID)).status, 'REVOKED');
  await assert.rejects(contract.RevokeCertificate(ctx(), ID), /ya está revocado/);
});

test('doble firma: una organización propone y otra aprueba', async () => {
  const { contract, ctx } = setup();
  const read = async () => JSON.parse(await contract.ReadCertificate(ctx(), ID));
  await contract.ProposeCertificate(ctx(), ID, HASH);
  assert.equal((await read()).status, 'PROPOSED');
  await assert.rejects(contract.IssueCertificate(ctx(), ID, HASH), /ya existe/);
  await assert.rejects(contract.RevokeCertificate(ctx(), ID), /no está emitido/);
  await assert.rejects(contract.ApproveCertificate(ctx(), ID, HASH), /distinta/);
  await assert.rejects(contract.ApproveCertificate(ctx('Org2MSP'), ID, 'b'.repeat(64)), /huella/);
  await contract.ApproveCertificate(ctx('Org2MSP'), ID, HASH);
  const { status, issuerMsp, approverMsp } = await read();
  assert.deepEqual([status, issuerMsp, approverMsp], ['ISSUED', 'Org1MSP', 'Org2MSP']);
  await assert.rejects(contract.ApproveCertificate(ctx('Org2MSP'), ID, HASH), /pendiente/);
  await assert.rejects(contract.RejectCertificate(ctx('Org2MSP'), ID), /pendiente/);
  await contract.RevokeCertificate(ctx(), ID);
  assert.equal((await read()).status, 'REVOKED');
});

test('una propuesta rechazada no se puede aprobar, emitir ni revocar', async () => {
  const { contract, ctx } = setup();
  await assert.rejects(contract.RejectCertificate(ctx('Org2MSP'), ID), /pendiente/);
  await contract.ProposeCertificate(ctx(), ID, HASH);
  await assert.rejects(contract.RejectCertificate(ctx(), ID), /distinta/);
  await contract.RejectCertificate(ctx('Org2MSP'), ID);
  assert.equal(JSON.parse(await contract.ReadCertificate(ctx(), ID)).status, 'REJECTED');
  await assert.rejects(contract.ApproveCertificate(ctx('Org2MSP'), ID, HASH), /pendiente/);
  await assert.rejects(contract.IssueCertificate(ctx(), ID, HASH), /ya existe/);
  await assert.rejects(contract.RevokeCertificate(ctx(), ID), /no está emitido/);
});

test('un certificado emitido sin propuesta no lleva segunda firma', async () => {
  const { contract, ctx } = setup();
  await contract.IssueCertificate(ctx(), ID, HASH);
  await assert.rejects(contract.ApproveCertificate(ctx('Org2MSP'), ID, HASH), /pendiente/);
  assert.equal(JSON.parse(await contract.ReadCertificate(ctx(), ID)).approverMsp, undefined);
});
