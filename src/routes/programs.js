'use strict';
const { Router } = require('express');
const Program = require('../models/program');
const Course = require('../models/course');
const Student = require('../models/student');
const Certificate = require('../models/certificate');
const Activity = require('../models/activity');
const { progressOf, coursesIn } = require('../services/programs');
const { issueSelected, onLedger } = require('../services/issuing');
const { flash } = require('../flash');
const { AppError } = require('../errors');
const { text } = require('../validation');

/** Programas de una escuela. Los crea su responsable, que propone los certificados al rectorado. */
function programRoutes({ certificates, europass }) {
  const router = Router();
  const home = (req) => `/school/${req.school._id}/programs`;
  const record = (req, programId, entries) => Activity.insertMany(entries.map((entry) => ({
    ...entry, courseId: programId, professorName: req.managerName,
  })));
  const coursesOf = (req) => Course.find({ schoolId: req.school._id }).sort('name').lean();

  router.use((req, res, next) => { res.locals.tab = 'programs'; next(); });

  router.param('programId', async (req, res, next, id) => {
    req.program = await Program.findOne({ _id: id, schoolId: req.school._id }).lean();
    if (!req.program) throw new AppError(404, 'El programa no existe.');
    next();
  });

  async function details(req) {
    const { body } = req;
    const courses = await coursesOf(req);
    const chosen = (kind) => courses.filter(({ _id }) => body[`course_${_id}`] === kind).map(({ _id }) => _id);
    const [required, optional] = [chosen('required'), chosen('optional')];
    const optionalCount = optional.length ? Number(body.optionalCount) : 0;
    if (optional.length && !(Number.isInteger(optionalCount) && optionalCount >= 1 && optionalCount <= optional.length)) {
      throw new AppError(400, 'Los optativos exigidos deben estar entre 1 y {max}.', { max: optional.length });
    }
    if (required.length + optionalCount < 2) throw new AppError(400, 'Un programa necesita al menos dos cursos.');
    const degree = req.school.degrees.find(({ _id }) => String(_id) === body.degreeId);
    if (body.degreeId && !degree) throw new AppError(400, 'Alguna carrera no es de esta escuela.');
    return {
      name: text(body.name, 'Nombre', 120),
      description: text(body.description, 'Descripción', 300),
      degreeId: degree?._id ?? null,
      required,
      optional,
      optionalCount,
    };
  }

  /** Alumnos con algún curso del programa certificado, primero los que ya pueden recibirlo. */
  async function rowsOf(program) {
    const [done, own, rejected] = await Promise.all([
      Certificate.find({ courseId: { $in: coursesIn([program]) }, active: true }).lean(),
      Certificate.find({ courseId: program._id, active: true }).lean(),
      Certificate.find({ courseId: program._id, status: 'rejected' }).sort('decidedAt').lean(),
    ]);
    const ids = [...new Set([...done, ...own].map(({ studentId }) => studentId))];
    const students = await Student.find({ _id: { $in: ids } }).lean();
    const lastRejected = new Map(rejected.map((certificate) => [certificate.studentId, certificate]));
    const inForce = new Set(done.filter(({ status }) => status === 'issued').map(({ _id }) => _id));
    return students.map((student) => {
      const progress = progressOf(program, done.filter(({ studentId }) => studentId === student._id));
      const certificate = own.find(({ studentId }) => studentId === student._id);
      const issued = certificate?.status === 'issued' ? certificate : null;
      const proposed = certificate?.status === 'proposed';
      return {
        student,
        ...progress,
        certificate: issued,
        proposed,
        rejected: certificate ? null : lastRejected.get(student._id),
        pending: certificate?.status === 'pending' ? certificate : null,
        affected: Boolean(issued) && issued.parts.some(({ certificateId }) => !inForce.has(certificateId)),
        ready: progress.finished && !issued && !proposed,
      };
    }).sort((a, b) => b.ready - a.ready || b.affected - a.affected
      || a.student.displayName.localeCompare(b.student.displayName, 'es'));
  }

  router.get('/', async (req, res) => {
    const programs = await Program.find({ schoolId: req.school._id }).sort('name').lean();
    const rows = await Promise.all(programs.map(rowsOf));
    res.render('school/programs', {
      title: 'Programas',
      canCreate: await Course.countDocuments({ schoolId: req.school._id }) > 1,
      programs: programs.map((program, index) => ({
        ...program,
        courses: program.required.length + program.optionalCount,
        degree: req.school.degrees.find(({ _id }) => _id.equals(program.degreeId))?.name,
        ready: rows[index].filter(({ ready }) => ready).length,
        proposed: rows[index].filter(({ proposed }) => proposed).length,
        affected: rows[index].filter(({ affected }) => affected).length,
        issued: rows[index].filter(({ certificate }) => certificate).length,
      })),
    });
  });

  const form = async (req, res, title, program) => {
    const has = (ids, id) => Boolean(ids?.some((item) => item.equals(id)));
    res.render('school/programForm', {
      title,
      program,
      degrees: req.school.degrees.map((degree) => ({ ...degree, selected: degree._id.equals(program?.degreeId) })),
      courses: (await coursesOf(req)).map((course) => ({
        ...course, isRequired: has(program?.required, course._id), isOptional: has(program?.optional, course._id),
      })),
    });
  };
  router.get('/new', (req, res) => form(req, res, 'Crear programa'));
  router.get('/:programId/edit', (req, res) => form(req, res, 'Editar programa', req.program));

  router.post('/', async (req, res) => {
    const program = await Program.create({ ...(await details(req)), schoolId: req.school._id });
    await record(req, program._id, [{ action: 'programCreated' }]);
    res.redirect(`${home(req)}/${program._id}`);
  });

  router.post('/:programId/edit', async (req, res) => {
    await Program.updateOne({ _id: req.program._id }, await details(req));
    await record(req, req.program._id, [{ action: 'programEdited' }]);
    flash(req, 'Programa actualizado. Los certificados ya emitidos no cambian.');
    res.redirect(`${home(req)}/${req.program._id}`);
  });

  router.post('/:programId/delete', async (req, res) => {
    if (await Certificate.exists({ courseId: req.program._id })) {
      throw new AppError(409, 'No se puede borrar: ya hay certificados o propuestas de este programa.');
    }
    await Program.deleteOne({ _id: req.program._id });
    await Activity.deleteMany({ courseId: req.program._id });
    flash(req, 'Programa borrado.');
    res.redirect(home(req));
  });

  router.get('/:programId', async (req, res) => {
    const { program } = req;
    const courses = await coursesOf(req);
    const named = (ids) => courses.filter(({ _id }) => ids.some((id) => id.equals(_id)));
    const rows = await rowsOf(program);
    res.render('school/program', {
      title: program.name,
      program,
      europass,
      required: named(program.required),
      optional: named(program.optional),
      rows,
      ready: rows.filter(({ ready }) => ready).length,
      issued: rows.filter(({ certificate }) => certificate).length,
      canDelete: !(await Certificate.exists({ courseId: program._id })),
    });
  });

  router.get('/:programId/issue', async (req, res) => {
    const { program } = req;
    const selected = [req.query.student || []].flat().map(String);
    const rows = (await rowsOf(program)).filter(({ ready, student }) => ready && selected.includes(student._id));
    if (!rows.length) {
      flash(req, 'Marca al menos un alumno que haya terminado.', {}, 'error');
      return res.redirect(`${home(req)}/${program._id}`);
    }
    return res.render('school/programIssue', {
      title: 'Revisar y proponer',
      program,
      previews: rows.map(({ student, parts, pending }) => ({
        student,
        certificate: pending || {
          studentName: student.displayName,
          school: req.school.name,
          courseName: program.name,
          courseDescription: program.description,
          professorName: req.managerName,
          parts: parts.map(({ _id, courseName }) => ({ certificateId: _id, courseName })),
        },
      })),
    });
  });

  router.post('/:programId/issue', async (req, res) => {
    const { program } = req;
    const selected = [req.body.student || []].flat().map(String);
    if (!selected.length) throw new AppError(400, 'Marca al menos un alumno.');
    const rows = (await rowsOf(program)).filter(({ student }) => selected.includes(student._id));
    const partsOf = new Map(rows.map(({ student, parts, finished }) => [student._id, finished ? parts : null]));
    const history = await issueSelected(req, rows.map(({ student }) => student), (student) => certificates.proposeProgram({
      student, program, school: req.school, managerId: req.session.user.id, managerName: req.managerName, parts: partsOf.get(student._id),
    }), 'proposed');
    await record(req, program._id, history);
    res.redirect(`${home(req)}/${program._id}`);
  });

  router.post('/:programId/certificates/:id/revoke', async (req, res) => {
    const reason = text(req.body.reason, 'Motivo', 200);
    const certificate = await Certificate.findOne({ _id: req.params.id, courseId: req.program._id }).lean();
    if (!certificate) throw new AppError(404, 'El certificado no existe.');
    await onLedger(() => certificates.revoke(certificate, reason));
    await record(req, req.program._id, [{ action: 'revoked', studentId: certificate.studentId, certificateId: certificate._id }]);
    flash(req, 'Certificado de {name} revocado.', { name: certificate.studentName });
    res.redirect(`${home(req)}/${req.program._id}`);
  });

  return router;
}

module.exports = { programRoutes };
