
import type { Types } from 'mongoose';
import { Certificate as Certificates, Student as Students } from '../models/index.ts';
import type { Certificate, Program } from '../types.ts';

/** Avance de un alumno en un programa: solo cuentan los cursos con certificado en vigor. */
export function progressOf(program: Program, certificates: Certificate[]) {
  const byCourse = new Map(certificates.filter(({ status }) => status === 'issued')
    .map((certificate) => [String(certificate.courseId), certificate]));
  const completed = (ids: Types.ObjectId[]) => ids.map((id) => byCourse.get(String(id))).filter((item) => item !== undefined);
  const [required, optional] = [completed(program.required), completed(program.optional)];
  const counted = Math.min(optional.length, program.optionalCount);
  const done = required.length + counted;
  const total = program.required.length + program.optionalCount;
  return { done, total, finished: done === total, parts: [...required, ...optional] };
}

export const coursesIn = (programs: Program[]) => programs.flatMap(({ required, optional }) => [...required, ...optional]);

/** Alumnos con algún curso del programa certificado, primero los que ya pueden recibir el suyo. */
export async function candidatesOf(program: Program) {
  const [done, own, rejected] = await Promise.all([
    Certificates.find({ courseId: { $in: coursesIn([program]) }, active: true }).lean(),
    Certificates.find({ courseId: program._id, active: true }).lean(),
    Certificates.find({ courseId: program._id, status: 'rejected' }).sort('decidedAt').lean(),
  ]);
  const ids = [...new Set([...done, ...own].map(({ studentId }) => studentId))];
  const students = await Students.find({ _id: { $in: ids } }).lean();
  const lastRejected = new Map(rejected.map((certificate) => [certificate.studentId, certificate]));
  const inForce = new Set(done.filter(({ status }) => status === 'issued').map(({ _id }) => _id));
  return students.map((student) => {
    const progress = progressOf(program, done.filter(({ studentId }) => studentId === student._id));
    const certificate = own.find(({ studentId }) => studentId === student._id);
    const issued = certificate?.status === 'issued' ? certificate : null;
    const proposed = certificate?.status === 'proposed';
    return {
      student,
      ...progress,
      certificate: issued,
      proposed,
      rejected: certificate ? undefined : lastRejected.get(student._id),
      pending: certificate?.status === 'pending' ? certificate : null,
      // Alguno de sus cursos ha dejado de estar en vigor después.
      affected: Boolean(issued?.parts.some(({ certificateId }) => !inForce.has(certificateId))),
      ready: progress.finished && !issued && !proposed,
    };
  }).sort((a, b) => Number(b.ready) - Number(a.ready) || Number(b.affected) - Number(a.affected)
    || (a.student.displayName ?? '').localeCompare(b.student.displayName ?? '', 'es'));
}
