import { Activity, Certificate, Student } from '../models/index.ts';
import type { Course, Student as StudentDoc } from '../types.ts';
import { AppError, isAppError } from '../errors.ts';
import { personName } from '../validation.ts';

/*
 * El nombre de los certificados lo confirma la universidad: llega con su cuenta, en la lista de un profesor
 * o lo revisa al emitir. Hasta entonces el alumno puede escribirlo. Después solo puede pedir que se corrija.
 */
export async function confirmedAmong(students: StudentDoc[]) {
  const ids = students.map(({ _id }) => _id);
  // Las cuentas anteriores a esta regla se dan por confirmadas si ya tienen certificados.
  const certified = new Set(await Certificate.distinct('studentId', { studentId: { $in: ids }, active: true }));
  return new Set(students.filter(({ _id, displayName, nameConfirmed }) => displayName && (nameConfirmed || certified.has(_id)))
    .map(({ _id }) => _id));
}
export const isConfirmed = async (student: StudentDoc) => (await confirmedAmong([student])).has(student._id);

/** Nombre de una lista. No sustituye a uno ya confirmado. */
export async function confirmFromList(student: StudentDoc, name: string) {
  if (await isConfirmed(student)) return false;
  await Student.updateOne({ _id: student._id }, { $set: { displayName: name, nameConfirmed: true }, $unset: { nameRequest: 1 } });
  return true;
}

/** Nombre que envía la universidad al entrar. Si el certificado no puede escribirlo, lo indicará el alumno. */
export async function confirmFromUniversity(studentId: string, value: string) {
  const student = value ? await Student.findById(studentId).lean() : null;
  if (!student) return;
  try {
    await confirmFromList(student, personName(value));
  } catch (error) {
    if (!isAppError(error)) throw error;
  }
}

/** Guarda el nombre o, si ya está confirmado, pide el cambio. Devuelve si queda pendiente de revisar. */
export async function changeName(student: StudentDoc, name: string) {
  if (!await isConfirmed(student)) {
    await Student.updateOne({ _id: student._id }, { displayName: name });
    return false;
  }
  if (name === student.displayName) throw new AppError(400, 'Ese es el nombre que ya tienes.');
  await Student.updateOne({ _id: student._id }, { nameRequest: { name } });
  return true;
}

/** Resuelve una petición. "name" es el que vio el profesor: si el alumno lo cambió mientras tanto, no se aplica. */
export async function resolveRequest({ course, studentId, name, accept, professorName }: {
  course: Pick<Course, '_id'>; studentId: string; name: string; accept: boolean; professorName: string;
}) {
  const pending = { _id: studentId, 'nameRequest.name': name, 'nameRequest.rejected': { $ne: true } };
  const { matchedCount } = await Student.updateOne(pending, accept
    ? { $set: { displayName: name, nameConfirmed: true }, $unset: { nameRequest: 1 } }
    : { $set: { 'nameRequest.rejected': true } });
  if (!matchedCount) throw new AppError(409, 'La petición ha cambiado. Revísala de nuevo.');
  if (accept) await Activity.create({ courseId: course._id, action: 'renamed', studentId, professorName });
}

/** Quien borró su cuenta y conservó los certificados recupera al volver el nombre que ya le confirmaron. */
export async function recoverName(studentId: string) {
  const unnamed = { _id: studentId, displayName: { $exists: false } };
  if (!await Student.exists(unnamed)) return;
  const certificate = await Certificate.findOne({ studentId, status: 'issued' }).sort('-issuedAt').lean();
  if (certificate) await Student.updateOne(unnamed, { displayName: certificate.studentName, nameConfirmed: true });
}
