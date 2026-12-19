import { AppError } from './errors.ts';
import { isMode, LEVELS, MICRO_MAX } from './learning.ts';
import type { Learning } from './types.ts';

export function text(value: unknown, label: string, max: number) {
  const clean = typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
  if (!clean) throw new AppError(400, '{label}: campo obligatorio.', { label });
  if (clean.length > max) throw new AppError(400, '{label}: máximo {max} caracteres.', { label, max });
  return clean;
}

/** Solo alfabetos que la tipografía del certificado sabe escribir. */
export function personName(value: unknown) {
  const name = text(value, 'Nombre y apellidos', 100).normalize('NFC');
  if (!/^[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{M} .,'’·-]+$/u.test(name)) {
    throw new AppError(400, 'Nombre y apellidos: usa solo letras, espacios, guiones, puntos o apóstrofos.');
  }
  return name;
}

export const isEmail = (value: string) => /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(value) && value.length <= 200;

export function email(value: unknown) {
  const clean = text(value, 'Correo', 200).toLowerCase();
  if (!isEmail(clean)) throw new AppError(400, 'El correo no es válido.');
  return clean;
}

export function taskCount(value: unknown) {
  const number = Number(value);
  if (!Number.isInteger(number) || number < 1 || number > 1000) {
    throw new AppError(400, 'El número de tareas debe ser un entero entre 1 y 1000.');
  }
  return number;
}

export function website(value: unknown) {
  const clean = text(value, 'Página del curso', 300);
  const url = URL.canParse(clean) ? new URL(clean) : null;
  if (!url || !['http:', 'https:'].includes(url.protocol)) {
    throw new AppError(400, 'La página del curso debe ser una dirección http o https.');
  }
  return url.href;
}

const MAX_OUTCOMES = 8;

/** Datos académicos del curso. Son opcionales, pero a medias no sirven: o están todos o ninguno. */
export function learning(form: FormData, micro = false): Learning | undefined {
  const read = (name: string) => String(form.get(name) ?? '').trim();
  if (!['hours', 'ects', 'level', 'mode', 'assessment', 'outcomes'].some(read)) {
    if (micro) throw new AppError(400, 'Una microcredencial necesita todos los datos académicos, también los créditos.');
    return undefined;
  }
  const [hours, ects, level, mode] = [Number(read('hours')), Number(read('ects').replace(',', '.')), Number(read('level')), read('mode')];
  if (!Number.isInteger(hours) || hours < 1 || hours > 2_000) {
    throw new AppError(400, 'Horas de trabajo: indica un número entero entre 1 y 2000.');
  }
  if (micro && !read('ects')) throw new AppError(400, 'Una microcredencial necesita todos los datos académicos, también los créditos.');
  if (micro && ects > MICRO_MAX) throw new AppError(400, 'Una microcredencial tiene menos de 15 créditos ECTS.');
  if (read('ects')) {
    if (!(ects > 0) || !Number.isInteger(ects * 2)) throw new AppError(400, 'Créditos ECTS: usa créditos enteros o medios.');
    // Real Decreto 1125/2003: entre 25 y 30 horas por crédito.
    if (hours < ects * 25 || hours > ects * 30) {
      throw new AppError(400, 'Cada crédito ECTS son entre 25 y 30 horas: para esos créditos, indica entre {min} y {max} horas.', {
        min: Math.ceil(ects * 25), max: Math.floor(ects * 30),
      });
    }
  }
  if (!LEVELS.some(({ value }) => value === level)) throw new AppError(400, 'Elige el nivel del curso.');
  if (!isMode(mode)) throw new AppError(400, 'Elige la modalidad del curso.');
  const assessment = text(form.get('assessment'), 'Forma de evaluación', 150);
  const outcomes = read('outcomes').split(/\r?\n/).filter((line) => line.trim()).map((line) => text(line, 'Resultados de aprendizaje', 160));
  if (!outcomes.length) throw new AppError(400, 'Escribe al menos un resultado de aprendizaje.');
  if (outcomes.length > MAX_OUTCOMES) throw new AppError(400, 'Escribe como mucho {max} resultados de aprendizaje.', { max: MAX_OUTCOMES });
  return { hours, ...(ects && { ects }), level, mode, assessment, outcomes };
}
