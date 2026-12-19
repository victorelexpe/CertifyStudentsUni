import { Schema } from 'mongoose';
import type { LedgerRecord } from '../types.ts';
import { define } from './define.ts';

// Solo se usa con LEDGER_MODE=local (demo y tests). No es una blockchain.
export const LedgerEntry = define<LedgerRecord & { _id: string }>('LedgerEntry', new Schema({
  _id: String,
  hash: { type: String, required: true },
  status: { type: String, enum: ['PROPOSED', 'ISSUED', 'REJECTED', 'REVOKED'], default: 'ISSUED' },
  issuedAt: { type: Date, default: Date.now },
  approvedAt: Date,
  revokedAt: Date,
}));
