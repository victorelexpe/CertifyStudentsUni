'use strict';
const { Router } = require('express');
const Student = require('../models/student');
const Course = require('../models/course');
const Enrollment = require('../models/enrollment');
const Certificate = require('../models/certificate');
const { AppError } = require('../errors');
const { text } = require('../validation');

const percent = (done, total) => Math.min(100, Math.floor((done / total) * 100));

function studentRoutes() {
  const router = Router();

  router.use(async (req, res, next) => {
    req.student = await Student.findById(req.session.user.id).lean();
    if (!req.student) return req.session.destroy(() => res.redirect('/'));
    return next();
  });

  router.get('/', async (req, res) => {
    const [enrollments, courses, activeCertificate] = await Promise.all([
      Enrollment.find({ studentId: req.student._id }).populate('courseId').lean(),
      Course.find().sort('name').lean(),
      Certificate.exists({ studentId: req.student._id, active: true }),
    ]);
    const enrolled = new Set(enrollments.map(({ courseId }) => String(courseId._id)));
    res.render('student/dashboard', {
      title: 'Mis cursos',
      student: req.student,
      canEditName: !activeCertificate,
      enrollments: enrollments.map(({ courseId: course, completedTasks }) => ({
        course,
        completedTasks,
        progress: percent(completedTasks, course.tasks),
        finished: completedTasks >= course.tasks,
      })),
      available: courses.filter(({ _id }) => !enrolled.has(String(_id))),
    });
  });

  router.post('/name', async (req, res) => {
    const displayName = text(req.body.displayName, 'Nombre y apellidos', 100);
    if (await Certificate.exists({ studentId: req.student._id, active: true })) {
      throw new AppError(409, 'No puedes cambiar tu nombre mientras tengas certificados en vigor.');
    }
    await Student.updateOne({ _id: req.student._id }, { displayName });
    res.redirect('/student');
  });

  router.post('/courses/:id/enroll', async (req, res) => {
    if (!req.student.displayName) {
      throw new AppError(409, 'Indica tu nombre y apellidos antes de matricularte: aparecerán en el certificado.');
    }
    const course = await Course.findById(req.params.id).lean();
    if (!course) throw new AppError(404, 'El curso no existe.');
    const key = { studentId: req.student._id, courseId: course._id };
    await Enrollment.updateOne(key, { $setOnInsert: key }, { upsert: true });
    res.redirect('/student');
  });

  router.post('/courses/:id/leave', async (req, res) => {
    const course = await Course.findById(req.params.id).lean();
    if (!course) throw new AppError(404, 'El curso no existe.');
    const removed = await Enrollment.findOneAndDelete({
      studentId: req.student._id, courseId: course._id, completedTasks: { $lt: course.tasks },
    });
    if (!removed) throw new AppError(409, 'No puedes darte de baja de un curso terminado.');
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
    await Student.deleteOne({ _id: studentId });
    req.session.destroy((error) => (error ? next(error) : res.clearCookie('certify.sid').redirect('/')));
  });

  return router;
}

module.exports = { studentRoutes, percent };
