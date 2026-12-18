'use strict';
const { randomUUID } = require('node:crypto');
const LedgerEntry = require('../models/ledgerEntry');

/** Sustituto de Fabric para la demo y los tests, con la misma interfaz. */
function createLocalLedger() {
  return {
    kind: 'local',
    async issue(id, hash) {
      await LedgerEntry.create({ _id: id, hash });
      return { txId: `local-${randomUUID()}` };
    },
    async read(id) {
      const entry = await LedgerEntry.findById(id).lean();
      return entry && { id, hash: entry.hash, status: entry.status };
    },
    async revoke(id) {
      const entry = await LedgerEntry.findOneAndUpdate(
        { _id: id, status: 'ISSUED' },
        { status: 'REVOKED', revokedAt: new Date() },
      );
      if (!entry) throw new Error(`No se puede revocar ${id}`);
    },
    async close() {},
  };
}

module.exports = { createLocalLedger };
