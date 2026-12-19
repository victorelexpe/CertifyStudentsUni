'use strict';
const Student = require('../models/student');
const Certificate = require('../models/certificate');
const Activity = require('../models/activity');

const PAGE = 50;
const ACTIONS = {
  created: 'Curso creado',
  edited: 'Curso editado',
  assigned: 'Cambio de profesor',
  imported: 'Lista importada',
  enrolled: 'Matrícula',
  left: 'Baja',
  progress: 'Progreso',
  issued: 'Certificado emitido',
  revoked: 'Certificado revocado',
  programCreated: 'Programa creado',
  programEdited: 'Programa editado',
  proposed: 'Propuesto al rectorado',
  approved: 'Aprobado por el rectorado',
  rejected: 'Rechazado por el rectorado',
};
const NO_STUDENT = ['created', 'edited', 'assigned', 'imported', 'programCreated', 'programEdited'];

/** Página pedida, dentro de límites razonables. */
const pageOf = (req) => Math.max(1, Math.min(10_000, Number.parseInt(req.query.page, 10) || 1));
/** Se pide un elemento de más para saber si hay página siguiente. */
const paginate = (found, page) => ({
  items: found.slice(0, PAGE), newer: page > 1 && page - 1, older: found.length > PAGE && page + 1,
});

/** Historial de uno o varios cursos o programas, del más reciente al más antiguo. */
async function history(req, courses) {
  const page = pageOf(req);
  const found = await Activity.find({ courseId: { $in: courses.map(({ _id }) => _id) } }).sort({ at: -1, _id: -1 })
    .skip((page - 1) * PAGE).limit(PAGE + 1).lean();
  const { items, ...pages } = paginate(found, page);
  const ids = (field) => [...new Set(items.map((entry) => entry[field]).filter(Boolean))];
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
      const student = studentById.get(entry.studentId);
      const missing = NO_STUDENT.includes(entry.action) ? '' : req.t('Cuenta borrada');
      return {
        ...entry,
        label: ACTIONS[entry.action],
        course: courseById.get(String(entry.courseId)),
        studentName: student ? student.displayName || student.username : missing,
        certificate: certificateById.get(entry.certificateId),
      };
    }),
  };
}

module.exports = { history, pageOf, paginate, PAGE };
