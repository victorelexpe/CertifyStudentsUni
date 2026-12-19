'use server';

import { requireStudent } from '@/access';
import { attempt, field, flash, type ActionState } from '@/actions';
import { AppError } from '@/errors';
import { isOpen } from '@/learning';
import { Activity, Certificate, Course, Enrollment, Mail, Recipient, School, Session, Share, Student } from '@/models';
import { changeName } from '@/services/names';
import { enroll } from '@/services/roster';
import { signOut } from '@/session';
import type { CertificateStatus } from '@/types';
import { personName } from '@/validation';

async function chosenCourse(form: FormData) {
  const id = field(form, 'courseId');
  const course = /^[0-9a-f]{24}$/.test(id) ? await Course.findById(id).lean() : null;
  if (!course) throw new AppError(404, 'El curso no existe.');
  return course;
}

export async function saveName(_: ActionState, form: FormData) {
  return attempt(async () => {
    const student = await requireStudent();
    const asked = await changeName(student, personName(form.get('displayName')));
    await flash(asked ? 'Petición enviada. La revisará un profesor de tus cursos.' : 'Nombre guardado.');
    return '/student';
  });
}

export async function cancelNameRequest() {
  return attempt(async () => {
    const student = await requireStudent();
    await Student.updateOne({ _id: student._id }, { $unset: { nameRequest: 1 } });
    return '/student';
  });
}

export async function saveDegree(_: ActionState, form: FormData) {
  return attempt(async () => {
    const student = await requireStudent();
    const degreeId = field(form, 'degreeId');
    if (degreeId && !(/^[0-9a-f]{24}$/.test(degreeId) && await School.exists({ 'degrees._id': degreeId }))) {
      throw new AppError(404, 'La carrera no existe.');
    }
    await Student.updateOne({ _id: student._id }, degreeId ? { $set: { degreeId } } : { $unset: { degreeId: 1 } });
    await flash('Carrera guardada.');
    return '/student';
  });
}

export async function enrollMe(_: ActionState, form: FormData) {
  return attempt(async () => {
    const student = await requireStudent();
    if (!student.displayName) {
      throw new AppError(409, 'Indica tu nombre y apellidos antes de matricularte: aparecerán en el certificado.');
    }
    const course = await chosenCourse(form);
    if (!isOpen(course)) throw new AppError(409, 'Esta microcredencial no admite alumnos nuevos.');
    await enroll(student._id, course._id);
    await flash('Te has matriculado en {course}.', { course: course.name });
    return '/student';
  });
}

export async function leaveCourse(_: ActionState, form: FormData) {
  return attempt(async () => {
    const student = await requireStudent();
    const course = await chosenCourse(form);
    const removed = await Enrollment.findOneAndDelete({
      studentId: student._id, courseId: course._id, completedTasks: { $lt: course.tasks },
    });
    if (!removed) throw new AppError(409, 'No puedes darte de baja de un curso terminado.');
    await Activity.create({ courseId: course._id, action: 'left', studentId: student._id });
    await flash('Te has dado de baja de {course}.', { course: course.name });
    return '/student';
  });
}

/**
 * Borra la cuenta. El alumno decide si sus certificados desaparecen también o se pueden seguir comprobando.
 * Los que conserva mantienen el identificador de su cuenta de acceso: si vuelve a entrar, los recupera.
 */
export async function deleteAccount(_: ActionState, form: FormData) {
  return attempt(async () => {
    const { _id: studentId, email } = await requireStudent();
    const keep = field(form, 'certificates');
    const registered: CertificateStatus[] = ['issued', 'revoked'];
    if (!['keep', 'delete'].includes(keep) && await Certificate.exists({ studentId, status: { $in: registered } })) {
      throw new AppError(400, 'Elige qué hacer con tus certificados.');
    }
    await Enrollment.deleteMany({ studentId });
    await Certificate.deleteMany(keep === 'keep' ? { studentId, status: { $nin: registered } } : { studentId });
    await Share.deleteMany({ studentId });
    await Activity.updateMany({ studentId }, { $unset: { studentId: 1 } });
    await Student.deleteOne({ _id: studentId });
    await Promise.all([Mail.deleteMany({ to: email.toLowerCase() }), Recipient.deleteOne({ _id: email.toLowerCase() })]);
    await Session.deleteMany({ 'user.id': studentId }); // también las abiertas en otros dispositivos
    await signOut();
    return '/';
  });
}
