import type { Texts } from './i18n/index.ts';
import type { Course, Learning } from './types.ts';

/*
 * Datos académicos de un curso: los que la Recomendación del Consejo de la UE de 2022 pide a las
 * microcredenciales. "code" es el identificador de cada modalidad en el vocabulario europeo.
 */
export const MODES = {
  onsite: { label: 'Presencial', code: '9191af2ed9', english: 'Presential' },
  blended: { label: 'Semipresencial', code: 'e92d221e4d', english: 'Blended' },
  online: { label: 'En línea', code: '920fbb3cbe', english: 'Online' },
};
export type Mode = keyof typeof MODES;
export const isMode = (value: string): value is Mode => Object.hasOwn(MODES, value);

/** Niveles del Marco Europeo de Cualificaciones (EQF) propios de una universidad, o de acceso a ella. */
export const LEVELS = [
  { value: 4, label: 'Nivel 4 (bachillerato)' },
  { value: 5, label: 'Nivel 5 (técnico superior)' },
  { value: 6, label: 'Nivel 6 (grado)' },
  { value: 7, label: 'Nivel 7 (máster)' },
  { value: 8, label: 'Nivel 8 (doctorado)' },
];

/** Los datos en un orden fijo, para compararlos y para la huella. */
export const valuesOf = (learning: Learning) => [
  learning.hours, learning.ects ?? null, learning.level ?? null, learning.mode ?? null, learning.assessment ?? null, learning.outcomes,
];
/** Fecha exacta para un campo oculto: indica qué versión se está viendo. */
export const stamp = (date?: Date) => date?.toISOString() ?? '';
export const sameLearning = (a?: Learning, b?: Learning) => (
  JSON.stringify(a && valuesOf(a)) === JSON.stringify(b && valuesOf(b)));

/** Cómo está la revisión de la escuela. Volver a los datos aprobados no necesita otra aprobación. */
export function reviewOf({ learning, approved, learningReturned }: Pick<Course, 'learning' | 'approved' | 'learningReturned'>) {
  if (!learning) return 'none';
  if (sameLearning(learning, approved?.learning)) return 'approved';
  return learningReturned ? 'returned' : 'pending';
}

/*
 * Microcredenciales, según la normativa de formación permanente de la UPM de 2024: menos de 15 ECTS, con
 * el aval de la escuela y la aprobación de la Comisión de Títulos Propios, que vale tres cursos.
 */
export const MICRO_MAX = 14.5;
const YEARS = 3;
const YEAR = 365 * 86_400_000;

/** Se puede publicar y admite alumnos nuevos. Los demás cursos, siempre. */
export const isOpen = ({ micro, authorised }: Pick<Course, 'micro' | 'authorised'>) => !micro
  || Boolean(authorised && authorised.until > new Date());

/** La escuela la ha avalado y falta que decida la Comisión: es nueva, ha cambiado o hay que renovarla. */
export const awaitsCommission = (course: Course) => Boolean(course.micro) && reviewOf(course) === 'approved'
  && (!course.authorised || Boolean(course.renewalAt) || !sameLearning(course.approved?.learning, course.authorised.learning));

/** La renovación se puede pedir durante el último año, o cuando ya ha caducado. */
export const canRenew = (course: Course) => Boolean(course.authorised) && reviewOf(course) === 'approved'
  && !awaitsCommission(course) && course.authorised!.until.getTime() - Date.now() < YEAR;

/** Hasta cuándo vale si se aprueba ahora. Un cambio a mitad de vigencia no la alarga. */
export function validUntil({ authorised, renewalAt }: Pick<Course, 'authorised' | 'renewalAt'>) {
  const now = new Date();
  const inForce = authorised && authorised.until > now;
  if (inForce && !renewalAt) return authorised.until;
  const until = new Date(inForce ? authorised.until : now);
  until.setFullYear(until.getFullYear() + YEARS);
  return until;
}

/** Los datos académicos que llevan los certificados que se emitan ahora. */
export function inUse({ micro, approved, authorised }: Pick<Course, 'micro' | 'approved' | 'authorised'>) {
  if (micro) return authorised && { learning: authorised.learning, learningApprovedAt: authorised.endorsedAt, authorisedAt: authorised.at };
  return approved && { learning: approved.learning, learningApprovedAt: approved.at };
}

/** Resumen de una línea: horas, créditos, nivel, modalidad y, si la hay, la aprobación de la escuela o de la Comisión. */
export function factsOf({ hours, ects, level, mode }: Learning, { t, plural, number, date }: Texts, approvedAt?: Date, authorisedAt?: Date) {
  return [
    plural(hours, 'hora', 'horas'),
    ects && `${number(ects)} ECTS`,
    level && t('Nivel {level} EQF', { level }),
    mode && t(MODES[mode].label),
    authorisedAt ? t('Aprobada por la Comisión el {date}', { date: date(authorisedAt) }) : approvedAt && t('Aprobado por la escuela el {date}', { date: date(approvedAt) }),
  ].filter(Boolean).join(' · ');
}

/** Un programa suma las horas y los créditos de sus cursos, solo si en todos los ha aprobado la escuela. */
export function totalOf(parts: { learning?: Learning; learningApprovedAt?: Date }[]): Learning | undefined {
  const all = parts.flatMap(({ learning, learningApprovedAt }) => (learningApprovedAt && learning) || []);
  if (!all.length || all.length < parts.length) return undefined;
  const credits = all.flatMap(({ ects }) => ects ?? []);
  return {
    hours: all.reduce((sum, { hours }) => sum + hours, 0),
    ...(credits.length === all.length && { ects: credits.reduce((sum, ects) => sum + ects, 0) }),
    outcomes: [],
  };
}
