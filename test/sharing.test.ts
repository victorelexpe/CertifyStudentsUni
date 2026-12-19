import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Activity, Certificate, Course, Enrollment, Invitation, Share, Student } from '../src/models/index.ts';
import { accepted, courseForm, courseWithStudent, denied, ledger, login, Person, refused, visit } from './helpers.ts';

const PAGE = '/student/certificates/share';
const nameOf = async (id = 'demo-ana') => (await Student.findById(id).lean())!;

/* Nombre confirmado */

test('el nombre es libre hasta que la universidad lo confirma', async () => {
  const { professor, student, base, progress, issue } = await courseWithStudent(1);
  accepted(await student.submit('/student', 'Guardar', { displayName: 'Ana Garcia' }));
  assert.equal((await nameOf()).displayName, 'Ana Garcia');
  await progress(1);
  assert.match(await professor.page(`${base}/issue?student=demo-ana`), /lo ha escrito el alumno: compruébalo/);
  accepted(await issue('Ana Garcia'));
  assert.equal((await nameOf()).nameConfirmed, true);

  refused(await student.call('saveName', { displayName: 'Ana Garcia' }), /ya tienes/);
  accepted(await student.call('saveName', { displayName: 'Ana García' }));
  assert.equal((await nameOf()).displayName, 'Ana Garcia'); // solo queda pedido
  assert.match(await student.page('/student'), /Has pedido cambiarlo a Ana García/);
  assert.match(await professor.page('/professor'), /1 nombre por revisar/);
  accepted(await professor.submit(base, 'Aceptar cambio'), base);
  assert.equal((await nameOf()).displayName, 'Ana García');
  assert.equal((await Certificate.findOne().lean())!.studentName, 'Ana Garcia'); // lo emitido no se toca
  assert.match(await professor.page(`${base}/activity`), /Nombre corregido/);
});

test('la lista del profesor confirma el nombre, pero no cambia uno ya confirmado', async () => {
  const { professor, courseId, base } = await courseWithStudent(1);
  const load = (csv: string, step?: string) => professor.call('importStudents', { courseId, csv, step });
  const official = 'Ana García López,ana.garcia@example.com';
  const preview = await professor.submit(`${base}/import`, 'Revisar la lista', { csv: official });
  assert.match(preview.text, /se confirmará su nombre[\s\S]*Sustituye al que escribió: Ana García/);
  accepted(await load(official, 'confirm'));
  assert.match(await professor.page(base), /Nombres confirmados: 1/);
  assert.deepEqual([(await nameOf()).displayName, (await nameOf()).nameConfirmed], ['Ana García López', true]);
  assert.match((await load('Otra Persona,ana.garcia@example.com')).text, /Se mantiene su nombre confirmado/);
  accepted(await load('Otra Persona,ana.garcia@example.com', 'confirm'));
  assert.equal((await nameOf()).displayName, 'Ana García López');

  // Quien aún no ha entrado recibe el nombre de la lista al entrar, aunque ya hubiera escrito otro.
  await Invitation.create({ courseId, email: 'luis.martin@example.com', name: 'Luis Martín Peña' });
  await Student.create({ _id: 'demo-luis', username: 'x', email: 'luis.martin@example.com', displayName: 'Lucho' });
  await login('demo-luis');
  assert.deepEqual([(await nameOf('demo-luis')).displayName, (await nameOf('demo-luis')).nameConfirmed], ['Luis Martín Peña', true]);
});

test('solo decide el nombre un profesor del alumno, y sobre lo que ha visto', async () => {
  const { professor, student, courseId, base, certify } = await courseWithStudent(1);
  await certify();
  await student.call('saveName', { displayName: 'Nombre Uno' });
  const decide = (person: Person, values = {}) => person.call('decideName', {
    courseId, studentId: 'demo-ana', name: 'Nombre Uno', decision: 'accept', ...values,
  });
  const other = await login('demo-profesor');
  denied(await decide(other));
  denied(await decide(student));
  accepted(await other.call('createCourse', courseForm({ name: 'Otro' })));
  const foreign = String((await Course.findOne({ name: 'Otro' }).lean())!._id);
  refused(await decide(other, { courseId: foreign }), /no está en este curso/);
  // El alumno cambia la petición mientras el profesor la lee.
  await student.call('saveName', { displayName: 'Nombre Dos' });
  refused(await decide(professor), /ha cambiado/);
  assert.equal((await nameOf()).displayName, 'Ana García');
  accepted(await professor.submit(base, 'Rechazar'));
  assert.match(await student.page('/student'), /No se ha aceptado el cambio a Nombre Dos/);
  refused(await decide(professor, { name: 'Nombre Dos' }), /ha cambiado/); // ya resuelta
  accepted(await student.submit('/student', 'Enviar petición', { displayName: 'Nombre Tres' }));
  accepted(await student.submit('/student', 'Cancelar petición'));
  assert.equal((await nameOf()).nameRequest, undefined);
  assert.equal(await Activity.countDocuments({ action: 'renamed' }), 0);
});

/* Comprobación del archivo */

test('comprueba el PDF descargado y detecta cualquier cambio', async () => {
  const { student, revoke, certify } = await courseWithStudent(1);
  const { _id } = await certify();
  const pdf: Buffer = (await student.get(`/certificates/${_id}/pdf`).expect(200)).body;
  const check = async (file: Buffer | undefined) => {
    const person = new Person();
    const outcome = await person.call('checkFile', { file });
    return { ...outcome, page: outcome.location ? await person.page(outcome.location) : '' };
  };
  const original = await check(pdf);
  accepted(original, `/verify/${_id}`);
  assert.match(original.page, /El archivo es el original[\s\S]*Certificado auténtico/);

  const touched = Buffer.from(pdf);
  touched[Math.floor(pdf.length / 2)] ^= 1;
  const unsigned = pdf.subarray(0, pdf.lastIndexOf('\n%certificado'));
  const other = Buffer.from(pdf.toString('latin1').replaceAll(_id, _id.replace(/^./, (c) => (c === 'a' ? 'b' : 'a'))), 'latin1');
  for (const file of [touched, unsigned, Buffer.concat([pdf, Buffer.from('%añadido')]), Buffer.concat([pdf, pdf.subarray(-500)])]) {
    const changed = await check(file);
    accepted(changed, `/verify/${_id}`);
    assert.match(changed.page, /No podemos confirmar que este archivo/);
    assert.doesNotMatch(changed.page, /El archivo es el original/);
  }
  const swapped = new Person(); // la firma de un certificado no vale para otro
  accepted(await swapped.call('checkFile', { file: other }));
  assert.match((await swapped.get(`/verify/${_id}`)).text, /No podemos confirmar que este archivo/);

  for (const file of [Buffer.from('%PDF-1.3 otro documento'), Buffer.from(`hola /verify/${_id}`)]) {
    refused(await new Person().call('checkFile', { file }), /No parece un certificado/);
  }
  refused(await new Person().call('checkFile', {}), /Elige el PDF/);
  accepted(await revoke(_id)); // el original de un certificado revocado sigue revocado
  assert.match((await check(pdf)).page, /El archivo es el original[\s\S]*Certificado revocado/);
});

/* Enlaces para compartir */

async function shared() {
  const setup = await courseWithStudent(1);
  const certificate = await setup.certify();
  const create = (values = {}) => setup.student.call('shareCertificates', {
    certificate: certificate._id, audience: 'Prácticas en Indra', days: 30, ...values,
  });
  accepted(await setup.student.submit(PAGE, 'Crear enlace', { certificate: certificate._id, audience: 'Prácticas en Indra' }), PAGE);
  const share = (await Share.findOne().lean())!;
  return { ...setup, certificate, create, share, url: `/share/${share._id}` };
}

test('comparte los certificados elegidos sin revelar sus códigos', async () => {
  const { professor, student, certificate, share, url } = await shared();
  // Otro certificado que no se comparte.
  accepted(await professor.call('createCourse', courseForm({ name: 'Privado', tasks: 1 })));
  const course = (await Course.findOne({ name: 'Privado' }).lean())!;
  await Enrollment.create({ studentId: 'demo-ana', courseId: course._id, completedTasks: 1 });
  accepted(await professor.call('issueCertificates', { courseId: String(course._id), student: 'demo-ana', 'name_demo-ana': 'Ana García' }));

  assert.equal(Math.round((share.expiresAt.getTime() - Date.now()) / 86_400_000), 30);
  const page = await new Person().page(url);
  assert.match(page, /Certificados auténticos[\s\S]*Certificados de Ana García[\s\S]*Prácticas en Indra[\s\S]*Redes/);
  for (const secret of [certificate._id, certificate.hash, 'demo-ana', 'ana.garcia@example.com', 'Privado']) assert.ok(!page.includes(secret), secret);
  assert.doesNotMatch(/<title>.*?<\/title>/.exec(page)![0], /Ana/);
  assert.match(page, /<meta name="robots" content="noindex/);
  assert.match(await student.page(PAGE), new RegExp(`${url}[\\s\\S]*Abierto 1 vez`));
});

test('solo cuentan las visitas de otras personas', async () => {
  const { student, share, url } = await shared();
  await student.get(url).expect(200);
  await visit(url).set('User-Agent', 'facebookexternalhit/1.1 Facebot Twitterbot/1.0').expect(200);
  await visit(url).expect(200);
  await visit(url).expect(200);
  const { views, lastViewAt } = (await Share.findById(share._id).lean())!;
  assert.equal(views, 2);
  assert.ok(lastViewAt);
});

test('el enlace muestra el estado de cada momento', async (t) => {
  const { certificate, revoke, url } = await shared();
  t.mock.method(console, 'error', () => {});
  const down = t.mock.method(ledger(), 'read', async () => { throw new Error('caído'); });
  assert.match(await new Person().page(url), /No se puede comprobar ahora/);
  down.mock.restore();
  await Certificate.updateOne({ _id: certificate._id }, { studentName: 'Otra Persona' });
  const altered = await new Person().page(url);
  assert.match(altered, /no es fiable/);
  assert.doesNotMatch(altered, /Otra Persona|Certificados auténticos/);
  await Certificate.updateOne({ _id: certificate._id }, { studentName: 'Ana García' });
  accepted(await revoke(certificate._id, 'Motivo privado'));
  const revoked = await new Person().page(url);
  assert.match(revoked, /Alguno ya no está en vigor[\s\S]*Revocado: ya no tiene validez/);
  assert.doesNotMatch(revoked, /Motivo privado|Certificados auténticos/);
});

test('un enlace deja de funcionar al caducar, al anularlo y al borrar la cuenta', async () => {
  const { student, create, share, url } = await shared();
  await Share.updateOne({ _id: share._id }, { expiresAt: new Date(Date.now() - 1000) });
  assert.match((await visit(url).expect(404)).text, /ya no está disponible/);
  assert.match(await student.page(PAGE), /Caducó el/);
  await Share.updateOne({ _id: share._id }, { expiresAt: share.expiresAt });
  const luis = await login('demo-luis');
  accepted(await luis.call('removeShare', { shareId: share._id })); // no es suyo: no hace nada
  await visit(url).expect(200);
  accepted(await student.submit(PAGE, 'Anular'), PAGE);
  await visit(url).expect(404);
  accepted(await create());
  const again = (await Share.findOne().lean())!;
  accepted(await student.call('deleteAccount', { certificates: 'keep' }));
  assert.equal(await Share.countDocuments(), 0);
  await visit(`/share/${again._id}`).expect(404);
});

test('valida el enlace y solo deja compartir certificados propios en vigor', async () => {
  const { professor, certificate, revoke, create } = await shared();
  refused(await create({ certificate: undefined }), /al menos un certificado/);
  refused(await create({ audience: ' ' }), /campo obligatorio/);
  for (const days of [0, 31, 'x', 3650]) refused(await create({ days }), /cuánto tiempo/);
  refused(await create({ certificate: [certificate._id, 'no-existe'] }), /ya no está en vigor/);
  const luis = await login('demo-luis');
  refused(await luis.call('shareCertificates', { certificate: certificate._id, audience: 'x', days: 7 }), /ya no está en vigor/);
  denied(await professor.call('shareCertificates', { certificate: certificate._id, audience: 'x', days: 7 }));
  for (let i = await Share.countDocuments(); i < 20; i += 1) accepted(await create());
  refused(await create(), /demasiados enlaces/);
  await Share.deleteMany({});
  accepted(await revoke(certificate._id));
  refused(await create(), /ya no está en vigor/);
});
