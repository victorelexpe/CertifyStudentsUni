import { Activity, Certificate, Student } from '../models/index.ts';
import type { Action, Course, Program } from '../types.ts';

export const PAGE = 50;
const ACTIONS: Record<Action, string> = {
  created: 'Curso creado',
  edited: 'Curso editado',
  assigned: 'Cambio de profesor',
  imported: 'Lista importada',
  synced: 'Alumnos y avance traídos de Moodle',
  enrolled: 'Matrícula',
  left: 'Baja',
  progress: 'Progreso',
  issued: 'Certificado emitido',
  revoked: 'Certificado revocado',
  corrected: 'Certificado sustituido',
  renamed: 'Nombre corregido',
  programCreated: 'Programa creado',
  programEdited: 'Programa editado',
  proposed: 'Propuesto al rectorado',
  approved: 'Aprobado por el rectorado',
  rejected: 'Rechazado por el rectorado',
  detailsApproved: 'Datos académicos aprobados',
  detailsReturned: 'Datos académicos devueltos',
  authorised: 'Microcredencial aprobada por la Comisión',
  microReturned: 'Microcredencial devuelta por la Comisión',
  renewalAsked: 'Renovación solicitada',
};
const NO_STUDENT: Action[] = [
  'created', 'edited', 'assigned', 'imported', 'synced', 'programCreated', 'programEdited', 'detailsApproved', 'detailsReturned',
  'authorised', 'microReturned', 'renewalAsked',
];

/** Página pedida, dentro de límites razonables. */
export const pageOf = (value: unknown) => Math.max(1, Math.min(10_000, Number.parseInt(String(value), 10) || 1));
/** Se pide un elemento de más para saber si hay página siguiente. */
export const paginate = <T>(found: T[], page: number) => ({
  items: found.slice(0, PAGE),
  newer: page > 1 ? page - 1 : null,
  older: found.length > PAGE ? page + 1 : null,
});

/** Historial de uno o varios cursos o programas, del más reciente al más antiguo. */
export async function history(page: number, courses: (Course | Program)[]) {
  const found = await Activity.find({ courseId: { $in: courses.map(({ _id }) => _id) } }).sort({ at: -1, _id: -1 })
    .skip((page - 1) * PAGE).limit(PAGE + 1).lean();
  const { items, ...pages } = paginate(found, page);
  const ids = (field: 'studentId' | 'certificateId') => [
    ...new Set(items.map((entry) => entry[field]).filter((id) => id !== undefined)),
  ];
  const [students, issued] = await Promise.all([
    Student.find({ _id: { $in: ids('studentId') } }).lean(),
    Certificate.find({ _id: { $in: ids('certificateId') } }).lean(),
  ]);
  const studentById = new Map(students.map((student) => [student._id, student]));
  const certificateById = new Map(issued.map((certificate) => [certificate._id, certificate]));
  const courseById = new Map(courses.map((course) => [String(course._id), course]));
  return {
    ...pages,
    entries: items.map((entry) => {
      const student = studentById.get(entry.studentId ?? '');
      const missing = NO_STUDENT.includes(entry.action) ? '' : 'Cuenta borrada';
      return {
        ...entry,
        label: ACTIONS[entry.action],
        course: courseById.get(String(entry.courseId)),
        studentName: student && (student.displayName || student.username),
        missing,
        certificate: certificateById.get(entry.certificateId ?? ''),
      };
    }),
  };
}
