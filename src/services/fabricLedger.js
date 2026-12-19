'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const grpc = require('@grpc/grpc-js');
const { connect, hash, signers } = require('@hyperledger/fabric-gateway');

async function readOnlyFile(dir) {
  const files = (await fs.readdir(dir)).filter((file) => !file.startsWith('.'));
  if (files.length !== 1) throw new Error(`Se esperaba un único archivo en ${dir}`);
  return fs.readFile(path.join(dir, files[0]));
}

const deadline = (ms) => () => ({ deadline: Date.now() + ms });

/** Conexión con la identidad de una organización: cada una firma con su propia clave. */
async function connectAs(options) {
  const org = path.resolve(options.cryptoPath);
  const msp = path.join(org, 'users', options.user, 'msp');
  const [tlsCert, certificate, key] = await Promise.all([
    fs.readFile(path.join(org, 'peers', options.peer, 'tls', 'ca.crt')),
    readOnlyFile(path.join(msp, 'signcerts')),
    readOnlyFile(path.join(msp, 'keystore')),
  ]);

  const client = new grpc.Client(options.endpoint, grpc.credentials.createSsl(tlsCert), {
    'grpc.ssl_target_name_override': options.peer,
  });
  const gateway = connect({
    client,
    identity: { mspId: options.mspId, credentials: certificate },
    signer: signers.newPrivateKeySigner(crypto.createPrivateKey(key)),
    hash: hash.sha256,
    evaluateOptions: deadline(5_000),
    endorseOptions: deadline(15_000),
    submitOptions: deadline(5_000),
    commitStatusOptions: deadline(30_000),
  });
  const contract = gateway.getNetwork(options.channel).getContract(options.chaincode);

  async function submit(name, ...args) {
    const tx = await contract.submitAsync(name, { arguments: args });
    const status = await tx.getStatus();
    if (!status.successful) {
      throw new Error(`Fabric rechazó la transacción ${status.transactionId} (código ${status.code})`);
    }
    return { txId: status.transactionId };
  }

  return {
    submit,
    contract,
    close() {
      gateway.close();
      client.close();
    },
  };
}

/** La escuela propone, emite y revoca; el rectorado, que es otra organización, aprueba o rechaza. */
async function createFabricLedger({ rectorate: rectorateOptions, ...options }) {
  const [school, rectorate] = await Promise.all([
    connectAs(options), connectAs({ ...options, ...rectorateOptions }),
  ]);
  return {
    kind: 'fabric',
    issue: (id, digest) => school.submit('IssueCertificate', id, digest),
    propose: (id, digest) => school.submit('ProposeCertificate', id, digest),
    approve: (id, digest) => rectorate.submit('ApproveCertificate', id, digest),
    reject: (id) => rectorate.submit('RejectCertificate', id),
    revoke: (id) => school.submit('RevokeCertificate', id),
    async read(id) {
      const bytes = await school.contract.evaluateTransaction('ReadCertificate', id);
      if (!bytes.length) return null;
      const entry = JSON.parse(Buffer.from(bytes).toString('utf8'));
      // Otra organización del canal podría registrar certificados: solo valen los nuestros.
      if (entry.issuerMsp !== options.mspId) return null;
      const approved = entry.approverMsp === rectorateOptions.mspId && entry.status !== 'REJECTED';
      return { ...entry, approvedAt: approved ? new Date(entry.issuedAt) : undefined };
    },
    async close() {
      school.close();
      rectorate.close();
    },
  };
}

module.exports = { createFabricLedger };
