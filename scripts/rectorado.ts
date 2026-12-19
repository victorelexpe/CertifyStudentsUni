/*
 * Personas del rectorado, que firman los certificados de programa y de microcredencial, o de la Comisión de
 * Títulos Propios, que aprueba las microcredenciales. Cada persona, solo una de las dos cosas. Lo ejecuta la universidad, desde el servidor:
 *   npm run rectorado -- "Nombre Apellidos" correo@example.com
 *   npm run rectorado -- --comision "Nombre Apellidos" correo@example.com
 *   npm run rectorado -- --quitar correo@example.com
 */
import mongoose from 'mongoose';
import { Approver, Staff } from '../src/models/index.ts';
import { personName, email } from '../src/validation.ts';
import { isAppError, messageOf } from '../src/errors.ts';
import { translate } from '../src/i18n/index.ts';

async function main(args: string[]) {
  const commission = args[0] === '--comision';
  const [first, address] = commission ? args.slice(1) : args;
  if (!address) throw new Error('Uso: npm run rectorado -- [--comision] "Nombre Apellidos" correo   (o --quitar correo)');
  const remove = first === '--quitar';
  const name = remove ? '' : personName(first);
  const who = email(address);
  await mongoose.connect(String(process.env.MONGODB_URI), { serverSelectionTimeoutMS: 5_000 });
  await Approver.init();
  if (remove) {
    const { deletedCount } = await Approver.deleteOne({ email: who });
    console.log(deletedCount ? `${who} ya no puede aprobar nada.` : `${who} no estaba en el rectorado ni en la Comisión.`);
    return;
  }
  // Si ya ha entrado como profesor, se usa esa cuenta; si no, se une al entrar.
  const known = await Staff.findOne({ email: who, userId: { $ne: null as never } }).lean();
  await Approver.updateOne({ email: who }, { name, commission, ...(known && { userId: known.userId }) }, { upsert: true });
  console.log(`${name} (${who}) ${commission ? 'aprueba microcredenciales en la Comisión' : 'firma certificados en el rectorado'}. Con Keyrock, su cuenta necesita el rol Professor.`);
}

main(process.argv.slice(2))
  .catch((error) => {
    console.error(isAppError(error) ? translate('es', error.message, error.params) : messageOf(error));
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
