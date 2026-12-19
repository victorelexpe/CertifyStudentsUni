import type { Types } from 'mongoose';
import { Approver, Course, Program, School, Staff } from '../models/index.ts';
import type { Certificate, Course as CourseDoc, Degree, School as SchoolDoc, User } from '../types.ts';

export interface Membership { school: SchoolDoc; name: string; manager: boolean }
export type CourseWithSchool = CourseDoc & { school?: SchoolDoc; degrees: Degree[] };

/** Une las altas hechas por correo a la cuenta que entra por primera vez. */
export async function claimStaff({ id, email }: User) {
  if (!email) return;
  const unclaimed = { email: email.toLowerCase(), userId: null as never };
  await Promise.all([Staff.updateMany(unclaimed, { userId: id }), Approver.updateMany(unclaimed, { userId: id })]);
}

/** Se consulta en cada petición: quitar a alguien de una escuela surte efecto al momento. */
export async function membershipsOf(userId: string): Promise<Membership[]> {
  const staff = await Staff.find({ userId }).populate<{ schoolId: SchoolDoc | null }>('schoolId').lean();
  return staff.flatMap(({ schoolId: school, name, manager }) => (school ? [{ school, name, manager }] : []))
    .sort((a, b) => a.school.name.localeCompare(b.school.name, 'es'));
}

export const inSchool = (memberships: Membership[], schoolId: Types.ObjectId | string) => memberships.find(({ school }) => school._id.equals(schoolId));

/** El profesor de un curso, mientras siga en la escuela. Los cursos antiguos no tienen escuela. */
export const teaches = (userId: string, memberships: Membership[], course: CourseDoc) => course.professorId === userId
  && (!course.schoolId || Boolean(inSchool(memberships, course.schoolId)));

/** Puede ver un certificado quien imparte el curso o el responsable de la escuela. */
export async function canSeeCertificate(userId: string, { courseId }: Certificate) {
  const [course, program, memberships] = await Promise.all([
    Course.findById(courseId).lean(), Program.findById(courseId).lean(), membershipsOf(userId),
  ]);
  if (program) return Boolean(inSchool(memberships, program.schoolId)?.manager);
  if (!course) return false;
  return teaches(userId, memberships, course)
    || Boolean(course.schoolId && inSchool(memberships, course.schoolId)?.manager);
}

/** Nombres de las carreras de cada curso, para mostrarlos. */
export async function withSchools(courses: CourseDoc[]): Promise<CourseWithSchool[]> {
  const schools = await School.find({ _id: { $in: courses.map(({ schoolId }) => schoolId).filter((id) => id !== undefined) } }).lean();
  const byId = new Map(schools.map((school) => [String(school._id), school]));
  return courses.map((course) => {
    const school = byId.get(String(course.schoolId));
    const own = new Set((course.degreeIds || []).map(String));
    return { ...course, school, degrees: school ? school.degrees.filter(({ _id }) => own.has(String(_id))) : [] };
  });
}
