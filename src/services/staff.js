'use strict';
const School = require('../models/school');
const Staff = require('../models/staff');
const Course = require('../models/course');

/** Une las altas hechas por correo a la cuenta que entra por primera vez. */
async function claimStaff({ id, email }) {
  if (email) await Staff.updateMany({ email: email.toLowerCase(), userId: null }, { userId: id });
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

/** Puede ver el certificado quien imparte el curso o el responsable de su escuela. */
async function canSeeCourse(userId, courseId) {
  const [course, memberships] = await Promise.all([Course.findById(courseId).lean(), membershipsOf(userId)]);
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

module.exports = { claimStaff, membershipsOf, inSchool, teaches, canSeeCourse, withSchools };
