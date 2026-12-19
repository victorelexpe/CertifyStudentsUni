'use strict';
const { Router } = require('express');
const School = require('../models/school');
const Staff = require('../models/staff');
const Student = require('../models/student');
const Course = require('../models/course');
const Enrollment = require('../models/enrollment');
const Program = require('../models/program');
const Certificate = require('../models/certificate');
const Activity = require('../models/activity');
const { inSchool, withSchools } = require('../services/staff');
const { history, pageOf, paginate, PAGE } = require('../services/history');
const { programRoutes } = require('./programs');
const { flash } = require('../flash');
const { AppError } = require('../errors');
const { text, personName, email } = require('../validation');

const STATES = ['issued', 'proposed', 'rejected', 'revoked', 'pending'];
const VOWELS = { a: '[aáàäâ]', e: '[eéèëê]', i: '[iíìïî]', o: '[oóòöô]', u: '[uúùüû]', n: '[nñ]' };
/** Busca sin distinguir tildes ni mayúsculas. */
const loose = (value) => new RegExp(value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  .replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/[aeioun]/g, (letter) => VOWELS[letter]), 'i');

/** Zona del responsable: ve todo lo de su escuela y certifica programas, pero no cursos de otros. */
function schoolRoutes({ certificates, europass }) {
  const router = Router();

  router.get('/', (req, res) => {
    const managed = req.memberships.find(({ manager }) => manager);
    if (!managed) throw new AppError(403, 'No tienes permiso para ver esta página.');
    res.redirect(`/school/${managed.school._id}`);
  });

  router.param('schoolId', (req, res, next, id) => {
    const membership = /^[0-9a-f]{24}$/.test(id) && inSchool(req.memberships, id);
    if (!membership?.manager) throw new AppError(404, 'La escuela no existe o no eres su responsable.');
    req.school = membership.school;
    req.managerName = membership.name;
    res.locals.school = membership.school;
    res.locals.managedSchools = req.memberships.filter(({ manager }) => manager).map(({ school }) => school);
    next();
  });
  router.param('courseId', async (req, res, next, id) => {
    req.course = await Course.findOne({ _id: id, schoolId: req.school._id }).lean();
    if (!req.course) throw new AppError(404, 'El curso no existe.');
    next();
  });

  router.use('/:schoolId/programs', programRoutes({ certificates, europass }));

  const programsOf = (school) => Program.find({ schoolId: school._id }).sort('name').lean();
  const coursesOf = (school) => Course.find({ schoolId: school._id }).sort('name').lean();

  router.get('/:schoolId', async (req, res) => {
    const courses = await withSchools(await coursesOf(req.school));
    const ids = { courseId: { $in: courses.map(({ _id }) => _id) } };
    const [enrollments, inForce] = await Promise.all([
      Enrollment.find(ids).lean(),
      Certificate.find({ ...ids, status: 'issued' }).lean(),
    ]);
    const degree = req.school.degrees.find(({ _id }) => String(_id) === req.query.degree);
    const of = (list, course) => list.filter(({ courseId }) => courseId.equals(course._id)).length;
    res.render('school/courses', {
      title: req.school.name,
      tab: 'courses',
      degree,
      degrees: req.school.degrees.map((item) => ({ ...item, selected: item === degree })),
      students: new Set(enrollments.map(({ studentId }) => studentId)).size,
      issued: inForce.length,
      total: courses.length,
      courses: courses
        .filter(({ degrees }) => !degree || degrees.some(({ _id }) => _id.equals(degree._id)))
        .map((course) => ({ ...course, students: of(enrollments, course), issued: of(inForce, course) })),
    });
  });

  router.get('/:schoolId/courses/:courseId', async (req, res) => {
    const { course } = req;
    const [[detail], enrollments, active, staff] = await Promise.all([
      withSchools([course]),
      Enrollment.find({ courseId: course._id }).populate('studentId').lean(),
      Certificate.find({ courseId: course._id, active: true }).lean(),
      Staff.find({ schoolId: req.school._id, userId: { $ne: null } }).sort('name').lean(),
    ]);
    const byStudent = new Map(active.map((certificate) => [certificate.studentId, certificate]));
    res.render('school/course', {
      title: course.name,
      tab: 'courses',
      course: detail,
      europass,
      others: staff.filter(({ userId }) => userId !== course.professorId),
      // El profesor ya no está en la escuela: nadie puede emitir en este curso hasta asignar otro.
      orphan: !staff.some(({ userId }) => userId === course.professorId),
      rows: enrollments.filter(({ studentId }) => studentId).map(({ studentId: student, completedTasks }) => ({
        student,
        completedTasks,
        finished: completedTasks >= course.tasks,
        certificate: byStudent.get(student._id),
      })).sort((a, b) => a.student.displayName.localeCompare(b.student.displayName, 'es')),
    });
  });

  router.post('/:schoolId/courses/:courseId/professor', async (req, res) => {
    const next = await Staff.findOne({ schoolId: req.school._id, userId: String(req.body.userId || '-') }).lean();
    if (!next) throw new AppError(400, 'Elige un profesor de la escuela.');
    await Course.updateOne({ _id: req.course._id }, { professorId: next.userId, professorName: next.name });
    await Activity.create({ courseId: req.course._id, action: 'assigned', professorName: req.managerName });
    flash(req, 'Ahora el curso lo imparte {name}. Los certificados ya emitidos no cambian.', { name: next.name });
    res.redirect(`/school/${req.school._id}/courses/${req.course._id}`);
  });

  router.get('/:schoolId/staff', async (req, res) => {
    const [staff, courses] = await Promise.all([
      Staff.find({ schoolId: req.school._id }).sort('name').lean(),
      coursesOf(req.school),
    ]);
    res.render('school/staff', {
      title: 'Profesorado',
      tab: 'staff',
      staff: staff.map((person) => ({
        ...person, courses: courses.filter(({ professorId }) => person.userId && professorId === person.userId).length,
      })),
    });
  });

  router.post('/:schoolId/staff', async (req, res) => {
    const person = { name: personName(req.body.name), email: email(req.body.email) };
    const key = { schoolId: req.school._id, email: person.email };
    // Si ya imparte en otra escuela, su cuenta se reconoce sin esperar a que vuelva a entrar.
    const known = await Staff.findOne({ email: person.email, userId: { $ne: null } }).lean();
    const { upsertedCount } = await Staff.updateOne(key, {
      $setOnInsert: { name: person.name, addedBy: req.managerName, ...(known && { userId: known.userId }) },
    }, { upsert: true });
    if (!upsertedCount) throw new AppError(409, 'Ese correo ya está en la escuela.');
    flash(req, '{name} ya puede crear cursos en esta escuela.', { name: person.name });
    res.redirect(`/school/${req.school._id}/staff`);
  });

  router.post('/:schoolId/staff/:id/delete', async (req, res) => {
    const person = await Staff.findOneAndDelete({ _id: req.params.id, schoolId: req.school._id, manager: false });
    if (!person) throw new AppError(409, 'A los responsables solo los puede quitar la universidad.');
    flash(req, '{name} ya no puede entrar en los cursos de esta escuela.', { name: person.name });
    res.redirect(`/school/${req.school._id}/staff`);
  });

  router.get('/:schoolId/degrees', async (req, res) => {
    const courses = await coursesOf(req.school);
    res.render('school/degrees', {
      title: 'Carreras',
      tab: 'degrees',
      degrees: req.school.degrees.map((degree) => ({
        ...degree, courses: courses.filter(({ degreeIds = [] }) => degreeIds.some((id) => id.equals(degree._id))).length,
      })),
    });
  });

  router.post('/:schoolId/degrees', async (req, res) => {
    const name = text(req.body.name, 'Nombre', 120);
    const added = await School.updateOne({ _id: req.school._id, 'degrees.name': { $ne: name } }, { $push: { degrees: { name } } });
    if (!added.modifiedCount) throw new AppError(409, 'Esa carrera ya está en la escuela.');
    flash(req, 'Carrera añadida.');
    res.redirect(`/school/${req.school._id}/degrees`);
  });

  router.post('/:schoolId/degrees/:id/delete', async (req, res) => {
    const degree = req.school.degrees.find(({ _id }) => String(_id) === req.params.id);
    if (!degree) throw new AppError(404, 'La carrera no existe.');
    if (await Course.exists({ degreeIds: degree._id }) || await Program.exists({ degreeId: degree._id })) {
      throw new AppError(409, 'No se puede quitar: hay cursos o programas de esa carrera.');
    }
    await School.updateOne({ _id: req.school._id }, { $pull: { degrees: { _id: degree._id } } });
    await Student.updateMany({ degreeId: degree._id }, { $unset: { degreeId: 1 } });
    flash(req, 'Carrera quitada.');
    res.redirect(`/school/${req.school._id}/degrees`);
  });

  router.get('/:schoolId/certificates', async (req, res) => {
    const page = pageOf(req);
    const search = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
    const status = STATES.includes(req.query.status) ? req.query.status : '';
    const [courses, programs] = await Promise.all([coursesOf(req.school), programsOf(req.school)]);
    const pattern = loose(search);
    const found = await Certificate.find({
      courseId: { $in: [...courses, ...programs].map(({ _id }) => _id) },
      ...(status && { status }),
      ...(search && { $or: [{ studentName: pattern }, { courseName: pattern }, { _id: search.toLowerCase() }] }),
    }).sort({ issuedAt: -1, _id: 1 }).skip((page - 1) * PAGE).limit(PAGE + 1).lean();
    const { items, newer, older } = paginate(found, page);
    const link = (number) => number && `?${new URLSearchParams({ q: search, status, page: number })}`;
    res.render('school/certificates', {
      title: 'Certificados', tab: 'certificates', certificates: items, search, status, newer: link(newer), older: link(older),
    });
  });

  router.get('/:schoolId/activity', async (req, res) => {
    const courses = [...await coursesOf(req.school), ...await programsOf(req.school)];
    res.render('school/activity', { title: 'Historial de actividad', tab: 'activity', ...(await history(req, courses)) });
  });

  return router;
}

module.exports = { schoolRoutes };
