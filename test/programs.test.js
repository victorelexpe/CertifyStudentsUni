'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const Course = require('../src/models/course');
const Program = require('../src/models/program');
const Enrollment = require('../src/models/enrollment');
const Student = require('../src/models/student');
const Certificate = require('../src/models/certificate');
const Activity = require('../src/models/activity');
const { context, login } = require('./helpers');

/** Tres cursos de una tarea y un programa con uno obligatorio y uno optativo de dos. */
async function setup() {
  const [professor, manager, student] = [await login('demo-profesora'), await login('demo-responsable'), await login('demo-ana')];
  await student.post('/student/name', { displayName: 'Ana García' });
  const courses = await Course.create(['Uno', 'Dos', 'Tres'].map((name) => ({
    name, description: 'x', website: 'https://example.com', tasks: 1, schoolId: context.first._id,
    professorId: 'demo-profesora', professorName: 'Carmen Ruiz',
  })), { ordered: true });
  const [one, two, three] = courses.map(({ _id }) => String(_id));
  const home = `/school/${context.first._id}/programs`;
  const fields = { name: 'Programa X', description: 'Tres cursos', [`course_${one}`]: 'required', [`course_${two}`]: 'optional', [`course_${three}`]: 'optional', optionalCount: 1 };
  await manager.post(home, fields).expect(302);
  const program = await Program.findOne().lean();
  const base = `${home}/${program._id}`;
  const certify = async (courseId) => {
    await Enrollment.create({ studentId: 'demo-ana', courseId, completedTasks: 1 });
    await professor.post(`/professor/courses/${courseId}/issue`, { student: 'demo-ana', 'name_demo-ana': 'Ana García' }).expect(302);
    return Certificate.findOne({ courseId, active: true }).lean();
  };
  const issue = (name = 'Ana García') => manager.post(`${base}/issue`, { student: 'demo-ana', 'name_demo-ana': name });
  const own = () => Certificate.findOne({ courseId: program._id, active: true }).lean();
  const rectorate = await login('demo-rectorado');
  const approve = async () => rectorate.post(`/rectorate/${(await own())._id}/approve`);
  return { professor, manager, student, program, home, base, fields, ids: [one, two, three], certify, issue, own, rectorate, approve };
}
const verifyPage = async (id) => (await request(context.app).get(`/verify/${id}`)).text;

test('un programa se certifica al completar obligatorios y optativos', async () => {
  const { manager, student, base, ids, certify, issue, own, approve } = await setup();
  await certify(ids[1]);
  await certify(ids[2]); // dos optativos no suplen al obligatorio
  await issue().expect(302);
  assert.equal(await own(), null);
  assert.match((await student.get('/student')).text, /1 de 2 cursos/);

  await certify(ids[0]);
  assert.match((await manager.get(base)).text, /Listo para proponer/);
  assert.match((await manager.get(`${base}/issue?student=demo-ana`).expect(200)).text, /por haber completado el programa[\s\S]*Uno/);
  assert.equal(await own(), null); // la vista previa no emite
  await issue('Otro Nombre').expect(302);
  assert.equal(await own(), null);
  await Promise.all([issue(), issue(), issue()]);
  assert.equal(await Certificate.countDocuments({ 'parts.0': { $exists: true } }), 1);
  await approve();

  const certificate = await own();
  assert.deepEqual([certificate.status, certificate.professorName, certificate.completedTasks], ['issued', 'Elena Vega', 3]);
  assert.deepEqual(certificate.parts.map(({ courseName }) => courseName), ['Uno', 'Dos', 'Tres']);
  const page = await verifyPage(certificate._id);
  assert.match(page, /Certificado auténtico/);
  for (const { certificateId } of certificate.parts) assert.ok(page.includes(`/verify/${certificateId}`));

  assert.equal((await student.get(`/certificates/${certificate._id}/pdf`).expect(200)).body.subarray(0, 5).toString(), '%PDF-');
  await manager.get(`/certificates/${certificate._id}/pdf`).expect(200);
  await manager.get(`/certificates/${certificate._id}/europass`).expect(200);
  const jwt = (await student.get(`/certificates/${certificate._id}/credential`).expect(200)).text;
  const { achievement } = JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url')).credentialSubject;
  assert.match(achievement.criteria.narrative, /Uno; Dos; Tres/);
  for (const url of ['/student', '/student/certificates']) assert.match((await student.get(url).expect(200)).text, /Programa X/);
  for (const url of ['', '/certificates', '/activity']) {
    const view = (await manager.get(`/school/${context.first._id}${url}`).expect(200)).text;
    assert.doesNotMatch(view, />(?:false|undefined|null)</);
    if (url) assert.ok(view.includes(base), url);
  }
});

test('si se revoca un curso, el programa avisa y el responsable decide', async () => {
  const { professor, manager, student, base, ids, certify, issue, own, approve } = await setup();
  const first = await certify(ids[0]);
  await certify(ids[1]);
  await issue();
  await approve();
  const { _id } = await own();
  await professor.post(`/professor/courses/${ids[0]}/certificates/${first._id}/revoke`, { reason: 'Error' }).expect(302);
  assert.match(await verifyPage(_id), /Certificado pendiente de revisión[\s\S]*Revocado/);
  assert.match((await manager.get(base)).text, /ya no está en vigor/);
  assert.match((await manager.get(base.replace(/\/[^/]+$/, ''))).text, /1 por revisar/);
  await manager.post(`${base}/certificates/${_id}/revoke`, { reason: 'Curso anulado' }).expect(302);
  assert.match(await verifyPage(_id), /Certificado revocado/);
  await student.get(`/certificates/${_id}/pdf`).expect(409);
  assert.equal(await Activity.countDocuments({ action: 'revoked' }), 2);
});

test('la huella protege la lista de cursos, y no se emite sobre un certificado manipulado', async () => {
  const { ids, certify, issue, own, approve } = await setup();
  await certify(ids[0]);
  const second = await certify(ids[1]);
  await Certificate.updateOne({ _id: second._id }, { studentName: 'Otra' });
  await issue().expect(302);
  assert.equal(await own(), null);
  await Certificate.updateOne({ _id: second._id }, { studentName: 'Ana García' });
  await issue().expect(302);
  await approve();
  const { _id, parts } = await own();
  for (const change of [{ 'parts.0.courseName': 'Falso' }, { parts: [] }, { parts: parts.slice(1) }]) {
    await Certificate.updateOne({ _id }, change);
    assert.match(await verifyPage(_id), /Certificado no fiable/);
    await Certificate.updateOne({ _id }, { parts });
  }
  assert.match(await verifyPage(_id), /Certificado auténtico/);
});

test('si el registro no responde, el programa no se emite ni se da por malo', async (t) => {
  const { manager, base, ids, certify, issue, own, approve } = await setup();
  await certify(ids[0]);
  await certify(ids[1]);
  t.mock.method(console, 'error', () => {});
  const broken = t.mock.method(context.ledger, 'read', async () => { throw new Error('caído'); });
  await issue().expect(302);
  assert.match((await manager.get(base)).text, /el registro no responde/);
  assert.equal(await own(), null);
  broken.mock.restore();
  await issue().expect(302);
  await approve();
  const { _id, parts } = await own();
  const read = context.ledger.read.bind(context.ledger);
  t.mock.method(context.ledger, 'read', async (id) => { if (id === parts[0].certificateId) throw new Error('caído'); return read(id); });
  assert.match(await verifyPage(_id), /No se puede comprobar ahora/);
});

test('valida el programa y solo lo gestiona el responsable de su escuela', async () => {
  const { professor, student, manager, home, base, fields, ids, certify, issue } = await setup();
  for (const bad of [{ name: '' }, { optionalCount: 0 }, { optionalCount: 3 }, { optionalCount: 'x' }, { degreeId: 'x' }, { [`course_${ids[1]}`]: '', [`course_${ids[2]}`]: '' }]) {
    await manager.post(home, { ...fields, ...bad }).expect(400);
  }
  const foreign = await Course.create({ name: 'Ajeno', description: 'x', tasks: 1, schoolId: context.second._id, professorId: 'p', professorName: 'P' });
  await manager.post(home, { name: 'Y', description: 'y', [`course_${ids[0]}`]: 'required', [`course_${foreign._id}`]: 'required' }).expect(400);
  const other = await Program.create({ schoolId: context.second._id, name: 'B', description: 'b', required: [foreign._id] });
  await manager.get(`${home}/${other._id}`).expect(404);
  for (const person of [professor, student]) assert.ok([403, 404].includes((await person.get(base)).status));
  await professor.post(`${base}/issue`, { student: 'demo-ana' }).expect(404);

  await manager.get(`${home}/new`).expect(200);
  await manager.get(`${base}/edit`).expect(200);
  const [degree] = context.first.degrees;
  await manager.post(`${base}/edit`, { ...fields, name: 'Programa Z', degreeId: String(degree._id) }).expect(302);
  await manager.post(`/school/${context.first._id}/degrees/${degree._id}/delete`).expect(409);
  await Student.updateOne({ _id: 'demo-ana' }, { degreeId: degree._id });
  assert.match((await student.get('/student')).text, /Programa Z[\s\S]*0 de 2 cursos/);

  await certify(ids[0]);
  await certify(ids[1]);
  await issue();
  await manager.post(`${base}/delete`).expect(409);
  await Program.create({ _id: '64b000000000000000000001', schoolId: context.first._id, name: 'Vacío', description: 'x', required: ids });
  await manager.post(`${home}/64b000000000000000000001/delete`).expect(302);
  assert.equal(await Program.countDocuments({ schoolId: context.first._id }), 1);
});
