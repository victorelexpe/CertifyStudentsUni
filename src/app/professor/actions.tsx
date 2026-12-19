'use server';

import { requireCourse, requireProfessor } from '@/access';
import { attempt, field, fields, flash, issueSelected, onLedger, record, replaceCertificate, type ActionState } from '@/actions';
import { container } from '@/container';
import { AppError } from '@/errors';
import { inUse, sameLearning, stamp } from '@/learning';
import { Certificate, Course, Enrollment, Invitation, Student } from '@/models';
import { resolveRequest } from '@/services/names';
import { tasksDone } from '@/services/moodle';
import { checkRows, classOf, importRoster, previewRoster, readRoster } from '@/services/roster';
import type { Course as CourseDoc, School } from '@/types';
import { learning, taskCount, text, website } from '@/validation';
import { MoodleSource } from './MoodleSource';
import { RosterPreview, RosterSource } from './RosterForm';

/** El nombre y la descripción de una microcredencial no cambian desde que la escuela la avala. */
const isLocked = (course?: CourseDoc) => Boolean(course?.micro && (course.approved || course.authorised));

const courseDetails = (form: FormData, course?: CourseDoc) => ({
  name: isLocked(course) ? course!.name : text(form.get('name'), 'Nombre', 120),
  description: isLocked(course) ? course!.description : text(form.get('description'), 'Descripción', 300),
  website: website(form.get('website')),
  learning: learning(form, course ? course.micro : field(form, 'kind') === 'micro'),
});

/** Carreras marcadas en el formulario; solo valen las de la escuela del curso. */
function chosenDegrees(form: FormData, school?: School) {
  const chosen = new Set(fields(form, 'degree'));
  const valid = (school?.degrees ?? []).filter(({ _id }) => chosen.has(String(_id)));
  if (valid.length !== chosen.size) throw new AppError(400, 'Alguna carrera no es de esta escuela.');
  return valid.map(({ _id }) => _id);
}

const courseOf = (form: FormData) => requireCourse(field(form, 'courseId'));

export async function createCourse(_: ActionState, form: FormData) {
  return attempt(async () => {
    const { user, memberships } = await requireProfessor();
    const asked = field(form, 'school');
    const membership = memberships.find(({ school }) => String(school._id) === asked);
    if (!membership) throw new AppError(403, 'No perteneces a esa escuela.');
    const details = courseDetails(form);
    const course = await Course.create({
      ...details,
      ...(field(form, 'kind') === 'micro' && { micro: true }),
      ...(details.learning && { learningSentAt: new Date() }),
      tasks: taskCount(form.get('tasks')),
      schoolId: membership.school._id,
      degreeIds: chosenDegrees(form, membership.school),
      professorId: user.id,
      professorName: membership.name,
    });
    await record(course._id, membership.name, [{ action: 'created' }]);
    return `/professor/courses/${course._id}`;
  });
}

export async function editCourse(_: ActionState, form: FormData) {
  return attempt(async () => {
    const { course, staffName } = await courseOf(form);
    const changes = { ...courseDetails(form, course), degreeIds: chosenDegrees(form, course.school) };
    const tasks = form.has('tasks') ? taskCount(form.get('tasks')) : course.tasks;
    if (tasks !== course.tasks) {
      const top = await Enrollment.findOne({ courseId: course._id }).sort('-completedTasks').lean();
      if (top && top.completedTasks >= course.tasks) {
        throw new AppError(409, 'No se puede cambiar el número de tareas: ya hay alumnos que han terminado.');
      }
      if (top && top.completedTasks >= tasks) {
        throw new AppError(409, 'Debe haber más de {count} tareas: es lo que lleva ya un alumno.', { count: top.completedTasks });
      }
    }
    // Los datos académicos nuevos vuelven a revisión. La versión aprobada sigue en uso, salvo que se quiten.
    const renamed = course.micro && (changes.name !== course.name || changes.description !== course.description);
    const resent = changes.learning && (renamed || !sameLearning(changes.learning, course.learning));
    await Course.updateOne({ _id: course._id }, {
      $set: { ...changes, tasks, ...(resent && { learningSentAt: new Date() }) },
      ...(resent && { $unset: { learningReturned: 1, returnedByCommission: 1 } }),
      ...(!changes.learning && { $unset: { learning: 1, learningSentAt: 1, learningReturned: 1, approved: 1 } }),
    });
    await record(course._id, staffName, [{ action: 'edited' }]);
    await flash('Curso actualizado. Los certificados ya emitidos no cambian.');
    return `/professor/courses/${course._id}`;
  });
}

/** Guarda de una vez el progreso de toda la clase. Sirve también para corregir errores. */
export async function saveProgress(_: ActionState, form: FormData) {
  return attempt(async () => {
    const { course, staffName } = await courseOf(form);
    const [enrollments, locked] = await Promise.all([
      Enrollment.find({ courseId: course._id }).lean(),
      Certificate.distinct('studentId', { courseId: course._id, active: true }),
    ]);
    const changes = enrollments.flatMap(({ _id, studentId }) => {
      if (!form.has(`done_${_id}`)) return [];
      const [to, from] = [Number(field(form, `done_${_id}`)), Number(field(form, `was_${_id}`))];
      if (!Number.isInteger(to) || to < 0 || to > course.tasks) {
        throw new AppError(400, 'Las tareas completadas deben estar entre 0 y {max}.', { max: course.tasks });
      }
      return to === from || locked.includes(studentId) ? [] : [{ _id, studentId, from, to }];
    });
    // Si otra pestaña lo cambió mientras tanto, no se sobrescribe.
    const results = await Promise.all(changes.map(({ _id, from, to }) => (
      Enrollment.updateOne({ _id, completedTasks: from }, { completedTasks: to }))));
    const done = changes.filter((_change, index) => results[index].matchedCount);
    await record(course._id, staffName, done.map(({ studentId, from, to }) => ({ action: 'progress', studentId, from, to })));
    const skipped = changes.length - done.length;
    if (skipped) {
      await flash('Alumnos que habían cambiado en otra ventana y no se han tocado: {count}. Revisa los datos.', { count: skipped }, 'error');
    } else {
      await flash(done.length ? 'Progreso guardado.' : 'No había cambios que guardar.');
    }
    return `/professor/courses/${course._id}`;
  });
}

/** Emite los certificados que el profesor ha revisado y marcado. */
export async function issueCertificates(_: ActionState, form: FormData) {
  return attempt(async () => {
    const { course, staffName } = await courseOf(form);
    const selected = fields(form, 'student');
    if (!selected.length) throw new AppError(400, 'Marca al menos un alumno.');
    const details = inUse(course);
    if (form.has('approvedAt') && field(form, 'approvedAt') !== stamp(details?.authorisedAt ?? details?.learningApprovedAt)) {
      throw new AppError(409, 'La escuela ha aprobado otros datos académicos mientras revisabas. Vuelve a abrir esta página.');
    }
    const chosen = new Map((await classOf(course._id)).filter(({ student }) => selected.includes(student._id))
      .map((item) => [item.student._id, item]));
    const entries = await issueSelected(form, [...chosen.values()].map(({ student }) => student), async (student) => {
      const certificate = await container().certificates.issue({ student, course, enrollment: chosen.get(student._id)! });
      // El profesor acaba de revisar el nombre: queda confirmado.
      await Student.updateOne({ _id: student._id, displayName: student.displayName }, { nameConfirmed: true });
      return certificate;
    }, course.micro ? 'proposed' : 'issued');
    await record(course._id, staffName, entries);
    if (!course.micro) await container().notices.certificatesReady(course.name, entries.map(({ studentId }) => studentId!));
    return `/professor/courses/${course._id}`;
  });
}

/** Acepta o rechaza el cambio de nombre que pide un alumno del curso. */
export async function decideName(_: ActionState, form: FormData) {
  return attempt(async () => {
    const { course, staffName: professorName } = await courseOf(form);
    const [studentId, name, accept] = [field(form, 'studentId'), field(form, 'name'), field(form, 'decision') === 'accept'];
    if (!await Enrollment.exists({ courseId: course._id, studentId })) throw new AppError(404, 'El alumno no está en este curso.');
    await resolveRequest({ course, studentId, name, accept, professorName });
    if (!accept) await flash('Petición rechazada.');
    else if (await Certificate.exists({ studentId, active: true })) {
      await flash('Nombre cambiado a {name}. Los certificados que ya tiene conservan el anterior: pulsa «Corregir» en cada uno.', { name });
    } else await flash('Nombre cambiado a {name}.', { name });
    return `/professor/courses/${course._id}`;
  });
}

export async function revokeCertificate(_: ActionState, form: FormData) {
  return attempt(async () => {
    const { course, staffName } = await courseOf(form);
    const reason = text(form.get('reason'), 'Motivo', 200);
    const certificate = await Certificate.findOne({ _id: field(form, 'certificateId'), courseId: course._id }).lean();
    if (!certificate) throw new AppError(404, 'El certificado no existe.');
    await onLedger(() => container().certificates.revoke(certificate, reason));
    await record(course._id, staffName, [{ action: 'revoked', studentId: certificate.studentId, certificateId: certificate._id }]);
    await flash('Certificado de {name} revocado.', { name: certificate.studentName });
    return `/professor/courses/${course._id}`;
  });
}

/** Emite otro certificado con los datos corregidos y revoca el anterior. */
export async function correctCertificate(_: ActionState, form: FormData) {
  return attempt(async () => {
    const { course, staffName } = await courseOf(form);
    const reason = text(form.get('reason'), 'Motivo', 200);
    const certificate = await Certificate.findOne({ _id: field(form, 'certificateId'), courseId: course._id, status: 'issued' }).lean();
    const row = (await classOf(course._id)).find(({ student }) => student._id === certificate?.studentId);
    if (!certificate || !row) throw new AppError(404, 'El certificado no existe.');
    const details = container().certificates.forCourse({ student: row.student, course, enrollment: row });
    await replaceCertificate({ form, certificate, student: row.student, details, reason, by: staffName });
    return `/professor/courses/${course._id}`;
  });
}

/** Importa una lista. Primero muestra qué pasará con cada fila y solo cambia algo al confirmarlo. */
export async function importStudents(_: ActionState, form: FormData) {
  return attempt(async () => {
    const { course, staffName } = await courseOf(form);
    const csv = field(form, 'csv');
    if (form.get('step') === 'edit') return { view: <RosterSource csv={csv} /> };
    const roster = readRoster(csv);
    if (form.get('step') !== 'confirm') {
      return { view: <RosterPreview source={{ csv }} rows={await previewRoster(course, roster)} /> };
    }
    const result = await importRoster(course, roster, staffName);
    await flash('Matriculados: {enrolled}. Pendientes de entrar por primera vez: {invited}. Nombres confirmados: {confirmed}.', result);
    return `/professor/courses/${course._id}`;
  });
}

/** Trae de Moodle los alumnos y su avance. Como con las listas, nada cambia hasta confirmarlo. */
export async function syncMoodle(_: ActionState, form: FormData) {
  return attempt(async () => {
    const [{ course, staffName }, { user }] = [await courseOf(form), await requireProfessor()];
    const { moodle } = container();
    if (!moodle) throw new AppError(404, 'Moodle no está conectado.');
    const chosen = Number(field(form, 'moodleId'));
    if (form.get('step') === 'edit') return { view: <MoodleSource email={user.email} chosen={chosen} /> };
    if (!Number.isSafeInteger(chosen) || chosen < 1) throw new AppError(400, 'Elige un curso de Moodle.');
    const { course: source, students } = await moodle.classFor(chosen, user.email);
    if (!students.length) throw new AppError(409, 'Ese curso no tiene alumnos en Moodle.');
    const rows = checkRows(students.map(({ email, name, ...progress }) => ({ email, name, completed: tasksDone(progress, course.tasks) })));
    if (form.get('step') !== 'confirm') {
      return { view: <RosterPreview source={{ moodleId: String(chosen) }} rows={await previewRoster(course, rows)} moodle={source.name} tasks={course.tasks} /> };
    }
    const result = await importRoster(course, rows, staffName);
    await Course.updateOne({ _id: course._id }, { $set: { moodle: { ...source, syncedAt: new Date() } } });
    await record(course._id, staffName, [{ action: 'synced' }]);
    await flash('Traído de Moodle. Matriculados: {enrolled}. Pendientes de entrar por primera vez: {invited}. Avances actualizados: {advanced}.', result);
    return `/professor/courses/${course._id}`;
  });
}

export async function removeInvitation(_: ActionState, form: FormData) {
  return attempt(async () => {
    const { course } = await courseOf(form);
    const id = field(form, 'invitationId');
    if (/^[0-9a-f]{24}$/.test(id)) await Invitation.deleteOne({ _id: id, courseId: course._id });
    await flash('Alumno quitado de la lista.');
    return `/professor/courses/${course._id}/import`;
  });
}
