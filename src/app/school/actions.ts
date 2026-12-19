'use server';

import { requireManager, requireProgram, requireSchoolCourse } from '@/access';
import { attempt, field, fields, flash, issueSelected, onLedger, record, replaceCertificate, type ActionState } from '@/actions';
import { container } from '@/container';
import { AppError } from '@/errors';
import { Activity, Certificate, Course, Program, School, Staff, Student } from '@/models';
import { candidatesOf, coursesIn } from '@/services/programs';
import { canRenew, isOpen, reviewOf, stamp } from '@/learning';
import type { Program as ProgramDoc, School as SchoolDoc } from '@/types';
import { email, personName, text } from '@/validation';

const managerOf = (form: FormData) => requireManager(field(form, 'schoolId'));
const programOf = (form: FormData) => requireProgram(field(form, 'schoolId'), field(form, 'programId'));

export async function assignProfessor(_: ActionState, form: FormData) {
  return attempt(async () => {
    const { school, course, managerName } = await requireSchoolCourse(field(form, 'schoolId'), field(form, 'courseId'));
    const next = await Staff.findOne({ schoolId: school._id, userId: field(form, 'userId') || '-' }).lean();
    if (!next) throw new AppError(400, 'Elige un profesor de la escuela.');
    await Course.updateOne({ _id: course._id }, { professorId: next.userId, professorName: next.name });
    await record(course._id, managerName, [{ action: 'assigned' }]);
    await flash('Ahora el curso lo imparte {name}. Los certificados ya emitidos no cambian.', { name: next.name });
    return `/school/${school._id}/courses/${course._id}`;
  });
}

/** Aprueba o devuelve los datos académicos que ha propuesto el profesor, justo los que se han leído. */
export async function decideLearning(_: ActionState, form: FormData) {
  return attempt(async () => {
    const { user, school, course, managerName } = await requireSchoolCourse(field(form, 'schoolId'), field(form, 'courseId'));
    const accept = field(form, 'decision') === 'approve';
    const state = reviewOf(course);
    if (course.professorId === user.id) {
      throw new AppError(403, 'No puedes revisar los datos de un curso que impartes: debe hacerlo otro responsable.');
    }
    if (state === 'none' || state === 'approved') throw new AppError(409, 'No hay datos académicos por revisar.');
    const reason = accept ? '' : text(form.get('reason'), 'Motivo', 200);
    const changed = new AppError(409, 'El profesor ha cambiado los datos mientras los revisabas. Vuelve a abrir esta página.');
    if (field(form, 'sentAt') !== stamp(course.learningSentAt)) throw changed;
    const { matchedCount } = await Course.updateOne(
      { _id: course._id, professorId: course.professorId, learningSentAt: course.learningSentAt ?? { $exists: false } },
      accept
        ? { $set: { approved: { learning: course.learning!, by: managerName, byId: user.id, at: new Date() } }, $unset: { learningReturned: 1, returnedByCommission: 1 } }
        : { $set: { learningReturned: reason }, $unset: { returnedByCommission: 1 } },
    );
    if (!matchedCount) throw changed;
    await record(course._id, managerName, [{ action: accept ? 'detailsApproved' : 'detailsReturned' }]);
    await container().notices.learningDecided(course, reason);
    await flash(accept && course.micro ? 'Microcredencial avalada. Ahora decide la Comisión.' : accept ? 'Datos académicos aprobados. Saldrán en los certificados que se emitan desde ahora.' : 'Datos académicos devueltos al profesor.');
    return `/school/${school._id}/courses/${course._id}`;
  });
}

/** Pide a la Comisión que renueve una microcredencial que caduca o ha caducado. */
export async function askRenewal(_: ActionState, form: FormData) {
  return attempt(async () => {
    const { user, school, course, managerName } = await requireSchoolCourse(field(form, 'schoolId'), field(form, 'courseId'));
    if (course.professorId === user.id) {
      throw new AppError(403, 'No puedes pedir la renovación de una microcredencial que impartes: debe hacerlo otro responsable.');
    }
    if (!canRenew(course)) throw new AppError(409, 'Esta microcredencial no se puede renovar ahora.');
    const { modifiedCount } = await Course.updateOne(
      { _id: course._id, 'approved.at': course.approved!.at, renewalAt: { $exists: false } },
      { $set: { renewalAt: new Date(), 'approved.by': managerName, 'approved.byId': user.id, 'approved.at': new Date() } },
    );
    if (!modifiedCount) throw new AppError(409, 'Esta microcredencial no se puede renovar ahora.');
    await record(course._id, managerName, [{ action: 'renewalAsked' }]);
    await flash('Renovación solicitada. Ahora decide la Comisión.');
    return `/school/${school._id}/courses/${course._id}`;
  });
}

export async function addStaff(_: ActionState, form: FormData) {
  return attempt(async () => {
    const { school, managerName } = await managerOf(form);
    const person = { name: personName(form.get('name')), email: email(form.get('email')) };
    // Si ya imparte en otra escuela, su cuenta se reconoce sin esperar a que vuelva a entrar.
    const known = await Staff.findOne({ email: person.email, userId: { $ne: null } }).lean();
    const { upsertedCount } = await Staff.updateOne({ schoolId: school._id, email: person.email }, {
      $setOnInsert: { name: person.name, addedBy: managerName, ...(known && { userId: known.userId }) },
    }, { upsert: true });
    if (!upsertedCount) throw new AppError(409, 'Ese correo ya está en la escuela.');
    await flash('{name} ya puede crear cursos en esta escuela.', { name: person.name });
    return `/school/${school._id}/staff`;
  });
}

export async function removeStaff(_: ActionState, form: FormData) {
  return attempt(async () => {
    const { school } = await managerOf(form);
    const id = field(form, 'staffId');
    const person = /^[0-9a-f]{24}$/.test(id)
      && await Staff.findOneAndDelete({ _id: id, schoolId: school._id, manager: false }).lean();
    if (!person) throw new AppError(409, 'A los responsables solo los puede quitar la universidad.');
    await flash('{name} ya no puede entrar en los cursos de esta escuela.', { name: person.name });
    return `/school/${school._id}/staff`;
  });
}

export async function addDegree(_: ActionState, form: FormData) {
  return attempt(async () => {
    const { school } = await managerOf(form);
    const name = text(form.get('name'), 'Nombre', 120);
    const added = await School.updateOne({ _id: school._id, 'degrees.name': { $ne: name } }, { $push: { degrees: { name } } });
    if (!added.modifiedCount) throw new AppError(409, 'Esa carrera ya está en la escuela.');
    await flash('Carrera añadida.');
    return `/school/${school._id}/degrees`;
  });
}

export async function removeDegree(_: ActionState, form: FormData) {
  return attempt(async () => {
    const { school } = await managerOf(form);
    const degree = school.degrees.find(({ _id }) => String(_id) === field(form, 'degreeId'));
    if (!degree) throw new AppError(404, 'La carrera no existe.');
    if (await Course.exists({ degreeIds: degree._id }) || await Program.exists({ degreeId: degree._id })) {
      throw new AppError(409, 'No se puede quitar: hay cursos o programas de esa carrera.');
    }
    await School.updateOne({ _id: school._id }, { $pull: { degrees: { _id: degree._id } } });
    await Student.updateMany({ degreeId: degree._id }, { $unset: { degreeId: 1 } });
    await flash('Carrera quitada.');
    return `/school/${school._id}/degrees`;
  });
}

async function programDetails(form: FormData, school: SchoolDoc, program?: ProgramDoc) {
  const known = new Set(program && coursesIn([program]).map(String));
  const courses = (await Course.find({ schoolId: school._id }).sort('name').lean())
    .filter((course) => isOpen(course) || known.has(String(course._id)));
  const chosen = (kind: string) => courses.filter(({ _id }) => field(form, `course_${_id}`) === kind).map(({ _id }) => _id);
  const [required, optional] = [chosen('required'), chosen('optional')];
  const optionalCount = optional.length ? Number(field(form, 'optionalCount')) : 0;
  if (optional.length && !(Number.isInteger(optionalCount) && optionalCount >= 1 && optionalCount <= optional.length)) {
    throw new AppError(400, 'Los optativos exigidos deben estar entre 1 y {max}.', { max: optional.length });
  }
  if (required.length + optionalCount < 2) throw new AppError(400, 'Un programa necesita al menos dos cursos.');
  const degreeId = field(form, 'degreeId');
  const degree = school.degrees.find(({ _id }) => String(_id) === degreeId);
  if (degreeId && !degree) throw new AppError(400, 'Alguna carrera no es de esta escuela.');
  return {
    name: text(form.get('name'), 'Nombre', 120),
    description: text(form.get('description'), 'Descripción', 300),
    degreeId: degree?._id ?? null,
    required,
    optional,
    optionalCount,
  };
}

export async function createProgram(_: ActionState, form: FormData) {
  return attempt(async () => {
    const { school, managerName } = await managerOf(form);
    const program = await Program.create({ ...(await programDetails(form, school)), schoolId: school._id });
    await record(program._id, managerName, [{ action: 'programCreated' }]);
    return `/school/${school._id}/programs/${program._id}`;
  });
}

export async function editProgram(_: ActionState, form: FormData) {
  return attempt(async () => {
    const { school, program, managerName } = await programOf(form);
    await Program.updateOne({ _id: program._id }, await programDetails(form, school, program));
    await record(program._id, managerName, [{ action: 'programEdited' }]);
    await flash('Programa actualizado. Los certificados ya emitidos no cambian.');
    return `/school/${school._id}/programs/${program._id}`;
  });
}

export async function deleteProgram(_: ActionState, form: FormData) {
  return attempt(async () => {
    const { school, program } = await programOf(form);
    if (await Certificate.exists({ courseId: program._id })) {
      throw new AppError(409, 'No se puede borrar: ya hay certificados o propuestas de este programa.');
    }
    await Program.deleteOne({ _id: program._id });
    await Activity.deleteMany({ courseId: program._id });
    await flash('Programa borrado.');
    return `/school/${school._id}/programs`;
  });
}

/** Envía al rectorado las propuestas que el responsable ha revisado. */
export async function proposeCertificates(_: ActionState, form: FormData) {
  return attempt(async () => {
    const { user, school, program, managerName } = await programOf(form);
    const selected = fields(form, 'student');
    if (!selected.length) throw new AppError(400, 'Marca al menos un alumno.');
    const chosen = new Map((await candidatesOf(program)).filter(({ student }) => selected.includes(student._id))
      .map((row) => [row.student._id, row]));
    const entries = await issueSelected(form, [...chosen.values()].map(({ student }) => student), (student) => {
      const { finished, parts } = chosen.get(student._id)!;
      return container().certificates.proposeProgram({
        student, program, school, managerId: user.id, managerName, parts: finished ? parts : null,
      });
    }, 'proposed');
    await record(program._id, managerName, entries);
    return `/school/${school._id}/programs/${program._id}`;
  });
}

export async function revokeProgramCertificate(_: ActionState, form: FormData) {
  return attempt(async () => {
    const { school, program, managerName } = await programOf(form);
    const reason = text(form.get('reason'), 'Motivo', 200);
    const certificate = await Certificate.findOne({ _id: field(form, 'certificateId'), courseId: program._id }).lean();
    if (!certificate) throw new AppError(404, 'El certificado no existe.');
    await onLedger(() => container().certificates.revoke(certificate, reason));
    await record(program._id, managerName, [{ action: 'revoked', studentId: certificate.studentId, certificateId: certificate._id }]);
    await flash('Certificado de {name} revocado.', { name: certificate.studentName });
    return `/school/${school._id}/programs/${program._id}`;
  });
}

/** Propone otro certificado del programa con los datos corregidos y revoca el anterior. */
export async function correctProgramCertificate(_: ActionState, form: FormData) {
  return attempt(async () => {
    const { user, school, program, managerName } = await programOf(form);
    const reason = text(form.get('reason'), 'Motivo', 200);
    const row = (await candidatesOf(program)).find(({ certificate }) => certificate?._id === field(form, 'certificateId'));
    if (!row?.certificate) throw new AppError(404, 'El certificado no existe.');
    const { certificate, student, finished, parts } = row;
    const details = await onLedger(() => container().certificates.forProgram({
      student, program, school, managerId: user.id, managerName, parts: finished ? parts : null,
    }));
    await replaceCertificate({ form, certificate, student, details, reason, by: managerName });
    return `/school/${school._id}/programs/${program._id}`;
  });
}
