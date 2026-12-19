import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { Certificate, Course, Enrollment, Program, School, Student } from '../src/models/index.ts';
import { hashCertificate } from '../src/services/certificates.ts';
import { accepted, context, courseForm, courseWithStudent, login, refused, verifyPage } from './helpers.ts';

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
  return setup;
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
  const { professor, student, courseId, base, progress, issue } = await academicCourse();
  await progress(1);
  assert.match(await professor.page(`${base}/issue?student=demo-ana`), /75 horas · 3 ECTS · Nivel 6 EQF · Semipresencial/);
  accepted(await issue());
  accepted(await professor.call('editCourse', { courseId, ...courseForm({ ...academic, hours: 90, tasks: undefined }) }));
  const { _id, learning } = (await Certificate.findOne().lean())!;
  assert.deepEqual(learning, LEARNING); // editar el curso no cambia lo emitido
  const page = await verifyPage(_id);
  for (const text of ['Certificado auténtico', '75 horas (3 ECTS)', '6 del Marco Europeo', 'Prácticas y examen', 'Configurar un cortafuegos']) {
    assert.ok(page.includes(text), text);
  }
  assert.match((await student.get(`/verify/${_id}?lang=en`).redirects(1)).text, /Learning outcomes/);
  for (const change of [
    { 'learning.hours': 300 }, { 'learning.ects': 12 }, { 'learning.level': 8 }, { 'learning.mode': 'online' },
    { 'learning.assessment': 'Otra' }, { 'learning.outcomes': ['Todo'] },
  ]) {
    await Certificate.updateOne({ _id }, { $set: change });
    assert.match(await verifyPage(_id), /Certificado no fiable/, JSON.stringify(change));
    await Certificate.updateOne({ _id }, { $set: { learning } });
  }
  await Certificate.updateOne({ _id }, { $unset: { learning: 1 } });
  assert.match(await verifyPage(_id), /Certificado no fiable/);
});

test('las credenciales llevan los datos académicos con los vocabularios europeos', async () => {
  const { professor, student, certify } = await academicCourse();
  const { _id } = await certify();
  const { credentialSubject } = payload((await student.get(`/certificates/${_id}/credential`).expect(200)).text);
  assert.equal(credentialSubject.creditsEarned, 3);
  assert.equal(credentialSubject.achievement.creditsAvailable, 3);
  assert.equal(credentialSubject.achievement.alignment[0].targetUrl, 'http://data.europa.eu/snb/eqf/6');
  assert.match(credentialSubject.achievement.criteria.narrative, /75 horas[\s\S]*Diseñar una red; Configurar un cortafuegos/);
  const { credential } = (await professor.get(`/certificates/${_id}/europass`).expect(200)).body;
  const { specifiedBy, creditReceived } = credential.credentialSubject.hasClaim;
  assert.equal(creditReceived.point, '3');
  assert.deepEqual([specifiedBy.type, specifiedBy.volumeOfLearning, specifiedBy.learningOutcome.length], ['Qualification', 'PT75H', 2]);
});

test('un programa suma horas y créditos, solo si todos sus cursos los tienen', async () => {
  const manager = await login('demo-responsable');
  const school = (await School.findById(context.first._id).lean())!;
  await Student.create({ _id: 'demo-ana', username: 'ana', email: 'ana.garcia@example.com', displayName: 'Ana García', nameConfirmed: true });
  const professor = await login('demo-profesora');
  const run = async (second?: object) => {
    const courses = await Course.create([LEARNING, second].map((learning, index) => ({
      name: `Curso ${index}`, description: 'x', website: 'https://example.com', tasks: 1, schoolId: school._id,
      professorId: 'demo-profesora', professorName: 'Carmen Ruiz', learning,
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
