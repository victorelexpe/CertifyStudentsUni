'use strict';
const { Router } = require('express');
const Student = require('../models/student');
const Course = require('../models/course');
const Enrollment = require('../models/enrollment');
const Certificate = require('../models/certificate');
const Activity = require('../models/activity');
const { enroll } = require('../services/roster');
const { flash } = require('../flash');
const { AppError } = require('../errors');
const { personName } = require('../validation');

const percent = (done, total) => Math.min(100, Math.floor((done / total) * 100));

function studentRoutes() {
  const router = Router();

  router.use(async (req, res, next) => {
    req.student = await Student.findById(req.session.user.id).lean();
    if (!req.student) return req.session.destroy(() => res.redirect('/'));
    return next();
  });

  router.get('/', async (req, res) => {
    const [enrollments, courses, active] = await Promise.all([
      Enrollment.find({ studentId: req.student._id }).populate('courseId').lean(),
      Course.find().sort('name').lean(),
      Certificate.find({ studentId: req.student._id, active: true }).lean(),
    ]);
    const certified = new Map(active.map((item) => [String(item.courseId), item]));
    const enrolled = new Set(enrollments.map(({ courseId }) => String(courseId._id)));
    res.render('student/dashboard', {
      title: 'Mis cursos',
      student: req.student,
      canEditName: !active.length,
      enrollments: enrollments.map(({ courseId: course, completedTasks }) => ({
        course,
        completedTasks,
        progress: percent(completedTasks, course.tasks),
        finished: completedTasks >= course.tasks,
        certificate: certified.get(String(course._id)),
      })),
      available: courses.filter(({ _id }) => !enrolled.has(String(_id))),
    });
  });

  router.post('/name', async (req, res) => {
    const displayName = personName(req.body.displayName);
    if (await Certificate.exists({ studentId: req.student._id, active: true })) {
      throw new AppError(409, 'No puedes cambiar tu nombre mientras tengas certificados en vigor.');
    }
    await Student.updateOne({ _id: req.student._id }, { displayName });
    flash(req, 'Nombre guardado.');
    res.redirect('/student');
  });

  router.post('/courses/:id/enroll', async (req, res) => {
    if (!req.student.displayName) {
      throw new AppError(409, 'Indica tu nombre y apellidos antes de matricularte: aparecerán en el certificado.');
    }
    const course = await Course.findById(req.params.id).lean();
    if (!course) throw new AppError(404, 'El curso no existe.');
    await enroll(req.student._id, course._id);
    flash(req, 'Te has matriculado en {course}.', { course: course.name });
    res.redirect('/student');
  });

  router.post('/courses/:id/leave', async (req, res) => {
    const course = await Course.findById(req.params.id).lean();
    if (!course) throw new AppError(404, 'El curso no existe.');
    const removed = await Enrollment.findOneAndDelete({
      studentId: req.student._id, courseId: course._id, completedTasks: { $lt: course.tasks },
    });
    if (!removed) throw new AppError(409, 'No puedes darte de baja de un curso terminado.');
    await Activity.create({ courseId: course._id, action: 'left', studentId: req.student._id });
    flash(req, 'Te has dado de baja de {course}.', { course: course.name });
    res.redirect('/student');
  });

  router.get('/certificates', async (req, res) => {
    const certificates = await Certificate.find({ studentId: req.student._id }).sort('-issuedAt').lean();
    res.render('student/certificates', { title: 'Mis certificados', certificates });
  });

  router.post('/delete', async (req, res, next) => {
    const studentId = req.student._id;
    await Enrollment.deleteMany({ studentId });
    await Certificate.deleteMany({ studentId });
    await Activity.updateMany({ studentId }, { $unset: { studentId: 1 } });
    await Student.deleteOne({ _id: studentId });
    req.session.destroy((error) => (error ? next(error) : res.clearCookie('certify.sid').redirect('/')));
  });

  return router;
}

module.exports = { studentRoutes };
