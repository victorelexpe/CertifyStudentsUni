import { createHash } from 'node:crypto';
import type { Texts } from './i18n/index.ts';
import { factsOf, sameLearning, valuesOf } from './learning.ts';
import type { Certificate, Learning } from './types.ts';

/** Lo que dice un certificado y se puede corregir. No cuentan las fechas ni quién lo emite. */
export type Contents = Pick<Certificate, 'studentName' | 'courseName' | 'courseDescription' | 'school' | 'learning'> & {
  professorName: string; parts?: { certificateId: string; courseName: string }[];
};

/** Qué cambiaría al sustituir un certificado. Vacío si el nuevo diría lo mismo. */
export function changesBetween(before: Contents, after: Contents, texts: Texts) {
  const { t } = texts;
  const academic = (learning?: Learning) => (learning
    ? [factsOf(learning, texts), learning.assessment, learning.outcomes.join('. ')].filter(Boolean).join('. ') : t('Ninguno'));
  const program = Boolean(before.parts?.length);
  const ids = ({ parts = [] }: Contents) => parts.map(({ certificateId }) => certificateId).sort().join();
  const names = ({ parts = [] }: Contents) => parts.map(({ courseName }) => courseName).join(', ');
  const renewed = names(before) === names(after);
  const rows = [
    { label: t('Titular'), before: before.studentName, after: after.studentName },
    { label: program ? t('Programa') : t('Curso'), before: before.courseName, after: after.courseName },
    { label: t('Descripción'), before: before.courseDescription, after: after.courseDescription },
    { label: t('Escuela'), before: before.school ?? '', after: after.school ?? '' },
    // El de un programa lo firma quien lo propone cada vez: que sea otra persona no es una corrección.
    ...(program ? [] : [{ label: t('Profesor'), before: before.professorName, after: after.professorName }]),
  ].filter((row) => row.before !== row.after);
  if (ids(before) !== ids(after)) {
    rows.push({
      label: t('Cursos'),
      before: renewed ? t('Con algún certificado que ya no está en vigor') : names(before),
      after: renewed ? t('Todos con su certificado en vigor') : names(after),
    });
  }
  if (!sameLearning(before.learning, after.learning)) {
    rows.push({ label: t('Datos académicos'), before: academic(before.learning), after: academic(after.learning) });
  }
  return rows;
}

/** Identifica lo que se ha revisado: si cambia antes de confirmar, hay que revisarlo otra vez. */
export const stampOf = ({ studentName, courseName, courseDescription, professorName, school, learning, parts = [] }: Contents) => (
  createHash('sha256').update(JSON.stringify([
    studentName, courseName, courseDescription, professorName, school, learning && valuesOf(learning), parts.map(({ certificateId }) => certificateId),
  ])).digest('hex'));
