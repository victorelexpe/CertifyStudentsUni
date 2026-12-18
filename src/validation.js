'use strict';
const { AppError } = require('./errors');

function text(value, label, max) {
  const clean = typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
  if (!clean) throw new AppError(400, `${label}: campo obligatorio.`);
  if (clean.length > max) throw new AppError(400, `${label}: máximo ${max} caracteres.`);
  return clean;
}

function taskCount(value) {
  const number = Number(value);
  if (!Number.isInteger(number) || number < 1 || number > 1000) {
    throw new AppError(400, 'El número de tareas debe ser un entero entre 1 y 1000.');
  }
  return number;
}

function website(value) {
  const clean = text(value, 'Página del curso', 300);
  const url = URL.canParse(clean) ? new URL(clean) : null;
  if (!url || !['http:', 'https:'].includes(url.protocol)) {
    throw new AppError(400, 'La página del curso debe ser una dirección http o https.');
  }
  return url.href;
}

module.exports = { text, taskCount, website };
