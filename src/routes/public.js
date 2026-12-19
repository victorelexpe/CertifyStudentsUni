'use strict';
const { createHash } = require('node:crypto');
const { Router } = require('express');
const { rateLimit } = require('express-rate-limit');
const Certificate = require('../models/certificate');
const demoUsers = require('../demoUsers');
const { canSeeCertificate } = require('../services/staff');
const { renderCertificate } = require('../services/pdf');
const { AppError } = require('../errors');

const RESULTS = {
  valid: { status: 200, tone: 'bien', heading: 'Certificado auténtico', detail: 'Los datos del certificado coinciden con la huella que se guardó al emitirlo.' },
  revoked: { status: 200, tone: 'mal', heading: 'Certificado revocado', detail: 'Se emitió, pero se ha anulado después. Ya no tiene validez.' },
  affected: { status: 200, tone: 'gris', heading: 'Certificado pendiente de revisión', detail: 'Es auténtico, pero alguno de sus cursos ya no está en vigor. Consulta con la escuela.' },
  proposed: { status: 200, tone: 'gris', heading: 'Certificado pendiente de aprobar', detail: 'La escuela lo ha propuesto, pero el rectorado todavía no lo ha aprobado. Aún no tiene validez.' },
  rejected: { status: 200, tone: 'mal', heading: 'Certificado no aprobado', detail: 'El rectorado rechazó la propuesta. No tiene validez.' },
  unapproved: { status: 200, tone: 'mal', heading: 'Certificado no fiable', detail: 'No consta la aprobación del rectorado, que es obligatoria en los programas. No lo des por bueno.' },
  altered: { status: 200, tone: 'mal', heading: 'Certificado no fiable', detail: 'Los datos no coinciden con el registro. No lo des por bueno.' },
  pending: { status: 200, tone: 'gris', heading: 'Certificado sin registrar todavía', detail: 'La emisión no se ha confirmado todavía. Vuelve a probar más tarde.' },
  'not-found': { status: 404, tone: 'gris', heading: 'Certificado no encontrado', detail: 'No hay ningún certificado con ese código. Comprueba que esté completo.' },
  unavailable: { status: 503, tone: 'gris', heading: 'No se puede comprobar ahora', detail: 'El registro no responde. Esto no significa que el certificado sea falso.' },
};

const EXAMPLE = {
  studentName: 'Ana García López',
  school: 'E.T.S. de Ingenieros Informáticos',
  courseName: 'Introducción a blockchain',
  courseDescription: 'Redes permisionadas y contratos inteligentes.',
  professorName: 'Carmen Ruiz',
  completedTasks: 3,
  issuedAt: new Date('2026-06-15T10:00:00Z'),
};
const exampleHash = createHash('sha256').update(EXAMPLE.studentName).digest('hex');

function publicRoutes({ config, certificates, credentials }) {
  const router = Router();

  router.get('/', (req, res) => {
    const { user } = req.session;
    if (user?.role === 'student') return res.redirect('/student');
    if (user) return res.redirect(res.locals.isManager ? '/school' : res.locals.isApprover ? '/rectorate' : '/professor');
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

  // Datos públicos para que cualquier lector de credenciales compruebe la firma y la revocación.
  router.get('/credentials/issuer', (req, res) => res.json(credentials.issuerProfile()));
  router.get('/credentials/keys/:id', (req, res) => {
    const key = credentials.publicKey(req.params.id);
    if (!key) throw new AppError(404, 'La página que buscas no existe.');
    res.json(key);
  });
  router.get('/credentials/status/:list', async (req, res) => {
    const list = /^\d{1,6}$/.test(req.params.list) && await credentials.statusList(Number(req.params.list));
    if (!list) throw new AppError(404, 'La página que buscas no existe.');
    res.type('application/vc+jwt').send(list);
  });

  // Solo el titular, el profesor del curso o el responsable de su escuela, y siempre con los datos del titular.
  router.use('/certificates', (req, res, next) => (req.session.user ? next() : res.redirect('/')));
  async function inForce(req) {
    const { user } = req.session;
    const certificate = await Certificate.findById(req.params.id).lean();
    const allowed = certificate && (user.role === 'student'
      ? certificate.studentId === user.id
      : await canSeeCertificate(user.id, certificate));
    if (!allowed) throw new AppError(404, 'El certificado no existe.');
    if (certificate.status !== 'issued') throw new AppError(409, 'Este certificado no está en vigor.');
    return certificate;
  }

  router.get('/certificates/:id/pdf', async (req, res) => {
    const certificate = await inForce(req);
    const pdf = await renderCertificate(certificate, {
      verifyUrl: `${config.publicUrl}/verify/${certificate._id}`,
      demo: config.authMode === 'demo',
      lang: req.lang,
    });
    res.type('pdf').attachment(`certificado-${certificate._id}.pdf`).send(pdf);
  });

  router.get('/certificates/:id/credential', async (req, res) => {
    const certificate = await inForce(req);
    const jwt = await credentials.openBadge(certificate);
    res.attachment(`credencial-${certificate._id}.jwt`).type('text/plain').send(jwt);
  });

  // Sin el sello de la universidad no es oficial: lo descarga el profesor, no el alumno.
  router.get('/certificates/:id/europass', async (req, res) => {
    const certificate = await inForce(req);
    if (!credentials.europass || req.session.user.role !== 'professor') throw new AppError(404, 'La página que buscas no existe.');
    res.attachment(`europass-${certificate._id}.json`).json(credentials.europass(certificate));
  });

  return router;
}

module.exports = { publicRoutes };
