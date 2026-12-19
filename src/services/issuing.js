'use strict';
const { flash } = require('../flash');
const { plural } = require('../i18n');
const { AppError } = require('../errors');

/**
 * Emite los certificados marcados y avisa del resultado. Cada alumno va por separado: si uno
 * falla, los demás se emiten. Devuelve las entradas del historial. Los de programa se proponen.
 */
async function issueSelected(req, students, issueOne, action = 'issued') {
  let issued = 0;
  const history = [];
  const problems = [];
  for (const student of students) {
    if (req.body[`name_${student._id}`] !== student.displayName) {
      problems.push(req.t('{name} ha cambiado su nombre: revísalo de nuevo.', { name: student.displayName }));
      continue;
    }
    try {
      const certificate = await issueOne(student);
      if (certificate) history.push({ action, studentId: student._id, certificateId: certificate._id });
      issued += 1;
    } catch (error) {
      if (!(error instanceof AppError)) console.error('No se pudo registrar el certificado:', error);
      problems.push(error instanceof AppError
        ? `${student.displayName}: ${req.t(error.message, error.params)}`
        : req.t('{name}: el registro no responde. Vuelve a intentarlo más tarde.', { name: student.displayName }));
    }
  }
  const summary = action === 'proposed'
    ? plural(req.lang, issued, 'propuesta enviada al rectorado', 'propuestas enviadas al rectorado')
    : plural(req.lang, issued, 'certificado emitido', 'certificados emitidos');
  flash(req, '{summary}', { summary: [`${summary}.`, ...problems].join(' ') }, problems.length ? 'error' : 'ok');
  return history;
}

/** Traduce un fallo del registro a un aviso comprensible. */
async function onLedger(operation) {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof AppError) throw error;
    console.error('Falló una operación en el registro:', error);
    throw new AppError(503, 'El registro de certificados no responde. Inténtalo más tarde.');
  }
}

module.exports = { issueSelected, onLedger };
