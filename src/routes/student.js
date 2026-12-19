'use strict';
const { Router } = require('express');
const Student = require('../models/student');
const School = require('../models/school');
const Course = require('../models/course');
const Program = require('../models/program');
const Enrollment = require('../models/enrollment');
const Certificate = require('../models/certificate');
const Activity = require('../models/activity');
const { progressOf, coursesIn } = require('../services/programs');
const { withSchools } = require('../services/staff');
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
    const [enrollments, courses, active, schools, programs] = await Promise.all([
      Enrollment.find({ studentId: req.student._id }).populate('courseId').lean(),
      Course.find().sort('name').lean(),
      Certificate.find({ studentId: req.student._id, active: true }).lean(),
      School.find().sort('name').lean(),
      Program.find().sort('name').lean(),
    ]);
    const certified = new Map(active.map((item) => [String(item.courseId), item]));
    const enrolled = new Set(enrollments.map(({ courseId }) => String(courseId._id)));
    const open = await withSchools(courses.filter(({ _id }) => !enrolled.has(String(_id))));
    // Primero los de su carrera. No limita la matrícula: hay optativas y dobles grados.
    const { degreeId } = req.student;
    const isMine = ({ degrees }) => Boolean(degreeId) && degrees.some(({ _id }) => _id.equals(degreeId));
    const others = open.filter((course) => !isMine(course));
    const withOthers = schools.filter(({ _id }) => others.some(({ school }) => school?._id.equals(_id)));
    const filter = withOthers.find(({ _id }) => String(_id) === req.query.school);
    // Programas de su carrera o en los que ya tiene algún curso.
    const courseName = new Map(courses.map(({ _id, name }) => [String(_id), name]));
    const followed = programs.filter((program) => (degreeId && program.degreeId?.equals(degreeId))
      || coursesIn([program]).some((id) => enrolled.has(String(id))));
    const list = (ids) => ids.map((id) => ({ name: courseName.get(String(id)), done: certified.get(String(id))?.status === 'issued' }));
    const degrees = schools.flatMap((school) => school.degrees);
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
      degree: degreeId && degrees.find(({ _id }) => _id.equals(degreeId)),
      schools: degrees.length && schools.filter((school) => school.degrees.length).map((school) => ({
        ...school, degrees: school.degrees.map((item) => ({ ...item, selected: Boolean(degreeId) && item._id.equals(degreeId) })),
      })),
      programs: followed.map((program) => ({
        ...program,
        ...progressOf(program, active),
        required: list(program.required),
        optional: list(program.optional),
        certificate: certified.get(String(program._id)),
      })),
      groups: [
        { heading: 'Cursos de tu carrera', courses: open.filter(isMine) },
        {
          heading: degreeId ? 'Otros cursos' : 'Cursos abiertos',
          filters: withOthers.length > 1 && withOthers.map((school) => ({ ...school, selected: school === filter })),
          courses: others.filter(({ school }) => !filter || school?._id.equals(filter._id)),
        },
      ].filter((group) => group.courses.length),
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

  router.post('/degree', async (req, res) => {
    const degreeId = typeof req.body.degreeId === 'string' ? req.body.degreeId : '';
    if (degreeId && !(/^[0-9a-f]{24}$/.test(degreeId) && await School.exists({ 'degrees._id': degreeId }))) {
      throw new AppError(404, 'La carrera no existe.');
    }
    await Student.updateOne({ _id: req.student._id }, degreeId ? { degreeId } : { $unset: { degreeId: 1 } });
    flash(req, 'Carrera guardada.');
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
    const certificates = await Certificate.find({
      studentId: req.student._id, status: { $nin: ['proposed', 'rejected'] },
    }).sort('-issuedAt').lean();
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
