'use strict';
/*
 * Alta de una escuela y de su responsable. La hace la universidad, desde el servidor:
 *   npm run escuela -- ETSIINF "E.T.S. de Ingenieros Informáticos" "Nombre Apellidos" correo@example.com ["Carrera" ...]
 * Se puede repetir: actualiza el nombre, añade las carreras que falten y suma responsables.
 */
const mongoose = require('mongoose');
const School = require('../src/models/school');
const Staff = require('../src/models/staff');
const { text, personName, email } = require('../src/validation');
const { translate } = require('../src/i18n');

async function main([code, schoolName, managerName, managerEmail, ...degrees]) {
  if (!managerEmail) {
    throw new Error('Uso: npm run escuela -- SIGLAS "Nombre de la escuela" "Responsable" correo ["Carrera" ...]');
  }
  const data = {
    code: text(code, 'Siglas', 20).toUpperCase(),
    name: text(schoolName, 'Nombre', 120),
    manager: personName(managerName),
    email: email(managerEmail),
    degrees: degrees.map((degree) => text(degree, 'Nombre', 120)),
  };
  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 5_000 });
  await Promise.all([School.init(), Staff.init()]);
  const school = await School.findOneAndUpdate({ code: data.code }, { name: data.name }, { upsert: true, returnDocument: 'after' });
  for (const name of data.degrees) {
    await School.updateOne({ _id: school._id, 'degrees.name': { $ne: name } }, { $push: { degrees: { name } } });
  }
  const known = await Staff.findOne({ email: data.email, userId: { $ne: null } }).lean();
  await Staff.updateOne(
    { schoolId: school._id, email: data.email },
    { name: data.manager, manager: true, ...(known && { userId: known.userId }) },
    { upsert: true },
  );
  console.log(`${data.code}: ${data.manager} (${data.email}) es responsable. Su cuenta de Keyrock necesita el rol Professor.`);
}

main(process.argv.slice(2))
  .catch((error) => {
    console.error(translate('es', error.message, error.params));
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
