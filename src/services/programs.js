'use strict';

/** Avance de un alumno en un programa: solo cuentan los cursos con certificado en vigor. */
function progressOf(program, certificates) {
  const byCourse = new Map(certificates.filter(({ status }) => status === 'issued')
    .map((certificate) => [String(certificate.courseId), certificate]));
  const completed = (ids) => ids.map((id) => byCourse.get(String(id))).filter(Boolean);
  const [required, optional] = [completed(program.required), completed(program.optional)];
  const counted = Math.min(optional.length, program.optionalCount);
  const done = required.length + counted;
  const total = program.required.length + program.optionalCount;
  return { done, total, finished: done === total, parts: [...required, ...optional] };
}

const coursesIn = (programs) => programs.flatMap(({ required, optional }) => [...required, ...optional]);

module.exports = { progressOf, coursesIn };
