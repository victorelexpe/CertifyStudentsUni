import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Activity, Approver, Certificate, Course, Enrollment, LedgerEntry, Program } from '../src/models/index.ts';
import { accepted, context, denied, ledger, login, refused, verifyPage } from './helpers.ts';

/** Ana ha completado un programa de dos cursos y la escuela ya ha propuesto su certificado. */
async function proposal() {
  const [professor, manager, student, rectorate] = [
    await login('demo-profesora'), await login('demo-responsable'), await login('demo-ana'), await login('demo-rectorado'),
  ];
  accepted(await student.call('saveName', { displayName: 'Ana García' }));
  const courses = await Course.create(['Uno', 'Dos'].map((name) => ({
    name, description: 'x', website: 'https://example.com', tasks: 1, schoolId: context.first._id,
    professorId: 'demo-profesora', professorName: 'Carmen Ruiz',
  })), { ordered: true });
  const who = { student: 'demo-ana', 'name_demo-ana': 'Ana García' };
  for (const { _id } of courses) {
    await Enrollment.create({ studentId: 'demo-ana', courseId: _id, completedTasks: 1 });
    accepted(await professor.call('issueCertificates', { courseId: String(_id), ...who }));
  }
  const program = await Program.create({
    schoolId: context.first._id, name: 'Programa X', description: 'Dos cursos', required: courses.map(({ _id }) => _id),
  });
  const ids = { schoolId: String(context.first._id), programId: String(program._id) };
  const base = `/school/${ids.schoolId}/programs/${ids.programId}`;
  const propose = async () => accepted(await manager.call('proposeCertificates', { ...ids, ...who }));
  await propose();
  const own = async () => (await Certificate.findOne({ courseId: program._id }).sort('-issuedAt').lean())!;
  const { _id } = await own();
  const approve = () => rectorate.call('approveProposal', { id: _id });
  const reject = (reason: string) => rectorate.call('rejectProposal', { id: _id, reason });
  return { professor, manager, student, rectorate, courses, ids, base, propose, own, _id, approve, reject, page: `/rectorate/${_id}` };
}

test('un programa no vale hasta que el rectorado lo aprueba', async () => {
  const { manager, student, rectorate, ids, base, own, _id, approve, reject, page } = await proposal();
  assert.equal((await own()).status, 'proposed');
  const before = await verifyPage(_id);
  assert.match(before, /pendiente de aprobar/);
  assert.doesNotMatch(before, /Ana García/);
  for (const file of ['pdf', 'credential']) await student.get(`/certificates/${_id}/${file}`).expect(409);
  assert.match(await student.page('/student'), /Pendiente del rectorado/);
  assert.doesNotMatch(await student.page('/student/certificates'), /Programa X/);
  assert.match(await manager.page(base), /Pendiente del rectorado/);
  refused(await manager.call('revokeProgramCertificate', { ...ids, certificateId: _id, reason: 'x' }), /ya registrado/);

  await rectorate.get('/').expect('Location', '/rectorate');
  assert.match(await rectorate.page('/rectorate'), /Ana García[\s\S]*Programa X[\s\S]*Elena Vega/);
  assert.match(await rectorate.page(page), /Uno[\s\S]*Auténtico[\s\S]*Aprobar certificado/);
  accepted(await rectorate.submit(page, 'Aprobar certificado'), '/rectorate');
  const certificate = await own();
  assert.deepEqual([certificate.status, certificate.approverName], ['issued', 'Isabel Montes']);
  assert.notEqual(certificate.approvalTx, certificate.ledgerTx);
  assert.match(await verifyPage(_id), /Certificado auténtico[\s\S]*Por el rectorado, el/);
  await student.get(`/certificates/${_id}/pdf`).expect(200);
  for (const again of [approve(), reject('x')]) refused(await again, /ya está resuelta/);
  assert.match(await rectorate.page('/rectorate'), /Últimas decisiones/);
  assert.match(await manager.page(`/school/${ids.schoolId}/activity`), /Aprobado por el rectorado[\s\S]*Propuesto al rectorado/);
});

test('un rechazo explica el motivo y permite proponer otra vez', async () => {
  const { manager, rectorate, ids, base, propose, own, _id, reject, page } = await proposal();
  refused(await reject(''), /campo obligatorio/);
  accepted(await rectorate.submit(page, 'Rechazar propuesta', { reason: 'Falta un apellido' }), '/rectorate');
  assert.match(await verifyPage(_id), /Certificado no aprobado/);
  assert.match(await manager.page(base), /Falta un apellido[\s\S]*Listo para proponer/);
  for (const url of ['certificates?status=rejected', 'activity']) {
    assert.match(await manager.page(`/school/${ids.schoolId}/${url}`), /Falta un apellido/);
  }
  await propose();
  const second = await own();
  assert.notEqual(second._id, _id);
  accepted(await rectorate.call('approveProposal', { id: second._id }));
  assert.match(await verifyPage(second._id), /Certificado auténtico/);
});

test('solo aprueba el rectorado, y nadie su propia propuesta', async () => {
  const { professor, manager, student, own, _id, approve, page } = await proposal();
  for (const person of [professor, manager, student]) {
    for (const url of ['/rectorate', page]) await person.get(url).expect(404);
    for (const action of ['approveProposal', 'rejectProposal']) denied(await person.call(action, { id: _id, reason: 'x' }));
  }
  // Aunque la responsable entre también en el rectorado, no puede dar las dos firmas.
  await Approver.create({ email: 'elena.vega@example.com', name: 'Elena Vega', userId: 'demo-responsable' });
  assert.doesNotMatch(await manager.page(page), /Aprobar certificado/);
  refused(await manager.call('approveProposal', { id: _id }), /otra persona del rectorado/);
  assert.equal((await own()).status, 'proposed');
  await Approver.deleteMany({});
  denied(await approve()); // perder el cargo surte efecto al momento
});

test('no se aprueba si los datos cambian o un curso deja de valer', async () => {
  const { professor, rectorate, courses, own, _id, approve, reject, page } = await proposal();
  await Certificate.updateOne({ _id }, { studentName: 'Otra Persona' });
  assert.match(await rectorate.page(page), /no coinciden con los que propuso/);
  refused(await approve(), /no coinciden/);
  await Certificate.updateOne({ _id }, { studentName: 'Ana García' });
  const courseId = String(courses[0]._id);
  const part = (await Certificate.findOne({ courseId }).lean())!;
  accepted(await professor.call('revokeCertificate', { courseId, certificateId: part._id, reason: 'Error' }));
  assert.doesNotMatch(await rectorate.page(page), /Aprobar certificado/);
  refused(await approve(), /no es fiable o no está en vigor/);
  assert.equal((await own()).status, 'proposed');
  accepted(await reject('Curso revocado'));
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
  const { rectorate, own, _id, approve, reject, page } = await proposal();
  t.mock.method(console, 'error', () => {});
  const silent = t.mock.method(ledger(), 'read', async () => { throw new Error('caído'); });
  assert.match(await rectorate.page(page), /no responde[\s\S]*Sin comprobar/);
  silent.mock.restore();
  const down = t.mock.method(ledger(), 'approve', async () => { throw new Error('caído'); });
  refused(await approve(), /no responde/);
  assert.equal((await own()).status, 'proposed');
  down.mock.restore();
  await ledger().approve(_id, (await own()).hash); // llegó al registro, pero no a MongoDB
  refused(await reject('x'), /consta como aprobada/);
  accepted(await approve());
  assert.equal((await own()).status, 'issued');
  assert.equal(await Activity.countDocuments({ action: 'approved' }), 1);
});
