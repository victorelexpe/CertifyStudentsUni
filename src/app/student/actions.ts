'use server';

import { requireStudent } from '@/access';
import { attempt, field, flash, type ActionState } from '@/actions';
import { AppError } from '@/errors';
import { Activity, Certificate, Course, Enrollment, School, Session, Student } from '@/models';
import { enroll } from '@/services/roster';
import { signOut } from '@/session';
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
    const displayName = personName(form.get('displayName'));
    if (await Certificate.exists({ studentId: student._id, active: true })) {
      throw new AppError(409, 'No puedes cambiar tu nombre mientras tengas certificados en vigor.');
    }
    await Student.updateOne({ _id: student._id }, { displayName });
    await flash('Nombre guardado.');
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

export async function deleteAccount() {
  return attempt(async () => {
    const { _id: studentId } = await requireStudent();
    await Enrollment.deleteMany({ studentId });
    await Certificate.deleteMany({ studentId });
    await Activity.updateMany({ studentId }, { $unset: { studentId: 1 } });
    await Student.deleteOne({ _id: studentId });
    await Session.deleteMany({ 'user.id': studentId }); // también las abiertas en otros dispositivos
    await signOut();
    return '/';
  });
}
