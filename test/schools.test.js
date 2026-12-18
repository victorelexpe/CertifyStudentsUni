'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const Course = require('../src/models/course');
const School = require('../src/models/school');
const Staff = require('../src/models/staff');
const Student = require('../src/models/student');
const Certificate = require('../src/models/certificate');
const { hashCertificate } = require('../src/services/certificates');
const { context, login, courseWithStudent } = require('./helpers');

const form = (extra) => ({ name: 'Curso', description: 'x', website: 'https://example.com', tasks: 1, ...extra });
const idOf = async (name) => (await Staff.findOne({ name }))._id;

test('la escuela entra en el certificado, en su huella y en las credenciales', async () => {
  const { professor, student, base, progress, certify } = await courseWithStudent(1);
  await progress(1);
  assert.match((await professor.get(`${base}/issue?student=demo-ana`)).text, /Escuela A/);
  const certificate = await certify();
  assert.deepEqual([certificate.school, certificate.professorName], ['Escuela A', 'Carmen Ruiz']);
  const page = () => request(context.app).get(`/verify/${certificate._id}`);
  assert.match((await page()).text, /Certificado auténtico[\s\S]*Escuela A/);

  const jwt = (await student.get(`/certificates/${certificate._id}/credential`).expect(200)).text;
  const { achievement } = JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url')).credentialSubject;
  assert.deepEqual([achievement.creator.name, achievement.creator.parentOrg.type], ['Escuela A', ['Profile']]);
  const { body } = await professor.get(`/certificates/${certificate._id}/europass`).expect(200);
  assert.equal(body.credential.credentialSubject.hasClaim.awardedBy.awardingBody.legalName.es, 'Escuela A');

  for (const change of [{ school: 'Escuela B' }, { $unset: { school: 1 } }]) {
    await Certificate.updateOne({ _id: certificate._id }, change);
    assert.match((await page()).text, /Certificado no fiable/);
  }
});

test('los certificados anteriores a las escuelas conservan su huella', () => {
  assert.equal(hashCertificate({
    _id: 'id', studentName: 'Ana', courseName: 'Redes', courseDescription: 'x', completedTasks: 1,
    professorName: 'Eva', issuer: 'UPM', issuedAt: '2026-01-01T00:00:00.000Z', salt: 'sal',
  }), require('node:crypto').createHash('sha256')
    .update('["certificado-v1","id","Ana","Redes","x",1,"Eva","UPM","2026-01-01T00:00:00.000Z","sal"]').digest('hex'));
});

test('el responsable ve toda su escuela, pero no toca los certificados', async () => {
  const { student, course, base, certify } = await courseWithStudent(1);
  const { _id } = await certify();
  const manager = await login('demo-responsable');
  const school = `/school/${context.first._id}`;
  await manager.get('/').expect('Location', '/school');
  await manager.get('/school').expect('Location', school);
  for (const [url, expected] of [
    ['', 'Redes'], [`/courses/${course._id}`, 'Ana García'], ['/staff', 'Javier Soto'], ['/degrees', 'Grado A2'],
    ['/certificates', 'En vigor'], ['/activity', 'Certificado emitido'],
  ]) {
    const page = (await manager.get(school + url).expect(200)).text;
    assert.ok(page.includes(expected), url);
    assert.doesNotMatch(page, />(?:false|undefined|null)</, url);
  }
  const found = async (query) => (await manager.get(`${school}/certificates?${query}`)).text.includes('Ana García');
  assert.deepEqual(await Promise.all(['q=garcia', 'q=GARCÍA', 'q=REDES&status=issued', `q=${_id}`].map(found)), [true, true, true, true]);
  assert.deepEqual(await Promise.all(['q=.*x', 'q=(', 'status=revoked'].map(found)), [false, false, false]);

  await manager.get(`/certificates/${_id}/pdf`).expect(200);
  await manager.get(`/certificates/${_id}/europass`).expect(200);
  await manager.get(base).expect(404);
  await manager.post(`${base}/certificates/${_id}/revoke`, { reason: 'x' }).expect(404);
  await manager.post(`${base}/issue`, { student: 'demo-ana' }).expect(404);
  await student.get(school).expect(403);
});

test('el responsable no llega a otras escuelas, ni un profesor a la gestión', async () => {
  const other = await Course.create({ ...form(), schoolId: context.second._id, professorId: 'x', professorName: 'X' });
  const manager = await login('demo-responsable');
  const [mine, theirs] = [context.first, context.second].map(({ _id }) => `/school/${_id}`);
  for (const url of ['', '/staff', '/certificates', '/activity', `/courses/${other._id}`]) await manager.get(theirs + url).expect(404);
  await manager.get(`${mine}/courses/${other._id}`).expect(404);
  await manager.post(`${mine}/courses/${other._id}/professor`, { userId: 'demo-responsable' }).expect(404);
  await manager.post(`${theirs}/staff`, { name: 'Eva', email: 'eva@example.com' }).expect(404);
  const outsider = await Staff.create({ schoolId: context.second._id, email: 'b@example.com', name: 'B' });
  await manager.post(`${mine}/staff/${outsider._id}/delete`).expect(409);
  await manager.post(`${mine}/degrees/${context.second.degrees[0]._id}/delete`).expect(404);

  const professor = await login('demo-profesora');
  await professor.get('/school').expect(403);
  await professor.get(mine).expect(404);
  await professor.post(`${mine}/staff`, { name: 'Eva', email: 'eva@example.com' }).expect(404);
  assert.equal(await Staff.countDocuments(), 4);
});

test('añadir y quitar profesorado surte efecto al momento', async () => {
  const { professor, course, base } = await courseWithStudent(1);
  const manager = await login('demo-responsable');
  const school = `/school/${context.first._id}`;
  await manager.post(`${school}/staff`, { name: 'Eva', email: 'mal' }).expect(400);
  await manager.post(`${school}/staff`, { name: 'Carmen', email: 'CARMEN.ruiz@example.com' }).expect(409);
  await manager.post(`${school}/staff/${await idOf('Elena Vega')}/delete`).expect(409);

  await manager.post(`${school}/staff/${await idOf('Carmen Ruiz')}/delete`).expect(302);
  await professor.get(base).expect(404); // con la sesión todavía abierta
  await professor.post('/professor/courses', form()).expect(403);
  assert.match((await professor.get('/professor')).text, /no está en ninguna escuela/);
  assert.match((await manager.get(`${school}/courses/${course._id}`)).text, /Ya no está en la escuela/);

  const javier = await login('demo-profesor');
  await manager.post(`${school}/courses/${course._id}/professor`, { userId: 'demo-ana' }).expect(400);
  await manager.post(`${school}/courses/${course._id}/professor`, { userId: 'demo-profesor' }).expect(302);
  await javier.get(base).expect(200);
  assert.equal((await Course.findOne()).professorName, 'Javier Soto');
  assert.match((await manager.get(`${school}/activity`)).text, /Cambio de profesor/);

  await manager.post(`${school}/staff`, { name: 'Carmen Ruiz', email: 'carmen.ruiz@example.com' }).expect(302);
  await (await login('demo-profesora')).get('/professor/courses/new').expect(200);
});

test('quien está en dos escuelas elige, y solo con carreras de esa escuela', async () => {
  const { first, second } = context;
  const professor = await login('demo-profesora');
  await professor.post('/professor/courses', form({ school: String(second._id) })).expect(403);
  await Staff.create({ schoolId: second._id, email: 'carmen.ruiz@example.com', name: 'Carmen Ruiz', userId: 'demo-profesora' });
  assert.match((await professor.get('/professor/courses/new')).text, /¿En qué escuela\?/);
  assert.match((await professor.get(`/professor/courses/new?school=${second._id}`)).text, /Grado B1/);
  await professor.post('/professor/courses', form()).expect(400);
  const [a1, a2] = first.degrees.map(({ _id }) => String(_id));
  await professor.post('/professor/courses', form({ school: String(second._id), degree: a1 })).expect(400);
  await professor.post('/professor/courses', form({ school: String(first._id), degree: [a1, a2] })).expect(302);
  const course = await Course.findOne();
  assert.deepEqual(course.degreeIds.map(String), [a1, a2]);
  await professor.post(`/professor/courses/${course._id}/edit`, form({ degree: a2 })).expect(302);
  assert.deepEqual((await Course.findOne()).degreeIds.map(String), [a2]);
});

test('el alumno ve primero los cursos de su carrera y puede apuntarse a otros', async () => {
  const { first, second } = context;
  const [a1] = first.degrees;
  const own = { professorId: 'p', professorName: 'P' };
  await Course.create([
    { ...form({ name: 'Optativa' }), ...own, schoolId: second._id },
    { ...form({ name: 'Troncal' }), ...own, schoolId: first._id, degreeIds: [a1._id] },
    { ...form({ name: 'Antiguo' }), ...own },
  ]);
  const student = await login('demo-ana');
  await student.post('/student/degree', { degreeId: 'x' }).expect(404);
  await student.post('/student/degree', { degreeId: String(a1._id) }).expect(302);
  const page = (await student.get('/student')).text;
  const order = ['Cursos de tu carrera', 'Troncal', 'Otros cursos', 'Antiguo', 'Optativa'].map((name) => page.indexOf(name));
  assert.ok(order.every((at, index) => at > (order[index - 1] ?? -1)), String(order));
  await student.post('/student/name', { displayName: 'Ana García' });
  const optional = await Course.findOne({ name: 'Optativa' });
  await student.post(`/student/courses/${optional._id}/enroll`).expect(302);
  await student.post('/student/degree', { degreeId: '' }).expect(302);
  assert.equal((await Student.findById('demo-ana')).degreeId, undefined);
});

test('carreras: no se repiten ni se quitan si tienen cursos', async () => {
  const manager = await login('demo-responsable');
  const url = `/school/${context.first._id}/degrees`;
  const [a1, a2] = context.first.degrees;
  await manager.post(url, { name: 'Grado A1' }).expect(409);
  await manager.post(url, { name: 'Grado A3' }).expect(302);
  await Course.create({ ...form(), schoolId: context.first._id, degreeIds: [a1._id], professorId: 'p', professorName: 'P' });
  await Student.create({ _id: 's', username: 's', email: 's@example.com', degreeId: a2._id });
  await manager.post(`${url}/${a1._id}/delete`).expect(409);
  await manager.post(`${url}/${a2._id}/delete`).expect(302);
  assert.equal((await Student.findById('s')).degreeId, undefined);
  assert.deepEqual((await School.findById(context.first._id)).degrees.map(({ name }) => name), ['Grado A1', 'Grado A3']);
});
