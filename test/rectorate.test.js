'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const Approver = require('../src/models/approver');
const Certificate = require('../src/models/certificate');
const Course = require('../src/models/course');
const Enrollment = require('../src/models/enrollment');
const Activity = require('../src/models/activity');
const LedgerEntry = require('../src/models/ledgerEntry');
const Program = require('../src/models/program');
const { context, login } = require('./helpers');

/** Ana ha completado un programa de dos cursos y la escuela ya ha propuesto su certificado. */
async function proposal() {
  const [professor, manager, student, rectorate] = [
    await login('demo-profesora'), await login('demo-responsable'), await login('demo-ana'), await login('demo-rectorado'),
  ];
  await student.post('/student/name', { displayName: 'Ana García' });
  const courses = await Course.create(['Uno', 'Dos'].map((name) => ({
    name, description: 'x', website: 'https://example.com', tasks: 1, schoolId: context.first._id,
    professorId: 'demo-profesora', professorName: 'Carmen Ruiz',
  })), { ordered: true });
  const who = { student: 'demo-ana', 'name_demo-ana': 'Ana García' };
  for (const { _id } of courses) {
    await Enrollment.create({ studentId: 'demo-ana', courseId: _id, completedTasks: 1 });
    await professor.post(`/professor/courses/${_id}/issue`, who).expect(302);
  }
  const program = await Program.create({ schoolId: context.first._id, name: 'Programa X', description: 'Dos cursos', required: courses.map(({ _id }) => _id) });
  const base = `/school/${context.first._id}/programs/${program._id}`;
  const propose = () => manager.post(`${base}/issue`, who).expect(302);
  await propose();
  const own = () => Certificate.findOne({ courseId: program._id }).sort('-issuedAt').lean();
  const { _id } = await own();
  return { professor, manager, student, rectorate, courses, base, propose, own, _id, page: `/rectorate/${_id}` };
}
const verifyPage = async (id) => (await request(context.app).get(`/verify/${id}`)).text;

test('un programa no vale hasta que el rectorado lo aprueba', async () => {
  const { manager, student, rectorate, base, own, _id, page } = await proposal();
  assert.equal((await own()).status, 'proposed');
  const before = await verifyPage(_id);
  assert.match(before, /pendiente de aprobar/);
  assert.doesNotMatch(before, /Ana García/);
  for (const path of ['pdf', 'credential']) await student.get(`/certificates/${_id}/${path}`).expect(409);
  assert.match((await student.get('/student')).text, /Pendiente del rectorado/);
  assert.doesNotMatch((await student.get('/student/certificates')).text, /Programa X/);
  assert.match((await manager.get(base)).text, /Pendiente del rectorado/);
  await manager.post(`${base}/certificates/${_id}/revoke`, { reason: 'x' }).expect(409);

  assert.match((await rectorate.get('/rectorate').expect(200)).text, /Ana García[\s\S]*Programa X[\s\S]*Elena Vega/);
  assert.match((await rectorate.get(page).expect(200)).text, /Uno[\s\S]*Auténtico[\s\S]*Aprobar certificado/);
  await rectorate.post(`${page}/approve`).expect(302);
  const certificate = await own();
  assert.deepEqual([certificate.status, certificate.approverName], ['issued', 'Isabel Montes']);
  assert.notEqual(certificate.approvalTx, certificate.ledgerTx);
  assert.match(await verifyPage(_id), /Certificado auténtico[\s\S]*Por el rectorado, el/);
  await student.get(`/certificates/${_id}/pdf`).expect(200);
  for (const action of ['approve', 'reject']) await rectorate.post(`${page}/${action}`, { reason: 'x' }).expect(409);
  assert.match((await rectorate.get('/rectorate')).text, /Últimas decisiones/);
  assert.match((await manager.get(`/school/${context.first._id}/activity`)).text, /Aprobado por el rectorado[\s\S]*Propuesto al rectorado/);
});

test('un rechazo explica el motivo y permite proponer otra vez', async () => {
  const { manager, rectorate, base, propose, own, _id, page } = await proposal();
  await rectorate.post(`${page}/reject`, { reason: '' }).expect(400);
  await rectorate.post(`${page}/reject`, { reason: 'Falta un apellido' }).expect(302);
  assert.match(await verifyPage(_id), /Certificado no aprobado/);
  assert.match((await manager.get(base)).text, /Falta un apellido[\s\S]*Listo para proponer/);
  for (const url of ['certificates?status=rejected', 'activity']) {
    assert.match((await manager.get(`/school/${context.first._id}/${url}`)).text, /Falta un apellido/);
  }
  await propose();
  const second = await own();
  assert.notEqual(second._id, _id);
  await rectorate.post(`/rectorate/${second._id}/approve`).expect(302);
  assert.match(await verifyPage(second._id), /Certificado auténtico/);
});

test('solo aprueba el rectorado, y nadie su propia propuesta', async () => {
  const { professor, manager, student, rectorate, own, page } = await proposal();
  for (const person of [professor, manager, student]) {
    await person.get('/rectorate').expect(403);
    await person.post(`${page}/approve`).expect(403);
  }
  // Aunque la responsable entre también en el rectorado, no puede dar las dos firmas.
  await Approver.create({ email: 'elena.vega@example.com', name: 'Elena Vega', userId: 'demo-responsable' });
  assert.doesNotMatch((await manager.get(page).expect(200)).text, /Aprobar certificado/);
  await manager.post(`${page}/approve`).expect(409);
  assert.equal((await own()).status, 'proposed');
  await Approver.deleteMany({});
  await rectorate.post(`${page}/approve`).expect(403); // perder el cargo surte efecto al momento
});

test('no se aprueba si los datos cambian o un curso deja de valer', async () => {
  const { professor, rectorate, courses, own, _id, page } = await proposal();
  await Certificate.updateOne({ _id }, { studentName: 'Otra Persona' });
  assert.match((await rectorate.get(page)).text, /no coinciden con los que propuso/);
  await rectorate.post(`${page}/approve`).expect(409);
  await Certificate.updateOne({ _id }, { studentName: 'Ana García' });
  const part = await Certificate.findOne({ courseId: courses[0]._id }).lean();
  await professor.post(`/professor/courses/${courses[0]._id}/certificates/${part._id}/revoke`, { reason: 'Error' }).expect(302);
  assert.doesNotMatch((await rectorate.get(page)).text, /Aprobar certificado/);
  await rectorate.post(`${page}/approve`).expect(409);
  assert.equal((await own()).status, 'proposed');
  await rectorate.post(`${page}/reject`, { reason: 'Curso revocado' }).expect(302);
});

test('un programa registrado sin la firma del rectorado no es fiable', async () => {
  const { _id } = await proposal();
  await LedgerEntry.updateOne({ _id }, { status: 'ISSUED' }); // como si la escuela lo emitiera sola
  await Certificate.updateOne({ _id }, { status: 'issued' });
  const page = await verifyPage(_id);
  assert.match(page, /Certificado no fiable[\s\S]*No consta la aprobación/);
  assert.doesNotMatch(page, /Ana García/);
});

test('si el registro falla a medias, la decisión se puede terminar', async (t) => {
  const { rectorate, own, _id, page } = await proposal();
  t.mock.method(console, 'error', () => {});
  const down = t.mock.method(context.ledger, 'approve', async () => { throw new Error('caído'); });
  await rectorate.post(`${page}/approve`).expect(503);
  assert.equal((await own()).status, 'proposed');
  down.mock.restore();
  const entry = await own();
  await context.ledger.approve(_id, entry.hash); // llegó al registro, pero no a MongoDB
  await rectorate.post(`${page}/reject`, { reason: 'x' }).expect(409);
  await rectorate.post(`${page}/approve`).expect(302);
  assert.equal((await own()).status, 'issued');
  assert.equal(await Activity.countDocuments({ action: 'approved' }), 1);
});
