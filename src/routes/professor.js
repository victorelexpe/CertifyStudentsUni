'use strict';
const { Router } = require('express');
const Course = require('../models/course');
const Enrollment = require('../models/enrollment');
const Certificate = require('../models/certificate');
const { flash } = require('../flash');
const { AppError } = require('../errors');
const { text, taskCount, website } = require('../validation');

const courseDetails = (body) => ({
  name: text(body.name, 'Nombre', 120),
  description: text(body.description, 'Descripción', 300),
  website: website(body.website),
});

function professorRoutes({ certificates }) {
  const router = Router();

  router.get('/', async (req, res) => {
    const courses = await Course.find({ professorId: req.session.user.id }).sort('name').lean();
    const ids = { courseId: { $in: courses.map(({ _id }) => _id) } };
    const [enrollments, issued] = await Promise.all([
      Enrollment.find(ids).lean(),
      Certificate.find({ ...ids, status: 'issued' }).lean(),
    ]);
    const certified = new Set(issued.map(({ courseId, studentId }) => `${courseId} ${studentId}`));
    res.render('professor/dashboard', {
      title: 'Mis cursos',
      courses: courses.map((course) => {
        const own = enrollments.filter(({ courseId }) => courseId.equals(course._id));
        const waiting = own.filter(({ completedTasks, studentId }) => completedTasks >= course.tasks
          && !certified.has(`${course._id} ${studentId}`));
        return { ...course, students: own.length, waiting: waiting.length };
      }),
    });
  });

  router.get('/courses/new', (req, res) => {
    res.render('professor/edit', { title: 'Crear curso', canEditTasks: true });
  });

  router.post('/courses', async (req, res) => {
    const course = await Course.create({
      ...courseDetails(req.body),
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

  const hasFinished = (course) => Enrollment.exists({
    courseId: course._id, completedTasks: { $gte: course.tasks },
  });

  router.get('/courses/:courseId', async (req, res) => {
    const { course } = req;
    const [enrollments, issued] = await Promise.all([
      Enrollment.find({ courseId: course._id }).populate('studentId').lean(),
      Certificate.find({ courseId: course._id, active: true }).lean(),
    ]);
    const byStudent = new Map(issued.map((certificate) => [certificate.studentId, certificate]));
    const rows = enrollments.filter(({ studentId }) => studentId).map((enrollment) => {
      const certificate = byStudent.get(enrollment.studentId._id);
      return {
        id: String(enrollment._id),
        student: enrollment.studentId,
        completedTasks: enrollment.completedTasks,
        cells: course.tasks <= 12 && Array.from({ length: course.tasks + 1 }, (_, value) => ({
          value, checked: value === enrollment.completedTasks,
        })),
        certificate: certificate?.status === 'issued' ? certificate : null,
        pending: certificate?.status === 'pending' ? certificate : null,
        finished: enrollment.completedTasks >= course.tasks,
      };
    }).sort((a, b) => a.student.displayName.localeCompare(b.student.displayName, 'es'));
    res.render('professor/course', {
      title: course.name,
      course,
      rows,
      ready: rows.filter(({ finished, certificate }) => finished && !certificate).length,
      issued: rows.filter(({ certificate }) => certificate).length,
      editable: rows.some(({ certificate, pending }) => !certificate && !pending),
    });
  });

  // Vista previa: el profesor ve cada certificado tal como quedará antes de emitirlo.
  router.get('/courses/:courseId/issue', async (req, res) => {
    const { course } = req;
    const selected = [req.query.student || []].flat().map(String);
    const [enrollments, issued] = await Promise.all([
      Enrollment.find({
        courseId: course._id, studentId: { $in: selected }, completedTasks: { $gte: course.tasks },
      }).populate('studentId').lean(),
      Certificate.find({ courseId: course._id, active: true }).lean(),
    ]);
    const previews = enrollments.filter(({ studentId }) => studentId).map(({ studentId: student, completedTasks }) => {
      const certificate = issued.find((item) => item.studentId === student._id);
      return certificate?.status === 'issued' ? null : {
        student,
        certificate: certificate || {
          studentName: student.displayName,
          courseName: course.name,
          courseDescription: course.description,
          professorName: course.professorName,
          completedTasks,
        },
      };
    }).filter(Boolean);
    if (!previews.length) {
      flash(req, 'Marca al menos un alumno que haya terminado.', 'error');
      return res.redirect(`/professor/courses/${course._id}`);
    }
    return res.render('professor/issue', { title: 'Revisar y emitir', course, previews });
  });

  router.get('/courses/:courseId/edit', async (req, res) => {
    res.render('professor/edit', {
      title: 'Editar curso', course: req.course, canEditTasks: !(await hasFinished(req.course)),
    });
  });

  router.post('/courses/:courseId/edit', async (req, res) => {
    const { course } = req;
    const changes = courseDetails(req.body);
    const tasks = req.body.tasks === undefined ? course.tasks : taskCount(req.body.tasks);
    if (tasks !== course.tasks) {
      if (await hasFinished(course)) {
        throw new AppError(409, 'No se puede cambiar el número de tareas: ya hay alumnos que han terminado.');
      }
      const top = await Enrollment.findOne({ courseId: course._id }).sort('-completedTasks').lean();
      if (top && top.completedTasks >= tasks) {
        throw new AppError(409, `Debe haber más de ${top.completedTasks} tareas: es lo que lleva ya un alumno.`);
      }
    }
    await Course.updateOne({ _id: course._id }, { ...changes, tasks });
    flash(req, 'Curso actualizado. Los certificados ya emitidos no cambian.');
    res.redirect(`/professor/courses/${course._id}`);
  });

  // Guarda de una vez el progreso de toda la clase. Sirve también para corregir errores.
  router.post('/courses/:courseId/progress', async (req, res) => {
    const { course } = req;
    const [enrollments, locked] = await Promise.all([
      Enrollment.find({ courseId: course._id }).lean(),
      Certificate.distinct('studentId', { courseId: course._id, active: true }),
    ]);
    const changes = [];
    for (const { _id, studentId } of enrollments) {
      const [next, previous] = [req.body[`done_${_id}`], req.body[`was_${_id}`]].map(Number);
      const valid = Number.isInteger(next) && next >= 0 && next <= course.tasks;
      if (req.body[`done_${_id}`] !== undefined && !valid) {
        throw new AppError(400, `Las tareas completadas deben estar entre 0 y ${course.tasks}.`);
      }
      if (valid && next !== previous && !locked.includes(studentId)) {
        // Si otra pestaña lo cambió mientras tanto, no se sobrescribe.
        changes.push({ updateOne: { filter: { _id, completedTasks: previous }, update: { completedTasks: next } } });
      }
    }
    const saved = changes.length ? (await Enrollment.bulkWrite(changes)).matchedCount : 0;
    const skipped = changes.length - saved;
    if (skipped) flash(req, `${skipped} alumnos habían cambiado en otra ventana y no se han tocado. Revisa los datos.`, 'error');
    else flash(req, saved ? 'Progreso guardado.' : 'No había cambios que guardar.');
    res.redirect(`/professor/courses/${course._id}`);
  });

  // Emite los certificados que el profesor ha revisado y marcado.
  router.post('/courses/:courseId/issue', async (req, res) => {
    const { course } = req;
    const selected = [req.body.student || []].flat();
    if (!selected.length) throw new AppError(400, 'Marca al menos un alumno.');
    const enrollments = await Enrollment.find({ courseId: course._id, studentId: { $in: selected } })
      .populate('studentId').lean();
    let issued = 0;
    const problems = [];
    for (const enrollment of enrollments) {
      const student = enrollment.studentId;
      if (!student) continue;
      if (req.body[`name_${student._id}`] !== student.displayName) {
        problems.push(`${student.displayName} ha cambiado su nombre: revísalo de nuevo.`);
        continue;
      }
      try {
        await certificates.issue({ student, course, enrollment });
        issued += 1;
      } catch (error) {
        if (!(error instanceof AppError)) console.error('No se pudo registrar el certificado:', error);
        problems.push(error instanceof AppError
          ? `${student.displayName}: ${error.message}`
          : `${student.displayName}: el registro no responde. Vuelve a intentarlo más tarde.`);
      }
    }
    const summary = `${issued} ${issued === 1 ? 'certificado emitido' : 'certificados emitidos'}.`;
    flash(req, [summary, ...problems].join(' '), problems.length ? 'error' : 'ok');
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
    flash(req, `Certificado de ${certificate.studentName} revocado.`);
    res.redirect(`/professor/courses/${req.course._id}`);
  });

  return router;
}

module.exports = { professorRoutes };
