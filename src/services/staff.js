'use strict';
const School = require('../models/school');
const Staff = require('../models/staff');
const Approver = require('../models/approver');
const Course = require('../models/course');
const Program = require('../models/program');

/** Une las altas hechas por correo a la cuenta que entra por primera vez. */
async function claimStaff({ id, email }) {
  if (!email) return;
  const unclaimed = { email: email.toLowerCase(), userId: null };
  await Promise.all([Staff.updateMany(unclaimed, { userId: id }), Approver.updateMany(unclaimed, { userId: id })]);
}

/** Se consulta en cada petición: quitar a alguien de una escuela surte efecto al momento. */
async function membershipsOf(userId) {
  const staff = await Staff.find({ userId }).populate('schoolId').lean();
  return staff.filter(({ schoolId }) => schoolId)
    .map(({ schoolId: school, name, manager }) => ({ school, name, manager }))
    .sort((a, b) => a.school.name.localeCompare(b.school.name, 'es'));
}

const inSchool = (memberships, schoolId) => memberships.find(({ school }) => school._id.equals(schoolId));

/** El profesor de un curso, mientras siga en la escuela. Los cursos antiguos no tienen escuela. */
const teaches = (userId, memberships, course) => course.professorId === userId
  && (!course.schoolId || Boolean(inSchool(memberships, course.schoolId)));

/** Puede ver un certificado quien imparte el curso o el responsable de la escuela. */
async function canSeeCertificate(userId, { courseId }) {
  const [course, program, memberships] = await Promise.all([
    Course.findById(courseId).lean(), Program.findById(courseId).lean(), membershipsOf(userId),
  ]);
  if (program) return Boolean(inSchool(memberships, program.schoolId)?.manager);
  if (!course) return false;
  return teaches(userId, memberships, course)
    || Boolean(course.schoolId && inSchool(memberships, course.schoolId)?.manager);
}

/** Nombres de las carreras de cada curso, para mostrarlos. */
async function withSchools(courses) {
  const schools = await School.find({ _id: { $in: courses.map(({ schoolId }) => schoolId).filter(Boolean) } }).lean();
  const byId = new Map(schools.map((school) => [String(school._id), school]));
  return courses.map((course) => {
    const school = byId.get(String(course.schoolId));
    const own = new Set((course.degreeIds || []).map(String));
    return { ...course, school, degrees: school ? school.degrees.filter(({ _id }) => own.has(String(_id))) : [] };
  });
}

module.exports = { claimStaff, membershipsOf, inSchool, teaches, canSeeCertificate, withSchools };
