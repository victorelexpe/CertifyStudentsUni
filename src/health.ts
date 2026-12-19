import mongoose from 'mongoose';
import type { Ledger } from './types.ts';

export interface Health { status: 'ok' | 'degraded' | 'down'; database: boolean; ledger: boolean }

const within = <T>(work: Promise<T>) => Promise.race([
  work, new Promise<never>((_resolve, reject) => { setTimeout(() => reject(new Error('Sin respuesta')), 5_000).unref(); }),
]);
const works = (work: () => Promise<unknown>) => within(work()).then(() => true, () => false);

/** Sin la base de datos no hay servicio. Sin el registro se puede entrar, pero no emitir ni comprobar. */
export async function check(ledger: Ledger): Promise<Health> {
  const [database, registry] = await Promise.all([
    works(async () => mongoose.connection.db!.command({ ping: 1 })), works(() => ledger.read('salud')),
  ]);
  return { status: !database ? 'down' : registry ? 'ok' : 'degraded', database, ledger: registry };
}

let last: { at: number; result: Promise<Health> } | undefined;
/** Una comprobación cada cinco segundos como mucho, por muchas veces que la pidan. */
export function health(ledger: Ledger) {
  if (!last || Date.now() - last.at > 5_000) last = { at: Date.now(), result: check(ledger) };
  return last.result;
}
