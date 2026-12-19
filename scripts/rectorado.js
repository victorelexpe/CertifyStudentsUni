'use strict';
/*
 * Personas del rectorado que aprueban los certificados de programa. Lo ejecuta la universidad, desde el servidor:
 *   npm run rectorado -- "Nombre Apellidos" correo@example.com
 *   npm run rectorado -- --quitar correo@example.com
 */
const mongoose = require('mongoose');
const Approver = require('../src/models/approver');
const Staff = require('../src/models/staff');
const { personName, email } = require('../src/validation');
const { translate } = require('../src/i18n');

async function main([first, address]) {
  if (!address) throw new Error('Uso: npm run rectorado -- "Nombre Apellidos" correo   (o --quitar correo)');
  const remove = first === '--quitar';
  const name = remove ? '' : personName(first);
  const who = email(address);
  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 5_000 });
  await Approver.init();
  if (remove) {
    const { deletedCount } = await Approver.deleteOne({ email: who });
    console.log(deletedCount ? `${who} ya no puede aprobar certificados.` : `${who} no estaba en el rectorado.`);
    return;
  }
  // Si ya ha entrado como profesor, se usa esa cuenta; si no, se une al entrar.
  const known = await Staff.findOne({ email: who, userId: { $ne: null } }).lean();
  await Approver.updateOne({ email: who }, { name, ...(known && { userId: known.userId }) }, { upsert: true });
  console.log(`${name} (${who}) aprueba certificados de programa. Su cuenta de Keyrock necesita el rol Professor.`);
}

main(process.argv.slice(2))
  .catch((error) => {
    console.error(translate('es', error.message, error.params));
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
