'use strict';
const { randomBytes, timingSafeEqual } = require('node:crypto');
const { AppError } = require('../errors');

function sameText(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const [left, right] = [Buffer.from(a), Buffer.from(b)];
  return left.length === right.length && timingSafeEqual(left, right);
}

/** Cada sesión lleva un token que todos los formularios POST deben devolver. */
function csrf(req, res, next) {
  if (req.method === 'POST' && !sameText(req.body?._csrf, req.session.csrf)) {
    throw new AppError(403, 'El formulario ha caducado. Vuelve atrás, recarga la página e inténtalo de nuevo.');
  }
  // Evita crear sesiones para visitas anónimas que no las necesitan.
  res.locals.csrfToken = () => {
    req.session.csrf ||= randomBytes(32).toString('hex');
    return req.session.csrf;
  };
  next();
}

const requireRole = (role) => (req, res, next) => {
  if (!req.session.user) return res.redirect('/');
  if (req.session.user.role !== role) throw new AppError(403, 'No tienes permiso para ver esta página.');
  return next();
};

module.exports = { csrf, requireRole, sameText };
