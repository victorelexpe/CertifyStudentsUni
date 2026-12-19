'use strict';
const { Router } = require('express');
const Certificate = require('../models/certificate');
const Student = require('../models/student');
const Activity = require('../models/activity');
const { onLedger } = require('../services/issuing');
const { flash } = require('../flash');
const { AppError } = require('../errors');
const { text } = require('../validation');

/** Zona del rectorado: segunda firma de los certificados de programa. */
function rectorateRoutes({ certificates }) {
  const router = Router();

  router.use((req, res, next) => {
    if (!req.approver) throw new AppError(403, 'No tienes permiso para ver esta página.');
    next();
  });

  router.param('id', async (req, res, next, id) => {
    req.certificate = await Certificate.findOne({ _id: id, 'parts.0': { $exists: true }, status: { $ne: 'pending' } }).lean();
    if (!req.certificate) throw new AppError(404, 'La propuesta no existe.');
    next();
  });

  router.get('/', async (req, res) => {
    const [proposed, decided] = await Promise.all([
      Certificate.find({ status: 'proposed' }).sort('issuedAt').lean(),
      Certificate.find({ decidedAt: { $exists: true } }).sort('-decidedAt').limit(20).lean(),
    ]);
    res.render('rectorate/list', { title: 'Rectorado', proposed, decided });
  });

  router.get('/:id', async (req, res) => {
    const { certificate } = req;
    if (certificate.status !== 'proposed') return res.redirect('/rectorate');
    const [student, review] = await Promise.all([
      Student.findById(certificate.studentId).lean(),
      onLedger(() => certificates.review(certificate)),
    ]);
    const own = certificate.proposedBy === req.approver.userId;
    return res.render('rectorate/proposal', {
      title: 'Revisar propuesta',
      certificate: { ...certificate, parts: review.parts },
      student,
      own,
      intact: review.intact,
      canApprove: !own && review.intact && review.parts.every(({ result }) => result === 'valid'),
    });
  });

  const record = (req, action) => Activity.create({
    courseId: req.certificate.courseId, action, professorName: req.approver.name,
    studentId: req.certificate.studentId, certificateId: req.certificate._id,
  });

  router.post('/:id/approve', async (req, res) => {
    await onLedger(() => certificates.approve(req.certificate, req.approver));
    await record(req, 'approved');
    flash(req, 'Certificado de {name} aprobado.', { name: req.certificate.studentName });
    res.redirect('/rectorate');
  });

  router.post('/:id/reject', async (req, res) => {
    const reason = text(req.body.reason, 'Motivo', 200);
    await onLedger(() => certificates.reject(req.certificate, req.approver, reason));
    await record(req, 'rejected');
    flash(req, 'Propuesta de {name} rechazada. La escuela verá el motivo.', { name: req.certificate.studentName });
    res.redirect('/rectorate');
  });

  return router;
}

module.exports = { rectorateRoutes };
