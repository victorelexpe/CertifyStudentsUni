import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Approver, Certificate, Course, Enrollment, Invitation, LedgerEntry, Program, Student } from '../src/models/index.ts';
import { accepted, context, courseForm, denied, login, refused, verifyPage } from './helpers.ts';

const YEAR = 365 * 86_400_000;
const academic = { hours: 50, ects: '2', level: 6, mode: 'online', assessment: 'Un proyecto', outcomes: 'Auditar un sistema' };
const payload = (jwt: string) => JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString());

/** Una microcredencial recién creada, con las cuentas que intervienen. */
async function micro() {
  await Approver.create({ email: 'andres.molina@example.com', name: 'Andrés Molina', commission: true });
  const [professor, manager, commission, rectorate, student] = [
    await login('demo-profesora'), await login('demo-responsable'), await login('demo-comision'), await login('demo-rectorado'), await login('demo-ana'),
  ];
  accepted(await student.call('saveName', { displayName: 'Ana García' }));
  accepted(await professor.submit('/professor/courses/new', 'Crear curso', courseForm({ ...academic, kind: 'micro', tasks: 1, name: 'Ética de la IA' })));
  const read = async () => (await Course.findOne({ micro: true }).lean())!;
  const courseId = String((await read())._id);
  const base = `/professor/courses/${courseId}`;
  const school = `/school/${context.first._id}/courses/${courseId}`;
  const page = `/commission/${courseId}`;
  const endorse = async () => accepted(await manager.submit(school, 'Aprobar datos'), school);
  const authorise = async () => accepted(await commission.submit(page, 'Aprobar microcredencial'), '/commission');
  const enroll = () => student.call('enrollMe', { courseId });
  const finish = async () => {
    await Enrollment.updateOne({ courseId, studentId: 'demo-ana' }, { completedTasks: 1 });
  };
  const propose = () => professor.call('issueCertificates', { courseId, student: 'demo-ana', 'name_demo-ana': 'Ana García' });
  const edit = (extra = {}) => professor.call('editCourse', { courseId, ...courseForm({ ...academic, tasks: undefined, ...extra }) });
  const own = async () => (await Certificate.findOne({ courseId }).sort('-issuedAt').lean())!;
  return { professor, manager, commission, rectorate, student, courseId, read, base, school, page, endorse, authorise, enroll, finish, propose, edit, own };
}

test('una microcredencial exige todos los datos y menos de 15 créditos', async () => {
  const professor = await login('demo-profesora');
  const create = (extra = {}) => professor.call('createCourse', courseForm({ kind: 'micro', ...academic, ...extra }));
  refused(await professor.call('createCourse', courseForm({ kind: 'micro' })), /todos los datos/);
  refused(await create({ ects: '' }), /todos los datos/);
  refused(await create({ ects: 15, hours: 400 }), /menos de 15/);
  assert.equal(await Course.countDocuments(), 0);
  accepted(await create({ ects: '14,5', hours: 400 }));
  accepted(await professor.call('createCourse', courseForm({ ...academic, ects: 15, hours: 400 }))); // un curso normal no tiene ese límite
  assert.deepEqual((await Course.find().sort('_id').lean()).map((course) => Boolean(course.micro)), [true, false]);
});

test('no se publica ni admite alumnos o certificados hasta que la aprueban la escuela y la Comisión', async () => {
  const { professor, manager, commission, student, courseId, base, page, endorse, authorise, enroll, propose, read } = await micro();
  const closed = async () => {
    assert.doesNotMatch(await student.page('/student'), /Ética de la IA/);
    refused(await enroll(), /no admite alumnos/);
    const csv = 'correo,nombre\nana.garcia@example.com,Ana García\nnueva@example.com,Nueva Persona';
    const preview = await professor.call('importStudents', { courseId, csv });
    assert.match(preview.text, /no admite alumnos nuevos/);
    await professor.call('importStudents', { courseId, csv, step: 'confirm' });
    assert.deepEqual([await Enrollment.countDocuments(), await Invitation.countDocuments()], [0, 0]);
    const programForm = await manager.page(`/school/${context.first._id}/programs/new`);
    assert.doesNotMatch(programForm, /Ética de la IA/);
  };
  await closed();
  assert.match(await professor.page(base), /pendiente del aval de la escuela/);
  assert.match(await commission.page('/commission'), /No hay microcredenciales pendientes/);
  denied(await commission.call('decideMicro', { courseId, decision: 'approve' }));
  await endorse();
  await closed();
  assert.match(await professor.page(base), /pendiente de la Comisión/);
  await Enrollment.create({ courseId, studentId: 'demo-ana', completedTasks: 1 });
  await propose();
  assert.equal(await Certificate.countDocuments(), 0);
  await Enrollment.deleteMany({});

  await commission.get('/').expect('Location', '/commission');
  assert.match(await commission.page('/commission'), /Ética de la IA[\s\S]*Elena Vega[\s\S]*Nueva/);
  await authorise();
  const { until } = (await read()).authorised!;
  assert.equal(until.getFullYear(), new Date().getFullYear() + 3);
  assert.match(await student.page('/student'), /Ética de la IA[\s\S]*50 horas · 2 ECTS/);
  accepted(await enroll());
  refused(await commission.call('decideMicro', { courseId, decision: 'approve' }), /ya no está pendiente/);
  await commission.get(page).expect('Location', '/commission');
  assert.match(await manager.page(`/school/${context.first._id}/activity`), /aprobada por la Comisión/);
});

test('el certificado de una microcredencial solo vale con la firma del rectorado', async () => {
  const { professor, rectorate, commission, student, base, endorse, authorise, enroll, finish, propose, own } = await micro();
  await endorse();
  await authorise();
  accepted(await enroll());
  await finish();
  assert.match(await professor.page(`${base}/issue?student=demo-ana`), /Aprobada por la Comisión[\s\S]*Enviar al rectorado|Enviar al rectorado[\s\S]*Aprobada por la Comisión/);
  accepted(await professor.submit(`${base}/issue?student=demo-ana`, 'Enviar al rectorado'));
  const { _id, status } = await own();
  assert.equal(status, 'proposed');
  const before = await verifyPage(_id);
  assert.match(before, /pendiente de aprobar/);
  assert.doesNotMatch(before, /Ana García/);
  await student.get(`/certificates/${_id}/pdf`).expect(409);
  for (const html of [await student.page('/student'), await professor.page(base)]) assert.match(html, /Pendiente del rectorado/);

  // La Comisión no firma certificados y el rectorado no aprueba microcredenciales.
  denied(await commission.call('approveProposal', { id: _id }));
  await rectorate.get('/commission').expect(404);
  await commission.get('/rectorate').expect(404);

  accepted(await rectorate.submit(`/rectorate/${_id}`, 'Rechazar propuesta', { reason: 'Falta un apellido' }), '/rectorate');
  assert.match(await professor.page(base), /Falta un apellido[\s\S]*Listo para proponer/);
  accepted(await propose());
  const second = (await own())._id;
  assert.match(await rectorate.page(`/rectorate/${second}`), /Aprobada por la Comisión[\s\S]*Aprobar certificado/);
  accepted(await rectorate.submit(`/rectorate/${second}`, 'Aprobar certificado'), '/rectorate');
  const page = await verifyPage(second);
  for (const text of ['Certificado auténtico', 'Microcredencial', 'Comisión de Títulos Propios', 'Por el rectorado, el']) assert.ok(page.includes(text), text);
  await student.get(`/certificates/${second}/pdf`).expect(200);
  const { credentialSubject: { achievement } } = payload((await student.get(`/certificates/${second}/credential`).expect(200)).text);
  assert.equal(achievement.achievementType, 'MicroCredential');
  assert.match(achievement.criteria.narrative, /aprobada por la Comisión de Títulos Propios/);
});

test('la huella protege la aprobación de la Comisión, y sin la firma del rectorado no es fiable', async () => {
  const { endorse, authorise, enroll, finish, propose, own, rectorate } = await micro();
  await endorse();
  await authorise();
  accepted(await enroll());
  await finish();
  accepted(await propose());
  const { _id, authorisedAt, learningApprovedAt } = await own();
  await Certificate.updateOne({ _id }, { status: 'issued' });
  await LedgerEntry.updateOne({ _id }, { status: 'ISSUED' }); // como si la escuela lo emitiera sola
  assert.match(await verifyPage(_id), /No consta la aprobación/);
  await Certificate.updateOne({ _id }, { status: 'proposed' });
  await LedgerEntry.updateOne({ _id }, { status: 'PROPOSED' });
  accepted(await rectorate.call('approveProposal', { id: _id }));
  for (const change of [{ $set: { authorisedAt: new Date(0) } }, { $unset: { authorisedAt: 1 } }, { $unset: { learningApprovedAt: 1 } }]) {
    await Certificate.updateOne({ _id }, change);
    assert.match(await verifyPage(_id), /Certificado no fiable/, JSON.stringify(change));
    await Certificate.updateOne({ _id }, { $set: { authorisedAt, learningApprovedAt } });
  }
  assert.match(await verifyPage(_id), /Certificado auténtico/);
});

test('un cambio necesita otra aprobación y mientras tanto se usa la versión anterior', async () => {
  const { professor, commission, base, page, endorse, authorise, enroll, finish, propose, edit, read, own } = await micro();
  accepted(await edit({ name: 'Ética e IA' })); // antes del aval se puede
  await endorse();
  accepted(await edit({ name: 'Otro nombre' }));
  assert.equal((await read()).name, 'Ética e IA');
  await authorise();
  const { until } = (await read()).authorised!;
  refused(await professor.call('editCourse', { courseId: String((await read())._id), ...courseForm({ tasks: undefined }) }), /todos los datos/);

  accepted(await edit({ hours: 75, ects: 3 }));
  accepted(await enroll());
  await finish();
  await endorse();
  assert.match(await commission.page(page), /75 horas \(3 ECTS\)[\s\S]*Aprobada ahora[\s\S]*50 horas \(2 ECTS\)/);
  accepted(await propose());
  assert.equal((await own()).learning!.hours, 50);

  // Si el profesor lo cambia otra vez mientras la Comisión lo lee, la decisión no se aplica.
  const { approved } = await read();
  accepted(await edit({ hours: 80, ects: 3 }));
  refused(await commission.call('decideMicro', { courseId: String((await read())._id), decision: 'approve', endorsedAt: approved!.at.toISOString() }), /ya no está pendiente/);
  await endorse();
  refused(await commission.call('decideMicro', { courseId: String((await read())._id), decision: 'approve', endorsedAt: approved!.at.toISOString() }), /ha cambiado/);
  accepted(await commission.submit(page, 'Devolver microcredencial', { reason: 'Horas sin justificar' }), '/commission');
  assert.match(await professor.page(base), /La Comisión ha devuelto[\s\S]*Horas sin justificar[\s\S]*sigue en uso/);
  const after = await read();
  assert.deepEqual([after.authorised!.learning.hours, after.authorised!.until], [50, until]);
  await endorse();
  await authorise();
  const last = (await read()).authorised!;
  assert.deepEqual([last.learning.hours, last.until], [80, until]); // un cambio no alarga la vigencia
});

test('la aprobación caduca: quien está matriculado termina, y la escuela pide renovarla', async () => {
  const { manager, student, school, courseId, endorse, authorise, enroll, finish, propose, read } = await micro();
  await endorse();
  await authorise();
  accepted(await enroll());
  refused(await manager.call('askRenewal', { schoolId: String(context.first._id), courseId }), /no se puede renovar ahora/);
  const soon = new Date(Date.now() + YEAR / 2);
  await Course.updateOne({ _id: courseId }, { 'authorised.until': soon });
  accepted(await manager.submit(school, 'Pedir la renovación'), school);
  await authorise();
  assert.equal((await read()).authorised!.until.getFullYear(), soon.getFullYear() + 3); // se suma a lo que quedaba

  await Course.updateOne({ _id: courseId }, { 'authorised.until': new Date(Date.now() - 1000) });
  await Student.create({ _id: 'demo-luis', username: 'luis', email: 'luis.martin@example.com', displayName: 'Luis Martín' });
  assert.doesNotMatch(await (await login('demo-luis')).page('/student'), /Ética de la IA/);
  refused(await (await login('demo-luis')).call('enrollMe', { courseId }), /no admite alumnos/);
  assert.match(await student.page('/student'), /Ética de la IA/);
  await finish();
  accepted(await propose());
  assert.equal(await Certificate.countDocuments({ status: 'proposed' }), 1);
  assert.match(await manager.page(school), /Hay que renovar[\s\S]*caducó/);
  accepted(await manager.submit(school, 'Pedir la renovación'), school);
  await authorise();
  assert.equal((await read()).authorised!.until.getFullYear(), new Date().getFullYear() + 3);
});

test('nadie decide sobre su propia microcredencial ni sin ser de la Comisión', async () => {
  const { professor, manager, rectorate, student, courseId, page, endorse, read } = await micro();
  await endorse();
  const decision = { courseId, decision: 'approve', endorsedAt: (await read()).approved!.at.toISOString() };
  for (const person of [professor, manager, rectorate, student]) {
    for (const url of ['/commission', page]) await person.get(url).expect(404);
    denied(await person.call('decideMicro', decision));
  }
  for (const [userId, person] of [['demo-profesora', professor], ['demo-responsable', manager]] as const) {
    const { _id } = await Approver.create({ email: `${userId}@example.com`, name: 'X', userId, commission: true });
    assert.doesNotMatch(await person.page(page), /Aprobar microcredencial/);
    refused(await person.call('decideMicro', decision), /que impartes o que has avalado/);
    await Approver.deleteOne({ _id });
  }
  assert.equal((await read()).authorised, undefined);
  assert.equal(await Program.countDocuments(), 0);
});
