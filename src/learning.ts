import type { Texts } from './i18n/index.ts';
import type { Learning } from './types.ts';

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

/** Resumen de una línea: horas, créditos, nivel y modalidad. */
export function factsOf({ hours, ects, level, mode }: Learning, { t, plural, number }: Texts) {
  return [
    plural(hours, 'hora', 'horas'),
    ects && `${number(ects)} ECTS`,
    level && t('Nivel {level} EQF', { level }),
    mode && t(MODES[mode].label),
  ].filter(Boolean).join(' · ');
}

/** Un programa suma las horas y los créditos de sus cursos, solo si todos los indican. */
export function totalOf(parts: { learning?: Learning }[]): Learning | undefined {
  const all = parts.flatMap(({ learning }) => learning ?? []);
  if (!all.length || all.length < parts.length) return undefined;
  const credits = all.flatMap(({ ects }) => ects ?? []);
  return {
    hours: all.reduce((sum, { hours }) => sum + hours, 0),
    ...(credits.length === all.length && { ects: credits.reduce((sum, ects) => sum + ects, 0) }),
    outcomes: [],
  };
}
