import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { Certificate, Course, Enrollment, Program, School, Student } from '../src/models/index.ts';
import { hashCertificate } from '../src/services/certificates.ts';
import { accepted, context, courseForm, courseWithStudent, denied, login, refused, verifyPage } from './helpers.ts';

const academic = {
  hours: 75, ects: '3', level: 6, mode: 'blended', assessment: 'Prácticas y examen', outcomes: 'Diseñar una red\r\n\r\n  Configurar un cortafuegos ',
};
const LEARNING = {
  hours: 75, ects: 3, level: 6, mode: 'blended', assessment: 'Prácticas y examen', outcomes: ['Diseñar una red', 'Configurar un cortafuegos'],
};
const payload = (jwt: string) => JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString());

async function academicCourse() {
  const setup = await courseWithStudent(1);
  accepted(await setup.professor.submit(`${setup.base}/edit`, 'Guardar cambios', academic), setup.base);
  const manager = await login('demo-responsable');
  const review = `/school/${context.first._id}/courses/${setup.courseId}`;
  const approve = async () => accepted(await manager.submit(review, 'Aprobar datos'), review);
  return { ...setup, manager, review, approve };
}

/* Datos académicos */

test('el curso exige los datos académicos completos, y coherentes con los créditos', async () => {
  const professor = await login('demo-profesora');
  const create = (extra = {}) => professor.call('createCourse', courseForm({ ...academic, ...extra }));
  for (const [extra, reason] of [
    [{ hours: '' }, /Horas de trabajo/], [{ hours: 2.5 }, /Horas de trabajo/], [{ ects: 1.3 }, /enteros o medios/], [{ ects: -1 }, /enteros o medios/],
    [{ hours: 74 }, /entre 75 y 90 horas/], [{ hours: 91 }, /entre 75 y 90 horas/], [{ level: 3 }, /nivel/], [{ mode: 'toString' }, /modalidad/],
    [{ assessment: '' }, /evaluación: campo obligatorio/], [{ outcomes: ' ' }, /al menos un resultado/],
    [{ outcomes: Array(9).fill('x').join('\n') }, /como mucho 8/], [{ outcomes: 'x'.repeat(161) }, /máximo 160/],
  ] as const) refused(await create(extra), reason);
  assert.equal(await Course.countDocuments(), 0);
  accepted(await create());
  accepted(await create({ ects: '', hours: 10 }));
  accepted(await create({ ects: '1,5', hours: 40 }));
  const courses = await Course.find().sort('_id').lean();
  assert.deepEqual(courses.map(({ learning }) => learning!.ects), [3, undefined, 1.5]);
  assert.deepEqual(courses[0].learning, LEARNING);

  // Si se vacían todos, el curso deja de tenerlos.
  accepted(await professor.call('editCourse', { courseId: String(courses[0]._id), ...courseForm() }));
  assert.equal((await Course.findById(courses[0]._id).lean())!.learning, undefined);
});

test('el certificado copia los datos académicos y la huella los protege', async () => {
  const { professor, student, courseId, base, progress, issue, approve } = await academicCourse();
  await approve();
  await progress(1);
  assert.match(await professor.page(`${base}/issue?student=demo-ana`), /75 horas · 3 ECTS · Nivel 6 EQF · Semipresencial/);
  accepted(await issue());
  accepted(await professor.call('editCourse', { courseId, ...courseForm({ ...academic, hours: 90, tasks: undefined }) }));
  const { _id, learning, learningApprovedAt } = (await Certificate.findOne().lean())!;
  assert.deepEqual(learning, LEARNING); // editar el curso no cambia lo emitido
  const page = await verifyPage(_id);
  for (const text of ['Certificado auténtico', '75 horas (3 ECTS)', '6 del Marco Europeo', 'Prácticas y examen', 'Configurar un cortafuegos']) {
    assert.ok(page.includes(text), text);
  }
  assert.match((await student.get(`/verify/${_id}?lang=en`).redirects(1)).text, /Learning outcomes/);
  for (const change of [
    { 'learning.hours': 300 }, { 'learning.ects': 12 }, { 'learning.level': 8 }, { 'learning.mode': 'online' },
    { 'learning.assessment': 'Otra' }, { 'learning.outcomes': ['Todo'] },
    { learningApprovedAt: new Date(0) },
  ]) {
    await Certificate.updateOne({ _id }, { $set: change });
    assert.match(await verifyPage(_id), /Certificado no fiable/, JSON.stringify(change));
    await Certificate.updateOne({ _id }, { $set: { learning, learningApprovedAt } });
  }
  await Certificate.updateOne({ _id }, { $unset: { learningApprovedAt: 1 } });
  assert.match(await verifyPage(_id), /Certificado no fiable/);
  await Certificate.updateOne({ _id }, { $set: { learningApprovedAt }, $unset: { learning: 1 } });
  assert.match(await verifyPage(_id), /Certificado no fiable/);
});

test('las credenciales llevan los datos académicos con los vocabularios europeos', async () => {
  const { professor, student, certify, approve } = await academicCourse();
  await approve();
  const { _id } = await certify();
  const { credentialSubject } = payload((await student.get(`/certificates/${_id}/credential`).expect(200)).text);
  assert.equal(credentialSubject.creditsEarned, 3);
  assert.equal(credentialSubject.achievement.creditsAvailable, 3);
  assert.equal(credentialSubject.achievement.alignment[0].targetUrl, 'http://data.europa.eu/snb/eqf/6');
  assert.match(credentialSubject.achievement.criteria.narrative, /75 horas[\s\S]*Diseñar una red; Configurar un cortafuegos\. Datos académicos aprobados por Escuela A el /);
  const { credential } = (await professor.get(`/certificates/${_id}/europass`).expect(200)).body;
  const { specifiedBy, creditReceived, additionalNote } = credential.credentialSubject.hasClaim;
  assert.match(additionalNote.noteLiteral.es, /aprobados por Escuela A/);
  assert.equal(creditReceived.point, '3');
  assert.deepEqual([specifiedBy.type, specifiedBy.volumeOfLearning, specifiedBy.learningOutcome.length], ['Qualification', 'PT75H', 2]);
});

test('un programa suma horas y créditos, solo si la escuela los aprobó en todos sus cursos', async () => {
  const manager = await login('demo-responsable');
  const school = (await School.findById(context.first._id).lean())!;
  await Student.create({ _id: 'demo-ana', username: 'ana', email: 'ana.garcia@example.com', displayName: 'Ana García', nameConfirmed: true });
  const professor = await login('demo-profesora');
  const run = async (second?: object, approved = true) => {
    const courses = await Course.create([LEARNING, second].map((learning, index) => ({
      name: `Curso ${index}`, description: 'x', website: 'https://example.com', tasks: 1, schoolId: school._id,
      professorId: 'demo-profesora', professorName: 'Carmen Ruiz', learning,
      ...(learning && (approved || !index) && { approved: { learning, by: 'Elena Vega', at: new Date() } }),
    })) as never[], { ordered: true });
    for (const { _id: courseId } of courses) {
      await Enrollment.create({ studentId: 'demo-ana', courseId, completedTasks: 1 });
      accepted(await professor.call('issueCertificates', { courseId: String(courseId), student: 'demo-ana', 'name_demo-ana': 'Ana García' }));
    }
    const program = await Program.create({
      schoolId: school._id, name: 'P', description: 'x', required: courses.map(({ _id }) => _id), optional: [], optionalCount: 0,
    });
    accepted(await manager.call('proposeCertificates', {
      schoolId: String(school._id), programId: String(program._id), student: 'demo-ana', 'name_demo-ana': 'Ana García',
    }));
    return (await Certificate.findOne({ courseId: program._id }).lean())!;
  };
  const both = await run({ ...LEARNING, hours: 50, ects: 1.5 });
  assert.deepEqual(both.learning, { hours: 125, ects: 4.5, outcomes: [] });
  assert.equal(both.status, 'proposed');
  assert.deepEqual((await run({ ...LEARNING, ects: undefined })).learning, { hours: 150, outcomes: [] });
  assert.equal((await run()).learning, undefined);
  assert.equal((await run(LEARNING, false)).learning, undefined);
});

test('los certificados anteriores conservan su huella', () => {
  const old = {
    _id: 'x', studentName: 'Ana', courseName: 'Redes', courseDescription: 'd', completedTasks: 2, professorName: 'C',
    issuer: 'UPM', issuedAt: new Date(0), salt: 's',
  };
  const sha = (fields: unknown[]) => createHash('sha256').update(JSON.stringify(fields)).digest('hex');
  const common = ['x', 'Ana', 'Redes', 'd', 2, 'C', 'UPM', '1970-01-01T00:00:00.000Z', 's'];
  assert.equal(hashCertificate(old), sha(['certificado-v1', ...common]));
  assert.equal(hashCertificate({ ...old, school: 'E' }), sha(['certificado-v2', ...common, 'E']));
  const parts = [{ certificateId: 'a', courseName: 'b', hash: 'c' }];
  assert.equal(hashCertificate({ ...old, school: 'E', parts }), sha(['certificado-v3', ...common, 'E', [['a', 'b', 'c']]]));
  const learning = { hours: 25, outcomes: ['o'] };
  const facts = [25, null, null, null, null, ['o']];
  assert.equal(hashCertificate({ ...old, school: 'E', learning }), sha(['certificado-v4', ...common, 'E', [], facts]));
  assert.equal(hashCertificate({ ...old, school: 'E', learning, learningApprovedAt: new Date(0) }),
    sha(['certificado-v5', ...common, 'E', [], facts, '1970-01-01T00:00:00.000Z']));
});

/* Aprobación de la escuela */

test('sin aprobar, el certificado sale sin los datos académicos', async () => {
  const { professor, manager, base, review, progress, certify } = await academicCourse();
  assert.match(await professor.page(base), /pendientes de aprobar[\s\S]*saldrán sin estos datos/);
  assert.match(await manager.page(`/school/${context.first._id}`), /Datos por aprobar/);
  assert.match(await manager.page(review), /Datos académicos por aprobar[\s\S]*75 horas/);
  await progress(1);
  const preview = await professor.page(`${base}/issue?student=demo-ana`);
  assert.match(preview, /saldrán sin estos datos/);
  assert.doesNotMatch(preview, /75 horas/);
  const { _id, learning, learningApprovedAt } = await certify();
  assert.deepEqual([learning, learningApprovedAt], [undefined, undefined]);
  assert.doesNotMatch(await verifyPage(_id), /Carga de trabajo/);
});

test('la escuela devuelve los datos con un motivo y el profesor los corrige', async () => {
  const { professor, manager, base, review, courseId } = await academicCourse();
  refused(await manager.submit(review, 'Devolver datos', { reason: ' ' }), /Motivo/);
  accepted(await manager.submit(review, 'Devolver datos', { reason: 'Faltan las prácticas' }), review);
  assert.match(await professor.page(base), /ha devuelto[\s\S]*Faltan las prácticas/);
  assert.match(await professor.page(`${base}/edit`), /Faltan las prácticas/);
  assert.match(await professor.page('/professor'), /Datos académicos devueltos/);
  // Guardar sin cambiar los datos no los vuelve a enviar.
  accepted(await professor.submit(`${base}/edit`, 'Guardar cambios', { name: 'Redes 2' }));
  assert.ok((await Course.findById(courseId).lean())!.learningReturned);
  accepted(await professor.submit(`${base}/edit`, 'Guardar cambios', { hours: 80 }));
  assert.doesNotMatch(await professor.page(base), /Faltan las prácticas/);
  accepted(await manager.submit(review, 'Aprobar datos'), review);
  assert.match(await professor.page(base), /aprobados por la escuela el/);
  const log = await professor.page(`${base}/activity`);
  assert.match(log, /Datos académicos aprobados[\s\S]*Datos académicos devueltos/);
  refused(await manager.call('decideLearning', { schoolId: String(context.first._id), courseId, decision: 'approve' }), /No hay datos/);
});

test('los cambios vuelven a revisión y mientras tanto vale la última versión aprobada', async () => {
  const { professor, manager, base, review, courseId, approve, certify } = await academicCourse();
  await approve();
  const { approved } = (await Course.findById(courseId).lean())!;
  accepted(await professor.submit(`${base}/edit`, 'Guardar cambios', { hours: 90 }));
  assert.match(await professor.page(base), /llevarán los datos aprobados el/);
  assert.match(await manager.page(review), /90 horas[\s\S]*Datos académicos aprobados[\s\S]*75 horas/);
  const { _id, learning, learningApprovedAt } = await certify();
  assert.deepEqual([learning!.hours, learningApprovedAt], [75, approved!.at]);
  assert.match(await verifyPage(_id), /Aprobados por la escuela el/);
  // Volver a lo aprobado no necesita otra revisión; quitar los datos retira también los aprobados.
  accepted(await professor.submit(`${base}/edit`, 'Guardar cambios', { hours: 75 }));
  assert.doesNotMatch(await professor.page(base), /pendientes de aprobar/);
  accepted(await professor.call('editCourse', { courseId, ...courseForm({ tasks: 1 }) }));
  assert.equal((await Course.findById(courseId).lean())!.approved, undefined);
  assert.match(await verifyPage(_id), /Certificado auténtico[\s\S]*75 horas/);
});

test('solo se aprueba lo que se ha leído, y solo lo hace otro responsable', async () => {
  const { professor, student, manager, base, courseId, progress } = await academicCourse();
  const schoolId = String(context.first._id);
  const sentAt = (await Course.findById(courseId).lean())!.learningSentAt!.toISOString();
  const decision = { schoolId, courseId, sentAt, decision: 'approve' };
  for (const person of [professor, student, await login('demo-rectorado')]) denied(await person.call('decideLearning', decision));
  denied(await manager.call('decideLearning', { ...decision, schoolId: String(context.second._id) }));

  accepted(await professor.submit(`${base}/edit`, 'Guardar cambios', { hours: 85 }));
  refused(await manager.call('decideLearning', decision), /ha cambiado los datos/);
  assert.equal((await Course.findById(courseId).lean())!.approved, undefined);

  await Course.updateOne({ _id: courseId }, { professorId: 'demo-responsable' });
  const page = await manager.page(`/school/${schoolId}/courses/${courseId}`);
  assert.doesNotMatch(page, /Aprobar datos/);
  const current = (await Course.findById(courseId).lean())!.learningSentAt!.toISOString();
  refused(await manager.call('decideLearning', { ...decision, sentAt: current }), /curso que impartes/);

  // Un curso de antes de esta revisión no guardaba cuándo se enviaron los datos.
  await Course.updateOne({ _id: courseId }, { $set: { professorId: 'demo-profesora' }, $unset: { learningSentAt: 1 } });
  await progress(1);
  const issue = { courseId, student: 'demo-ana', 'name_demo-ana': 'Ana García', approvedAt: '' };
  accepted(await manager.call('decideLearning', { ...decision, sentAt: '' }));
  refused(await professor.call('issueCertificates', issue), /ha aprobado otros datos/);
  assert.equal(await Certificate.countDocuments(), 0);
});

/* Conservar los certificados al borrar la cuenta */

test('al borrar la cuenta hay que elegir qué pasa con los certificados', async () => {
  const { student, certify } = await courseWithStudent(1);
  assert.doesNotMatch(await student.page('/student'), /Qué hacemos con tus certificados/); // aún no tiene
  const { _id } = await certify();
  refused(await student.submit('/student', 'Borrar mi cuenta'), /Elige qué hacer/);
  refused(await student.call('deleteAccount', { certificates: 'otra cosa' }), /Elige qué hacer/);
  assert.ok(await Student.exists({ _id: 'demo-ana' }));
  accepted(await student.submit('/student', 'Borrar mi cuenta', { certificates: 'delete' }), '/');
  assert.equal(await Certificate.countDocuments(), 0);
  await (await login('demo-ana')).get(`/verify/${_id}`).expect(404);
});

test('los certificados conservados se comprueban, se revocan y se recuperan al volver', async () => {
  const { professor, student, base, certify } = await courseWithStudent(1);
  const { _id } = await certify();
  accepted(await student.submit('/student', 'Borrar mi cuenta', { certificates: 'keep' }), '/');
  assert.equal(await Student.countDocuments({ _id: 'demo-ana' }), 0);
  assert.equal(await Enrollment.countDocuments(), 0);
  assert.match(await verifyPage(_id), /Certificado auténtico/);
  await student.get(`/certificates/${_id}/pdf`).expect(307); // ya no hay sesión
  assert.match(await professor.page(base), /Cuentas borradas[\s\S]*Ana García/);

  const back = await login('demo-ana');
  const { displayName, nameConfirmed } = (await Student.findById('demo-ana').lean())!;
  assert.deepEqual([displayName, nameConfirmed], ['Ana García', true]); // no puede volver con otro nombre
  await back.get(`/certificates/${_id}/pdf`).expect(200);
  accepted(await back.call('deleteAccount', { certificates: 'keep' }));

  accepted(await professor.submit(base, 'Revocar certificado', { reason: 'Error' }), base);
  assert.match(await verifyPage(_id), /Certificado revocado/);
  assert.doesNotMatch(await professor.page(base), /Cuentas borradas/);
});

test('no se conserva una propuesta sin aprobar', async () => {
  const { student, certify } = await courseWithStudent(1);
  const { _id, ...certificate } = await certify();
  await Certificate.create({ ...certificate, _id: 'propuesta', courseId: context.first._id, status: 'proposed' });
  accepted(await student.call('deleteAccount', { certificates: 'keep' }));
  assert.deepEqual(await Certificate.distinct('_id'), [_id]);
});
