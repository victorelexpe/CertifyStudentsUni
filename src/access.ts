import { cache } from 'react';
import { notFound, redirect } from 'next/navigation';
import { isValidObjectId } from 'mongoose';
import { container } from './container.ts';
import { Approver, Course, Program, Student } from './models/index.ts';
import { inSchool, membershipsOf, teaches, withSchools } from './services/staff.ts';
import { getUser } from './session.ts';
import type { Role } from './types.ts';

/*
 * Permisos. Cada página y cada acción llama a una de estas funciones: un formulario se puede enviar
 * sin haber visto la página. A quien no tiene acceso se le dice que no existe, sin dar más pistas.
 */
async function requireUser(role: Role) {
  const user = await getUser();
  if (!user) redirect('/');
  if (user.role !== role) notFound();
  return user;
}

/** El correo de quien ha entrado, si la plataforma envía avisos. */
export async function requireNotices() {
  const user = await getUser();
  if (!user) redirect('/');
  if (!container().notices.enabled || !user.email) notFound();
  return user.email.toLowerCase();
}

export const requireStudent = cache(async () => {
  const user = await requireUser('student');
  return await Student.findById(user.id).lean() ?? notFound();
});

/** Se consulta en cada petición: quitar a alguien de una escuela surte efecto al momento. */
export const requireProfessor = cache(async () => {
  const user = await requireUser('professor');
  return { user, memberships: await membershipsOf(user.id) };
});

export const requireApprover = cache(async () => {
  const user = await requireUser('professor');
  return await Approver.findOne({ userId: user.id, commission: { $ne: true } }).lean() ?? notFound();
});

export const requireCommission = cache(async () => {
  const user = await requireUser('professor');
  return await Approver.findOne({ userId: user.id, commission: true }).lean() ?? notFound();
});

/** El curso, solo para quien lo imparte. */
export const requireCourse = cache(async (id: string) => {
  const { user, memberships } = await requireProfessor();
  const found = isValidObjectId(id) ? await Course.findById(id).lean() : null;
  if (!found || !teaches(user.id, memberships, found)) notFound();
  const [course] = await withSchools([found]);
  const staffName = (course.schoolId && inSchool(memberships, course.schoolId)?.name) || user.username;
  return { course, staffName };
});

/** La escuela, solo para su responsable. */
export const requireManager = cache(async (schoolId: string) => {
  const { user, memberships } = await requireProfessor();
  const membership = inSchool(memberships, schoolId);
  if (!membership?.manager) notFound();
  return {
    user,
    school: membership.school,
    managerName: membership.name,
    managed: memberships.filter(({ manager }) => manager).map(({ school }) => school),
  };
});

export const requireSchoolCourse = cache(async (schoolId: string, id: string) => {
  const manager = await requireManager(schoolId);
  const course = isValidObjectId(id) ? await Course.findOne({ _id: id, schoolId: manager.school._id }).lean() : null;
  return { ...manager, course: course ?? notFound() };
});

export const requireProgram = cache(async (schoolId: string, id: string) => {
  const manager = await requireManager(schoolId);
  const program = isValidObjectId(id) ? await Program.findOne({ _id: id, schoolId: manager.school._id }).lean() : null;
  return { ...manager, program: program ?? notFound() };
});
