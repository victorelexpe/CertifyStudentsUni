'use strict';
const { Schema, model } = require('mongoose');

// Solo se usa con LEDGER_MODE=local (demo y tests). No es una blockchain.
module.exports = model('LedgerEntry', new Schema({
  _id: String,
  hash: { type: String, required: true },
  status: { type: String, enum: ['PROPOSED', 'ISSUED', 'REJECTED', 'REVOKED'], default: 'ISSUED' },
  issuedAt: { type: Date, default: Date.now },
  approvedAt: Date,
  revokedAt: Date,
}));
