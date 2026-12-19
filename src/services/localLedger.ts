import { randomUUID } from 'node:crypto';
import { LedgerEntry } from '../models/index.ts';
import type { Ledger } from '../types.ts';

/** Sustituto de Fabric para la demo y los tests, con la misma interfaz. */
export function createLocalLedger(): Ledger {
  const decide = async (filter: { _id: string; hash?: string }, change: object) => {
    const entry = await LedgerEntry.findOneAndUpdate({ ...filter, status: 'PROPOSED' }, change);
    if (!entry) throw new Error(`${filter._id} no está pendiente de aprobar`);
    return { txId: `local-${randomUUID()}` };
  };
  return {
    kind: 'local',
    async issue(id, hash) {
      await LedgerEntry.create({ _id: id, hash });
      return { txId: `local-${randomUUID()}` };
    },
    async propose(id, hash) {
      await LedgerEntry.create({ _id: id, hash, status: 'PROPOSED' });
      return { txId: `local-${randomUUID()}` };
    },
    approve: (id, hash) => decide({ _id: id, hash }, { status: 'ISSUED', approvedAt: new Date() }),
    reject: (id) => decide({ _id: id }, { status: 'REJECTED' }),
    async read(id) {
      const entry = await LedgerEntry.findById(id).lean();
      return entry && { hash: entry.hash, status: entry.status, approvedAt: entry.approvedAt };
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
