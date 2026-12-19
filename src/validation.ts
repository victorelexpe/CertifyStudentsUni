import { AppError } from './errors.ts';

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
