import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Activity, Certificate, Course, Enrollment, Mail, Program, Student } from '../src/models/index.ts';
import type { Program as ProgramDoc } from '../src/types.ts';
import { accepted, context, courseForm, courseWithStudent, denied, ledger, login, refused, verifyPage } from './helpers.ts';

const IDS = ['demo-ana', 'demo-luis', 'demo-sara'];
const academic = { hours: 50, ects: 2, level: 6, mode: 'online' as const, assessment: 'Proyecto', outcomes: ['Aplicar las WCAG'] };
const latest = async (courseId: string | ProgramDoc['_id']) => (await Certificate.findOne({ courseId, active: true }).lean())!;

/** Una microcredencial aprobada con tres certificados propuestos al rectorado. */
async function microClass() {
  const [professor, rectorate] = await Promise.all(['demo-profesora', 'demo-rectorado'].map(login));
  const now = new Date();
  const course = (await Course.create({
    name: 'Web accesible', description: 'Páginas para todos', website: 'https://example.com', tasks: 1, schoolId: context.first._id, micro: true,
    professorId: 'demo-profesora', professorName: 'Carmen Ruiz', learning: academic, learningSentAt: now,
    approved: { learning: academic, by: 'Elena Vega', byId: 'demo-responsable', at: now },
    authorised: { learning: academic, endorsedAt: now, by: 'Andrés Molina', at: now, until: new Date(now.getTime() + 86_400_000) },
  })).toObject();
  const courseId = String(course._id);
  await Student.deleteMany({});
  await Student.create(IDS.map((_id, index) => ({ _id, username: _id, email: `${_id}@example.com`, displayName: `Alumno ${index + 1}`, nameConfirmed: true })));
  await Enrollment.create(IDS.map((studentId) => ({ studentId, courseId, completedTasks: 1 })));
  accepted(await professor.call('issueCertificates', {
    courseId, student: IDS, ...Object.fromEntries(IDS.map((id, index) => [`name_${id}`, `Alumno ${index + 1}`])),
  }));
  const proposals = await Certificate.find({ courseId, status: 'proposed' }).sort('studentName').lean();
  assert.equal(proposals.length, 3);
  return { professor, rectorate, courseId, proposals, page: `/rectorate/courses/${courseId}`, ids: proposals.map(({ _id }) => _id) };
}

test('el rectorado firma juntas las propuestas de un curso y deja fuera las dudosas', async () => {
  const { rectorate, professor, courseId, page, ids } = await microClass();
  assert.match(await rectorate.page('/rectorate'), new RegExp(`3 alumnos[\\s\\S]*Web accesible[\\s\\S]*${page}`));
  assert.match(await rectorate.page(page), /Datos comunes[\s\S]*50 horas[\s\S]*Alumno 1[\s\S]*Alumno 2[\s\S]*Alumno 3/);
  for (const person of [professor, await login('demo-ana')]) {
    await person.get(page).expect(404);
    denied(await person.call('approveProposals', { certificate: ids }));
  }
  refused(await rectorate.call('approveProposals', {}), /al menos un certificado/);
  accepted(await rectorate.submit(page, 'Aprobar los marcados', { certificate: ids.slice(0, 2) }), '/rectorate');
  assert.match(await rectorate.page('/rectorate'), /2 certificados aprobados\./);
  const all = await Certificate.find({ courseId }).sort('studentName').lean();
  assert.deepEqual(all.map(({ status }) => status), ['issued', 'issued', 'proposed']);
  assert.notEqual(all[0].approvalTx, all[1].approvalTx); // cada uno con su firma
  for (const { _id } of all.slice(0, 2)) assert.match(await verifyPage(_id), /Certificado auténtico/);
  assert.equal(await Activity.countDocuments({ action: 'approved' }), 2);
  assert.equal(await Mail.countDocuments({ subject: /está listo/ }), 2);
  refused(await rectorate.call('approveProposals', { certificate: ids.slice(0, 2) }), /ya están resueltas/);
});

test('si una propuesta falla, las demás se firman', async () => {
  const { rectorate, page, ids, courseId } = await microClass();
  await Certificate.updateOne({ _id: ids[1] }, { studentName: 'Alumno 2 cambiado' });
  assert.match(await rectorate.page(page), /Los datos no coinciden con los propuestos/);
  accepted(await rectorate.call('approveProposals', { certificate: ids }));
  assert.match(await rectorate.page('/rectorate'), /2 certificados aprobados\. Alumno 2 cambiado: Los datos no coinciden/);
  assert.equal(await Certificate.countDocuments({ status: 'proposed' }), 1);
  // Los que se propusieron con otros datos se revisan aparte, y no se mezclan cursos.
  await Certificate.updateOne({ _id: ids[0] }, { status: 'proposed', courseName: 'Otro nombre' });
  assert.match(await rectorate.page(page), /datos distintos/);
  const { _id, ...copy } = (await Certificate.findById(ids[1]).lean())!;
  await Certificate.create({ ...copy, _id: `${_id}-x`, courseId: context.first._id });
  refused(await rectorate.call('approveProposals', { certificate: [ids[1], `${_id}-x`] }), /mismo curso/);
  await rectorate.get(`/rectorate/courses/${context.second._id}`).expect('Location', '/rectorate');
  assert.equal(await Certificate.countDocuments({ courseId, status: 'issued' }), 1);
});

test('corregir un certificado emite otro y el antiguo lleva al nuevo', async () => {
  const { professor, student, courseId, base, certify, revoke } = await courseWithStudent();
  const old = await certify();
  const page = `${base}/correct/${old._id}`;
  assert.match(await professor.page(base), /\/correct\//);
  assert.match(await professor.page(page), /Los datos de ahora son los mismos/);
  accepted(await student.call('saveName', { displayName: 'Ana García López' }));
  accepted(await professor.submit(base, 'Aceptar cambio'));
  assert.match(await professor.page(page), /Qué cambia[\s\S]*Ana García<[\s\S]*Ana García López/);
  refused(await professor.submit(page, 'Sustituir certificado', { reason: '' }), /campo obligatorio/);
  refused(await professor.submit(page, 'Sustituir certificado', { reason: 'x', reviewed: 'otro' }), /han cambiado mientras revisabas/);
  assert.equal((await Certificate.findById(old._id).lean())!.status, 'issued');
  accepted(await professor.submit(page, 'Sustituir certificado', { reason: 'Faltaba un apellido' }), base);

  const next = await latest(courseId);
  assert.deepEqual([next.status, next.studentName], ['issued', 'Ana García López']);
  assert.equal((await ledger().read(old._id))!.status, 'REVOKED');
  const replaced = await verifyPage(old._id);
  assert.match(replaced, /Certificado sustituido/);
  assert.match(replaced, new RegExp(`/verify/${next._id}`));
  const fresh = await verifyPage(next._id);
  assert.match(fresh, /Certificado auténtico/);
  assert.ok(!fresh.includes(old._id)); // el nuevo no delata el nombre anterior
  assert.match(await student.page('/student/certificates'), /Sustituido para corregirlo[\s\S]*Faltaba un apellido/);
  assert.match(await professor.page(`${base}/activity`), /Certificado sustituido/);
  assert.equal(await Mail.countDocuments({ subject: /Hemos corregido/ }), 1);
  await professor.get(page).expect('Location', base);

  // Si después se revoca el nuevo, el antiguo deja de enlazarlo.
  accepted(await revoke(next._id));
  assert.match(await verifyPage(old._id), /Certificado revocado/);
  const other = await login('demo-profesor');
  denied(await other.call('correctCertificate', { courseId, certificateId: next._id, reason: 'x' }));
});

test('una revocación normal no enlaza el certificado que se emita después', async () => {
  const { courseId, certify, revoke, issue } = await courseWithStudent();
  const old = await certify();
  accepted(await revoke(old._id));
  accepted(await issue());
  const page = await verifyPage(old._id);
  assert.match(page, /Certificado revocado/);
  assert.ok(!page.includes((await latest(courseId))._id));
});

test('si el registro falla a mitad de una corrección, se puede terminar', async (t) => {
  const { professor, courseId, base, certify, issue } = await courseWithStudent();
  const old = await certify();
  accepted(await professor.call('editCourse', { ...courseForm({ name: 'Redes y sistemas' }), courseId }));
  t.mock.method(console, 'error', () => {});
  const down = t.mock.method(ledger(), 'issue', async () => { throw new Error('caído'); });
  accepted(await professor.submit(`${base}/correct/${old._id}`, 'Sustituir certificado', { reason: 'Nombre del curso' }));
  down.mock.restore();
  assert.match(await professor.page(base), /ya está revocado, pero el nuevo no se ha podido registrar[\s\S]*Falta registrarlo/);
  assert.match(await verifyPage(old._id), /Certificado revocado/);
  accepted(await issue());
  const next = await latest(courseId);
  assert.equal(next.courseName, 'Redes y sistemas');
  assert.match(await verifyPage(old._id), new RegExp(`Certificado sustituido[\\s\\S]*${next._id}`));
});

test('corregir un curso permite corregir después su programa, con la firma del rectorado', async () => {
  const { professor, student, courseId, base, certify } = await courseWithStudent();
  const [manager, rectorate] = await Promise.all(['demo-responsable', 'demo-rectorado'].map(login));
  const part = await certify();
  const program = await Program.create({ schoolId: context.first._id, name: 'Programa X', description: 'Un curso', required: [courseId] });
  const ids = { schoolId: String(context.first._id), programId: String(program._id) };
  const home = `/school/${ids.schoolId}/programs/${ids.programId}`;
  accepted(await manager.call('proposeCertificates', { ...ids, student: 'demo-ana', 'name_demo-ana': 'Ana García' }));
  const old = await latest(program._id);
  accepted(await rectorate.call('approveProposal', { id: old._id }));

  accepted(await student.call('saveName', { displayName: 'Ana García López' }));
  accepted(await professor.submit(base, 'Aceptar cambio'));
  assert.match(await manager.page(`${home}/correct/${old._id}`), /a otro nombre/); // primero, el curso
  assert.match(await professor.page(`${base}/correct/${part._id}`), /Forma parte del certificado de un programa/);
  accepted(await professor.submit(`${base}/correct/${part._id}`, 'Sustituir certificado', { reason: 'Nombre' }));
  assert.match(await manager.page(home), /Decide si lo corriges o lo revocas/);
  assert.match(await manager.page(`${home}/correct/${old._id}`), /Ana García López[\s\S]*Todos con su certificado en vigor/);
  accepted(await manager.submit(`${home}/correct/${old._id}`, 'Sustituir certificado', { reason: 'Nombre' }), home);

  const next = await latest(program._id);
  assert.equal(next.status, 'proposed');
  assert.match(await verifyPage(old._id), /Certificado revocado/); // el nuevo todavía no vale
  assert.match(await rectorate.page(`/rectorate/${next._id}`), /Corrige a uno anterior/);
  accepted(await rectorate.call('approveProposal', { id: next._id }));
  assert.match(await verifyPage(old._id), new RegExp(`Certificado sustituido[\\s\\S]*${next._id}`));
  assert.equal(await Mail.countDocuments({ subject: /Hemos corregido tu certificado de «Programa X»/ }), 1);
});
