'use strict';
const { createHash } = require('node:crypto');
const { Router } = require('express');
const { rateLimit } = require('express-rate-limit');
const Certificate = require('../models/certificate');
const Course = require('../models/course');
const demoUsers = require('../demoUsers');
const { renderCertificate } = require('../services/pdf');
const { AppError } = require('../errors');

const RESULTS = {
  valid: { status: 200, tone: 'bien', heading: 'Certificado auténtico', detail: 'Los datos del certificado coinciden con la huella que se guardó al emitirlo.' },
  revoked: { status: 200, tone: 'mal', heading: 'Certificado revocado', detail: 'Se emitió, pero se ha anulado después. Ya no tiene validez.' },
  altered: { status: 200, tone: 'mal', heading: 'Certificado no fiable', detail: 'Los datos no coinciden con el registro. No lo des por bueno.' },
  pending: { status: 200, tone: 'gris', heading: 'Certificado sin registrar todavía', detail: 'La emisión no se ha confirmado todavía. Vuelve a probar más tarde.' },
  'not-found': { status: 404, tone: 'gris', heading: 'Certificado no encontrado', detail: 'No hay ningún certificado con ese código. Comprueba que esté completo.' },
  unavailable: { status: 503, tone: 'gris', heading: 'No se puede comprobar ahora', detail: 'El registro no responde. Esto no significa que el certificado sea falso.' },
};

const EXAMPLE = {
  studentName: 'Ana García López',
  courseName: 'Introducción a blockchain',
  courseDescription: 'Redes permisionadas y contratos inteligentes.',
  professorName: 'Carmen Ruiz',
  completedTasks: 3,
  issuedAt: new Date('2026-06-15T10:00:00Z'),
};
const exampleHash = createHash('sha256').update(EXAMPLE.studentName).digest('hex');

function publicRoutes({ config, certificates }) {
  const router = Router();

  router.get('/', (req, res) => {
    const { user } = req.session;
    if (user) return res.redirect(user.role === 'professor' ? '/professor' : '/student');
    return res.render('home', {
      title: 'Inicio', home: true, example: { ...EXAMPLE, hash: exampleHash }, demoUsers: config.authMode === 'demo' ? demoUsers : null,
    });
  });

  router.use('/verify', rateLimit({
    windowMs: 60_000, limit: 60, standardHeaders: 'draft-8', legacyHeaders: false,
    handler: (req, res, next) => next(new AppError(429, 'Demasiadas comprobaciones. Espera un minuto.')),
  }));

  router.get('/verify', (req, res) => {
    const id = typeof req.query.id === 'string' ? req.query.id.trim().toLowerCase() : '';
    if (id) return res.redirect(`/verify/${encodeURIComponent(id)}`);
    return res.render('verify', { title: 'Verificar certificado' });
  });

  router.get('/verify/:id', async (req, res) => {
    const { result, ...found } = await certificates.verify(req.params.id);
    res.status(RESULTS[result].status).set('X-Robots-Tag', 'noindex').render('verify', {
      title: RESULTS[result].heading, id: req.params.id, outcome: RESULTS[result], ...found,
    });
  });

  // Solo el titular o el profesor del curso, y siempre con los datos del titular.
  router.get('/certificates/:id/pdf', async (req, res) => {
    const { user } = req.session;
    if (!user) return res.redirect('/');
    const certificate = await Certificate.findById(req.params.id).lean();
    const allowed = certificate && (user.role === 'student'
      ? certificate.studentId === user.id
      : await Course.exists({ _id: certificate.courseId, professorId: user.id }));
    if (!allowed) throw new AppError(404, 'El certificado no existe.');
    if (certificate.status !== 'issued') throw new AppError(409, 'Este certificado no está en vigor.');
    const pdf = await renderCertificate(certificate, {
      verifyUrl: `${config.publicUrl}/verify/${certificate._id}`,
      demo: config.authMode === 'demo',
    });
    return res.type('pdf').attachment(`certificado-${certificate._id}.pdf`).send(pdf);
  });

  return router;
}

module.exports = { publicRoutes };
