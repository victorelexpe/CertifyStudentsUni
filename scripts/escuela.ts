/*
 * Alta de una escuela y de su responsable. La hace la universidad, desde el servidor:
 *   npm run escuela -- ETSIINF "E.T.S. de Ingenieros Informáticos" "Nombre Apellidos" correo@example.com ["Carrera" ...]
 * Se puede repetir: actualiza el nombre, añade las carreras que falten y suma responsables.
 */
import mongoose from 'mongoose';
import { School, Staff } from '../src/models/index.ts';
import { text, personName, email } from '../src/validation.ts';
import { isAppError, messageOf } from '../src/errors.ts';
import { translate } from '../src/i18n/index.ts';

async function main([code, schoolName, managerName, managerEmail, ...degrees]: string[]) {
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
  await mongoose.connect(String(process.env.MONGODB_URI), { serverSelectionTimeoutMS: 5_000 });
  await Promise.all([School.init(), Staff.init()]);
  const school = await School.findOneAndUpdate({ code: data.code }, { name: data.name }, { upsert: true, returnDocument: 'after' });
  for (const name of data.degrees) {
    await School.updateOne({ _id: school._id, 'degrees.name': { $ne: name } }, { $push: { degrees: { name } } });
  }
  const known = await Staff.findOne({ email: data.email, userId: { $ne: null as never } }).lean();
  await Staff.updateOne(
    { schoolId: school._id, email: data.email },
    { name: data.manager, manager: true, ...(known && { userId: known.userId }) },
    { upsert: true },
  );
  console.log(`${data.code}: ${data.manager} (${data.email}) es responsable. Con Keyrock, su cuenta necesita el rol Professor.`);
}

main(process.argv.slice(2))
  .catch((error) => {
    console.error(isAppError(error) ? translate('es', error.message, error.params) : messageOf(error));
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
