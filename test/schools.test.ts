import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { Certificate, Course, School, Staff, Student } from '../src/models/index.ts';
import { hashCertificate } from '../src/services/certificates.ts';
import { accepted, context, courseForm, courseWithStudent, denied, login, refused, verifyPage } from './helpers.ts';

const idOf = async (name: string) => String((await Staff.findOne({ name }).lean())!._id);
const taught = { description: 'x', website: 'https://example.com', tasks: 1, professorId: 'p', professorName: 'P' };
const first = () => ({ schoolId: String(context.first._id), school: `/school/${context.first._id}` });

test('la escuela entra en el certificado, en su huella y en las credenciales', async () => {
  const { professor, student, base, progress, certify } = await courseWithStudent(1);
  await progress(1);
  assert.match(await professor.page(`${base}/issue?student=demo-ana`), /Escuela A/);
  const certificate = await certify();
  assert.deepEqual([certificate.school, certificate.professorName], ['Escuela A', 'Carmen Ruiz']);
  assert.match(await verifyPage(certificate._id), /Certificado auténtico[\s\S]*Escuela A/);

  const jwt = (await student.get(`/certificates/${certificate._id}/credential`).expect(200)).text;
  const { achievement } = JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString()).credentialSubject;
  assert.deepEqual([achievement.creator.name, achievement.creator.parentOrg.type], ['Escuela A', ['Profile']]);
  const { body } = await professor.get(`/certificates/${certificate._id}/europass`).expect(200);
  assert.equal(body.credential.credentialSubject.hasClaim.awardedBy.awardingBody.legalName.es, 'Escuela A');

  for (const change of [{ school: 'Escuela B' }, { $unset: { school: 1 as const } }]) {
    await Certificate.updateOne({ _id: certificate._id }, change);
    assert.match(await verifyPage(certificate._id), /Certificado no fiable/);
  }
});

test('los certificados anteriores a las escuelas conservan su huella', () => {
  assert.equal(hashCertificate({
    _id: 'id', studentName: 'Ana', courseName: 'Redes', courseDescription: 'x', completedTasks: 1,
    professorName: 'Eva', issuer: 'UPM', issuedAt: '2026-01-01T00:00:00.000Z', salt: 'sal',
  }), createHash('sha256')
    .update('["certificado-v1","id","Ana","Redes","x",1,"Eva","UPM","2026-01-01T00:00:00.000Z","sal"]').digest('hex'));
});

test('el responsable ve toda su escuela, pero no toca los certificados', async () => {
  const { student, courseId, base, certify } = await courseWithStudent(1);
  const { _id } = await certify();
  const manager = await login('demo-responsable');
  const { school } = first();
  await manager.get('/').expect('Location', '/school');
  await manager.get('/school').expect('Location', school);
  for (const [url, expected] of [
    ['', 'Redes'], [`/courses/${courseId}`, 'Ana García'], ['/staff', 'Javier Soto'], ['/degrees', 'Grado A2'],
    ['/certificates', 'En vigor'], ['/activity', 'Certificado emitido'],
  ]) assert.ok((await manager.page(school + url)).includes(expected), url);
  const found = async (query: string) => (await manager.page(`${school}/certificates?${query}`)).includes('Ana García');
  assert.deepEqual(await Promise.all(['q=garcia', 'q=GARC%C3%8DA', 'q=REDES&status=issued', `q=${_id}`].map(found)), [true, true, true, true]);
  assert.deepEqual(await Promise.all(['q=.*x', 'q=(', 'status=revoked'].map(found)), [false, false, false]);

  await manager.get(`/certificates/${_id}/pdf`).expect(200);
  await manager.get(`/certificates/${_id}/europass`).expect(200);
  await manager.get(base).expect(404);
  denied(await manager.call('revokeCertificate', { courseId, certificateId: _id, reason: 'x' }));
  denied(await manager.call('issueCertificates', { courseId, student: 'demo-ana' }));
  await student.get(school).expect(404);
});

test('el responsable no llega a otras escuelas, ni un profesor a la gestión', async () => {
  const other = await Course.create({ ...taught, name: 'Curso', schoolId: context.second._id });
  const manager = await login('demo-responsable');
  const { schoolId, school } = first();
  const otherId = String(context.second._id);
  for (const url of ['', '/staff', '/certificates', '/activity', '/programs', `/courses/${other._id}`]) {
    await manager.get(`/school/${otherId}${url}`).expect(404);
  }
  await manager.get(`${school}/courses/${other._id}`).expect(404);
  denied(await manager.call('assignProfessor', { schoolId, courseId: String(other._id), userId: 'demo-responsable' }));
  const eva = { name: 'Eva', email: 'eva@example.com' };
  denied(await manager.call('addStaff', { schoolId: otherId, ...eva }));
  const outsider = await Staff.create({ schoolId: context.second._id, email: 'b@example.com', name: 'B' });
  refused(await manager.call('removeStaff', { schoolId, staffId: String(outsider._id) }), /solo los puede quitar/);
  refused(await manager.call('removeDegree', { schoolId, degreeId: String(context.second.degrees[0]._id) }), /no existe/);

  const professor = await login('demo-profesora');
  await professor.get('/school').expect(404);
  await professor.get(school).expect(404);
  for (const action of ['addStaff', 'removeStaff', 'addDegree', 'removeDegree', 'createProgram', 'assignProfessor']) {
    denied(await professor.call(action, { schoolId, ...eva }));
  }
  assert.equal(await Staff.countDocuments(), 4);
});

test('añadir y quitar profesorado surte efecto al momento', async () => {
  const { professor, courseId, base } = await courseWithStudent(1);
  const manager = await login('demo-responsable');
  const { schoolId, school } = first();
  refused(await manager.submit(`${school}/staff`, 'Añadir', { name: 'Eva', email: 'mal' }), /no es válido/);
  refused(await manager.submit(`${school}/staff`, 'Añadir', { name: 'Carmen', email: 'CARMEN.ruiz@example.com' }), /ya está en la escuela/);
  refused(await manager.call('removeStaff', { schoolId, staffId: await idOf('Elena Vega') }), /solo los puede quitar/);

  accepted(await manager.submit(`${school}/staff`, 'Quitar a Carmen Ruiz'));
  await professor.get(base).expect(404); // con la sesión todavía abierta
  refused(await professor.call('createCourse', courseForm()), /No perteneces/);
  assert.match(await professor.page('/professor'), /no está en ninguna escuela/);
  const course = `${school}/courses/${courseId}`;
  assert.match(await manager.page(course), /Ya no está en la escuela/);

  const javier = await login('demo-profesor');
  refused(await manager.call('assignProfessor', { schoolId, courseId, userId: 'demo-ana' }), /Elige un profesor/);
  accepted(await manager.submit(course, 'Cambiar profesor', { userId: 'demo-profesor' }), course);
  await javier.get(base).expect(200);
  assert.equal((await Course.findOne().lean())!.professorName, 'Javier Soto');
  assert.match(await manager.page(`${school}/activity`), /Cambio de profesor/);

  accepted(await manager.submit(`${school}/staff`, 'Añadir', { name: 'Carmen Ruiz', email: 'carmen.ruiz@example.com' }));
  await (await login('demo-profesora')).get('/professor/courses/new').expect(200);
});

test('quien está en dos escuelas elige, y solo con carreras de esa escuela', async () => {
  const professor = await login('demo-profesora');
  const second = String(context.second._id);
  refused(await professor.call('createCourse', courseForm({ school: second })), /No perteneces/);
  await Staff.create({ schoolId: context.second._id, email: 'carmen.ruiz@example.com', name: 'Carmen Ruiz', userId: 'demo-profesora' });
  assert.match(await professor.page('/professor/courses/new'), /¿En qué escuela\?/);
  assert.match(await professor.page(`/professor/courses/new?school=${second}`), /Grado B1/);
  refused(await professor.call('createCourse', courseForm({ school: '' })), /No perteneces/);
  const [a1, a2] = context.first.degrees.map(({ _id }) => String(_id));
  refused(await professor.call('createCourse', courseForm({ school: second, degree: a1 })), /no es de esta escuela/);
  accepted(await professor.submit(`/professor/courses/new?school=${context.first._id}`, 'Crear curso', courseForm({ degree: [a1, a2] })));
  const course = (await Course.findOne().lean())!;
  assert.deepEqual(course.degreeIds.map(String), [a1, a2]);
  assert.equal((await professor.page(`/professor/courses/${course._id}/edit`)).match(/checked=""/g)?.length, 2);
  accepted(await professor.submit(`/professor/courses/${course._id}/edit`, 'Guardar cambios', { degree: a2 }));
  assert.deepEqual((await Course.findOne().lean())!.degreeIds.map(String), [a2]);
});

test('el alumno ve primero los cursos de su carrera y puede apuntarse a otros', async () => {
  const { second } = context;
  const [a1] = context.first.degrees;
  await Course.create([
    { ...taught, name: 'Optativa', schoolId: second._id },
    { ...taught, name: 'Troncal', schoolId: context.first._id, degreeIds: [a1._id] },
    { ...taught, name: 'Antiguo' },
  ]);
  const student = await login('demo-ana');
  refused(await student.call('saveDegree', { degreeId: 'x' }), /no existe/);
  accepted(await student.call('saveDegree', { degreeId: String(a1._id) }));
  const page = await student.page('/student');
  const order = ['Cursos de tu carrera', 'Troncal', 'Otros cursos', 'Antiguo', 'Optativa'].map((name) => page.indexOf(name));
  assert.ok(order.every((at, index) => at > (order[index - 1] ?? -1)), String(order));
  const courseId = String((await Course.findOne({ name: 'Optativa' }).lean())!._id);
  refused(await student.call('enrollMe', { courseId }), /Indica tu nombre/);
  await student.call('saveName', { displayName: 'Ana García' });
  accepted(await student.call('enrollMe', { courseId }));
  accepted(await student.call('saveDegree', { degreeId: '' }));
  assert.equal((await Student.findById('demo-ana').lean())!.degreeId, undefined);
});

test('carreras: no se repiten ni se quitan si tienen cursos', async () => {
  const manager = await login('demo-responsable');
  const { schoolId, school } = first();
  const [a1, a2] = context.first.degrees;
  refused(await manager.submit(`${school}/degrees`, 'Añadir', { name: 'Grado A1' }), /ya está en la escuela/);
  accepted(await manager.submit(`${school}/degrees`, 'Añadir', { name: 'Grado A3' }));
  await Course.create({ ...taught, name: 'Curso', schoolId: context.first._id, degreeIds: [a1._id] });
  await Student.create({ _id: 's', username: 's', email: 's@example.com', degreeId: a2._id });
  refused(await manager.call('removeDegree', { schoolId, degreeId: String(a1._id) }), /hay cursos o programas/);
  accepted(await manager.submit(`${school}/degrees`, 'Quitar')); // la primera sin cursos: A2
  assert.equal((await Student.findById('s').lean())!.degreeId, undefined);
  assert.deepEqual((await School.findById(schoolId).lean())!.degrees.map(({ name }) => name), ['Grado A1', 'Grado A3']);
});
