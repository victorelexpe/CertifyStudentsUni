'use strict';
const { Router } = require('express');
const Course = require('../models/course');
const Enrollment = require('../models/enrollment');
const Certificate = require('../models/certificate');
const { AppError } = require('../errors');
const { text, taskCount, website } = require('../validation');
const { percent } = require('./student');

function professorRoutes({ certificates }) {
  const router = Router();

  router.get('/', async (req, res) => {
    const courses = await Course.find({ professorId: req.session.user.id }).sort('name').lean();
    const counts = await Enrollment.aggregate([
      { $match: { courseId: { $in: courses.map(({ _id }) => _id) } } },
      { $group: { _id: '$courseId', total: { $sum: 1 } } },
    ]);
    const totals = new Map(counts.map(({ _id, total }) => [String(_id), total]));
    res.render('professor/dashboard', {
      title: 'Mis cursos',
      courses: courses.map((course) => ({ ...course, students: totals.get(String(course._id)) || 0 })),
    });
  });

  router.post('/courses', async (req, res) => {
    const course = await Course.create({
      name: text(req.body.name, 'Nombre', 120),
      description: text(req.body.description, 'Descripción', 300),
      website: website(req.body.website),
      tasks: taskCount(req.body.tasks),
      professorId: req.session.user.id,
      professorName: req.session.user.username,
    });
    res.redirect(`/professor/courses/${course._id}`);
  });

  // Todas las rutas de un curso exigen ser su profesor.
  router.param('courseId', async (req, res, next, id) => {
    req.course = await Course.findOne({ _id: id, professorId: req.session.user.id }).lean();
    if (!req.course) throw new AppError(404, 'El curso no existe o no es tuyo.');
    next();
  });

  router.get('/courses/:courseId', async (req, res) => {
    const { course } = req;
    const [enrollments, issued] = await Promise.all([
      Enrollment.find({ courseId: course._id }).populate('studentId').sort('createdAt').lean(),
      Certificate.find({ courseId: course._id, active: true }).lean(),
    ]);
    const byStudent = new Map(issued.map((certificate) => [certificate.studentId, certificate]));
    const rows = enrollments.map(({ studentId: student, completedTasks }) => {
      const certificate = byStudent.get(student._id);
      const finished = completedTasks >= course.tasks;
      return {
        student,
        completedTasks,
        progress: percent(completedTasks, course.tasks),
        finished,
        certificate: certificate?.status === 'issued' ? certificate : null,
        needsIssue: finished && certificate?.status !== 'issued',
      };
    });
    res.render('professor/course', {
      title: course.name, course, rows, canEditTasks: !rows.some(({ finished }) => finished),
    });
  });

  router.post('/courses/:courseId/tasks', async (req, res) => {
    const { course } = req;
    const tasks = taskCount(req.body.tasks);
    const top = await Enrollment.findOne({ courseId: course._id }).sort('-completedTasks').lean();
    if (top && top.completedTasks >= course.tasks) {
      throw new AppError(409, 'No se puede cambiar el número de tareas: ya hay alumnos que han terminado.');
    }
    if (top && top.completedTasks >= tasks) {
      throw new AppError(409, `Debe haber más de ${top.completedTasks} tareas: es lo que lleva ya un alumno.`);
    }
    await Course.updateOne({ _id: course._id }, { tasks });
    res.redirect(`/professor/courses/${course._id}`);
  });

  async function issueFor(course, enrollment) {
    try {
      await certificates.issue({ student: enrollment.studentId, course, enrollment });
    } catch (error) {
      if (error instanceof AppError) throw error;
      console.error('No se pudo registrar el certificado:', error);
      throw new AppError(503, 'La tarea está guardada, pero el registro de certificados no responde. Vuelve al curso y pulsa «Emitir certificado» más tarde.');
    }
  }

  router.post('/courses/:courseId/students/:studentId/complete-task', async (req, res) => {
    const { course } = req;
    // Condición e incremento en una sola operación: un doble clic no supera el total.
    const enrollment = await Enrollment.findOneAndUpdate(
      { courseId: course._id, studentId: req.params.studentId, completedTasks: { $lt: course.tasks } },
      { $inc: { completedTasks: 1 } },
      { returnDocument: 'after' },
    ).populate('studentId').lean();
    if (!enrollment) throw new AppError(409, 'El alumno no está matriculado o ya ha terminado.');
    if (enrollment.completedTasks >= course.tasks) await issueFor(course, enrollment);
    res.redirect(`/professor/courses/${course._id}`);
  });

  router.post('/courses/:courseId/students/:studentId/issue', async (req, res) => {
    const { course } = req;
    const enrollment = await Enrollment.findOne({ courseId: course._id, studentId: req.params.studentId })
      .populate('studentId').lean();
    if (!enrollment) throw new AppError(404, 'El alumno no está matriculado.');
    await issueFor(course, enrollment);
    res.redirect(`/professor/courses/${course._id}`);
  });

  router.post('/courses/:courseId/certificates/:id/revoke', async (req, res) => {
    const reason = text(req.body.reason, 'Motivo', 200);
    const certificate = await Certificate.findOne({ _id: req.params.id, courseId: req.course._id }).lean();
    if (!certificate) throw new AppError(404, 'El certificado no existe.');
    try {
      await certificates.revoke(certificate, reason);
    } catch (error) {
      if (error instanceof AppError) throw error;
      console.error('No se pudo revocar el certificado:', error);
      throw new AppError(503, 'El registro de certificados no responde. Inténtalo más tarde.');
    }
    res.redirect(`/professor/courses/${req.course._id}`);
  });

  return router;
}

module.exports = { professorRoutes };
