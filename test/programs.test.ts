import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Activity, Certificate, Course, Enrollment, Program, Student } from '../src/models/index.ts';
import { accepted, context, denied, ledger, login, refused, verifyPage } from './helpers.ts';

/** Tres cursos de una tarea y un programa con uno obligatorio y uno optativo de dos. */
async function setup() {
  const [professor, manager, student, rectorate] = [
    await login('demo-profesora'), await login('demo-responsable'), await login('demo-ana'), await login('demo-rectorado'),
  ];
  accepted(await student.call('saveName', { displayName: 'Ana García' }));
  const courses = await Course.create(['Uno', 'Dos', 'Tres'].map((name) => ({
    name, description: 'x', website: 'https://example.com', tasks: 1, schoolId: context.first._id,
    professorId: 'demo-profesora', professorName: 'Carmen Ruiz',
  })), { ordered: true });
  const ids = courses.map(({ _id }) => String(_id));
  const schoolId = String(context.first._id);
  const home = `/school/${schoolId}/programs`;
  const fields = {
    name: 'Programa X', description: 'Tres cursos', optionalCount: 1,
    [`course_${ids[0]}`]: 'required', [`course_${ids[1]}`]: 'optional', [`course_${ids[2]}`]: 'optional',
  };
  accepted(await manager.submit(`${home}/new`, 'Crear programa', fields));
  const program = (await Program.findOne().lean())!;
  const programId = String(program._id);
  const base = `${home}/${programId}`;
  const who = (name = 'Ana García') => ({ student: 'demo-ana', 'name_demo-ana': name });
  const certify = async (courseId: string) => {
    await Enrollment.create({ studentId: 'demo-ana', courseId, completedTasks: 1 });
    accepted(await professor.call('issueCertificates', { courseId, ...who() }));
    return (await Certificate.findOne({ courseId, active: true }).lean())!;
  };
  const propose = (name?: string) => manager.call('proposeCertificates', { schoolId, programId, ...who(name) });
  const own = () => Certificate.findOne({ courseId: programId, active: true }).lean();
  const approve = async () => accepted(await rectorate.call('approveProposal', { id: (await own())!._id }));
  return { professor, manager, student, schoolId, programId, home, base, fields, ids, certify, propose, own, approve };
}

test('un programa se certifica al completar obligatorios y optativos', async () => {
  const { manager, student, schoolId, base, ids, certify, propose, own, approve } = await setup();
  await certify(ids[1]);
  await certify(ids[2]); // dos optativos no suplen al obligatorio
  accepted(await propose());
  assert.equal(await own(), null);
  assert.match(await student.page('/student'), /1 de 2 cursos/);

  await certify(ids[0]);
  assert.match(await manager.page(base), /Listo para proponer/);
  const review = `${base}/issue?student=demo-ana`;
  assert.match(await manager.page(review), /por haber completado el programa[\s\S]*Uno/);
  assert.equal(await own(), null); // la vista previa no emite
  accepted(await propose('Otro Nombre'));
  assert.equal(await own(), null);
  accepted(await manager.submit(review, 'Proponer 1 certificado'), base);
  await Promise.all([propose(), propose(), propose()]);
  assert.equal(await Certificate.countDocuments({ 'parts.0': { $exists: true } }), 1);
  await approve();

  const certificate = (await own())!;
  assert.deepEqual([certificate.status, certificate.professorName, certificate.completedTasks], ['issued', 'Elena Vega', 3]);
  assert.deepEqual(certificate.parts.map(({ courseName }) => courseName), ['Uno', 'Dos', 'Tres']);
  const page = await verifyPage(certificate._id);
  assert.match(page, /Certificado auténtico/);
  for (const { certificateId } of certificate.parts) assert.ok(page.includes(`/verify/${certificateId}`));

  const files = `/certificates/${certificate._id}`;
  assert.equal((await student.get(`${files}/pdf`).expect(200)).body.subarray(0, 5).toString(), '%PDF-');
  await manager.get(`${files}/pdf`).expect(200);
  await manager.get(`${files}/europass`).expect(200);
  const jwt = (await student.get(`${files}/credential`).expect(200)).text;
  const { achievement } = JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString()).credentialSubject;
  assert.match(achievement.criteria.narrative, /Uno; Dos; Tres/);
  for (const url of ['/student', '/student/certificates']) assert.match(await student.page(url), /Programa X/);
  for (const url of ['/programs', '/certificates', '/activity']) {
    assert.ok((await manager.page(`/school/${schoolId}${url}`)).includes(base), url);
  }
});

test('si se revoca un curso, el programa avisa y el responsable decide', async () => {
  const { professor, manager, student, home, base, ids, certify, propose, own, approve } = await setup();
  const first = await certify(ids[0]);
  await certify(ids[1]);
  await propose();
  await approve();
  const { _id } = (await own())!;
  accepted(await professor.call('revokeCertificate', { courseId: ids[0], certificateId: first._id, reason: 'Error' }));
  assert.match(await verifyPage(_id), /Certificado pendiente de revisión[\s\S]*Revocado/);
  assert.match(await manager.page(base), /ya no está en vigor/);
  assert.match(await manager.page(home), /1 por revisar/);
  accepted(await manager.submit(base, 'Revocar certificado', { reason: 'Curso anulado' }), base);
  assert.match(await verifyPage(_id), /Certificado revocado/);
  await student.get(`/certificates/${_id}/pdf`).expect(409);
  assert.equal(await Activity.countDocuments({ action: 'revoked' }), 2);
});

test('la huella protege la lista de cursos, y no se emite sobre un certificado manipulado', async () => {
  const { ids, certify, propose, own, approve } = await setup();
  await certify(ids[0]);
  const second = await certify(ids[1]);
  await Certificate.updateOne({ _id: second._id }, { studentName: 'Otra' });
  accepted(await propose());
  assert.equal(await own(), null);
  await Certificate.updateOne({ _id: second._id }, { studentName: 'Ana García' });
  accepted(await propose());
  await approve();
  const { _id, parts } = (await own())!;
  for (const change of [{ 'parts.0.courseName': 'Falso' }, { parts: [] }, { parts: parts.slice(1) }]) {
    await Certificate.updateOne({ _id }, { $set: change });
    assert.match(await verifyPage(_id), /Certificado no fiable/);
    await Certificate.updateOne({ _id }, { $set: { parts } });
  }
  assert.match(await verifyPage(_id), /Certificado auténtico/);
});

test('si el registro no responde, el programa no se emite ni se da por malo', async (t) => {
  const { manager, base, ids, certify, propose, own, approve } = await setup();
  await certify(ids[0]);
  await certify(ids[1]);
  t.mock.method(console, 'error', () => {});
  const broken = t.mock.method(ledger(), 'read', async () => { throw new Error('caído'); });
  accepted(await propose());
  assert.match(await manager.page(base), /el registro no responde/);
  assert.equal(await own(), null);
  broken.mock.restore();
  accepted(await propose());
  await approve();
  const { _id, parts } = (await own())!;
  const read = ledger().read.bind(ledger());
  t.mock.method(ledger(), 'read', async (id: string) => { if (id === parts[0].certificateId) throw new Error('caído'); return read(id); });
  assert.match(await verifyPage(_id), /No se puede comprobar ahora/);
});

test('valida el programa y solo lo gestiona el responsable de su escuela', async () => {
  const { professor, student, manager, schoolId, programId, home, base, fields, ids, certify, propose } = await setup();
  for (const [bad, reason] of [
    [{ name: '' }, /campo obligatorio/], [{ optionalCount: 0 }, /entre 1 y 2/], [{ optionalCount: 3 }, /entre 1 y 2/],
    [{ optionalCount: 'x' }, /entre 1 y 2/], [{ degreeId: 'x' }, /no es de esta escuela/],
    [{ [`course_${ids[1]}`]: '', [`course_${ids[2]}`]: '' }, /al menos dos cursos/],
  ] as const) refused(await manager.call('createProgram', { schoolId, ...fields, ...bad }), reason);
  const foreign = await Course.create({ name: 'Ajeno', description: 'x', tasks: 1, schoolId: context.second._id, professorId: 'p', professorName: 'P' });
  refused(await manager.call('createProgram', {
    schoolId, name: 'Y', description: 'y', [`course_${ids[0]}`]: 'required', [`course_${foreign._id}`]: 'required',
  }), /al menos dos cursos/);
  const other = await Program.create({ schoolId: context.second._id, name: 'B', description: 'b', required: [foreign._id] });
  await manager.get(`${home}/${other._id}`).expect(404);
  for (const person of [professor, student]) {
    await person.get(base).expect(404);
    for (const action of ['proposeCertificates', 'editProgram', 'deleteProgram', 'revokeProgramCertificate']) {
      denied(await person.call(action, { schoolId, programId }));
    }
  }
  denied(await manager.call('editProgram', { schoolId, programId: String(other._id), ...fields }));

  const [degree] = context.first.degrees;
  accepted(await manager.submit(`${base}/edit`, 'Guardar cambios', { name: 'Programa Z', degreeId: String(degree._id) }), base);
  assert.deepEqual((await Program.findById(programId).lean())!.optional.map(String), ids.slice(1)); // el resto no cambia
  refused(await manager.call('removeDegree', { schoolId, degreeId: String(degree._id) }), /hay cursos o programas/);
  await Student.updateOne({ _id: 'demo-ana' }, { degreeId: degree._id });
  assert.match(await student.page('/student'), /Programa Z[\s\S]*0 de 2 cursos/);

  await certify(ids[0]);
  await certify(ids[1]);
  await propose();
  refused(await manager.call('deleteProgram', { schoolId, programId }), /ya hay certificados o propuestas/);
  const empty = await Program.create({ schoolId: context.first._id, name: 'Vacío', description: 'x', required: ids });
  accepted(await manager.submit(`${home}/${empty._id}`, 'Borrar programa'), home);
  assert.equal(await Program.countDocuments({ schoolId }), 1);
});
