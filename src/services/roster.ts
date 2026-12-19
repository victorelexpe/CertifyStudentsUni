import type { Types } from 'mongoose';
import { Activity, Certificate, Enrollment, Invitation, Student } from '../models/index.ts';
import type { Course, Student as StudentDoc, User } from '../types.ts';
import { personName, isEmail } from '../validation.ts';
import { confirmedAmong, confirmFromList } from './names.ts';
import { AppError } from '../errors.ts';
import { isOpen } from '../learning.ts';

export interface RosterRow { email: string; name: string; problem?: string; completed?: number } // tareas hechas, si se saben
export interface PreviewRow extends RosterRow {
  state: 'error' | 'enrolled' | 'confirm' | 'ready' | 'waiting' | 'invite'; student?: StudentDoc; confirmed?: boolean;
  from: number; to: number; locked?: boolean; // tareas antes y después
}
type CourseId = Pick<Course, '_id' | 'micro' | 'authorised'>;
/** Filas que cambian algo. */
export const changes = ({ state, from, to }: PreviewRow) => ['ready', 'confirm', 'invite'].includes(state) || to > from;

const MAX_ROWS = 500;

/** CSV con comillas según RFC 4180. Acepta coma, punto y coma (Excel en español) o tabulador. */
function parseCsv(source: string) {
  const text = source.replace(/^\uFEFF/, '');
  const firstLine = text.split(/\r?\n/, 1)[0];
  const separator = [';', '\t', ','].reduce((best, candidate) => (
    firstLine.split(candidate).length > firstLine.split(best).length ? candidate : best));
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const endCell = () => { row.push(cell.trim()); cell = ''; };
  const endRow = () => { endCell(); if (row.some(Boolean)) rows.push(row); row = []; };
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (quoted) {
      if (char !== '"') cell += char;
      else if (text[i + 1] === '"') { cell += '"'; i += 1; } else quoted = false;
    } else if (char === '"' && !cell.trim()) { quoted = true; cell = ''; }
    else if (char === separator) endCell();
    else if (char === '\n') endRow();
    else cell += char;
  }
  endRow();
  return rows;
}

const plain = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Reconoce las columnas por su título, o por su contenido si no hay títulos. */
export function readRoster(source: unknown): RosterRow[] {
  const rows = parseCsv(typeof source === 'string' ? source : '');
  if (!rows.length) throw new AppError(400, 'La lista está vacía.');
  const hasHeader = !rows[0].some((cell) => cell.includes('@'));
  const header = hasHeader ? rows.shift()!.map(plain) : [];
  if (!rows.length) throw new AppError(400, 'La lista está vacía.');

  const column = (pattern: RegExp) => header.findIndex((title) => pattern.test(title));
  let email = column(/correo|e-?mail/);
  if (email < 0) email = rows[0].findIndex((cell) => cell.includes('@'));
  if (email < 0) throw new AppError(400, 'No se encuentra la columna del correo.');
  const surname = column(/apellido|surname|last ?name|family ?name/);
  const full = column(/^(nombre y apellidos|nombre completo|full ?name)/);
  const given = column(/^(nombre|name|first ?name|given ?name)/);
  let names = full >= 0 ? [full] : [given, surname].filter((index, i, all) => index >= 0 && all.indexOf(index) === i);
  if (!names.length && !hasHeader) names = rows[0].map((_, index) => index).filter((index) => index !== email);
  if (!names.length) throw new AppError(400, 'No se encuentra la columna del nombre.');

  return checkRows(rows.map((row) => ({ email: row[email] || '', name: names.map((index) => row[index]).filter(Boolean).join(' ') })));
}

/** Señala las filas que no se pueden usar. */
export function checkRows(rows: RosterRow[]) {
  if (rows.length > MAX_ROWS) throw new AppError(400, 'La lista tiene más de {max} alumnos. Divídela en varias.', { max: MAX_ROWS });
  const seen = new Set<string>();
  return rows.map((row): RosterRow => {
    const entry = { ...row, email: row.email.trim().toLowerCase() };
    if (!isEmail(entry.email)) return { ...entry, problem: 'Correo no válido' };
    if (seen.has(entry.email)) return { ...entry, problem: 'Correo repetido' };
    seen.add(entry.email);
    try {
      return { ...entry, name: personName(entry.name) };
    } catch {
      return { ...entry, problem: 'Nombre no válido' };
    }
  });
}

const findByEmail = (emails: string[]) => Student.find({ email: { $in: emails } })
  .collation({ locale: 'en', strength: 2 }).lean();

/** Dice qué pasará con cada fila, sin cambiar nada. */
export async function previewRoster(course: CourseId, rows: RosterRow[]): Promise<PreviewRow[]> {
  const emails = rows.filter(({ problem }) => !problem).map(({ email }) => email);
  const [students, invited, certified] = await Promise.all([
    findByEmail(emails),
    Invitation.find({ courseId: course._id, email: { $in: emails } }).lean(),
    Certificate.distinct('studentId', { courseId: course._id, active: true }),
  ]);
  const enrolled = new Map((await Enrollment.find({
    courseId: course._id, studentId: { $in: students.map(({ _id }) => _id) },
  }).lean()).map(({ studentId, completedTasks }) => [studentId, completedTasks]));
  const confirmed = await confirmedAmong(students);
  const byEmail = new Map(students.map((student) => [student.email.toLowerCase(), student]));
  const waiting = new Map(invited.map(({ email, completedTasks }) => [email, completedTasks ?? 0]));
  return rows.map((row): PreviewRow => {
    const student = byEmail.get(row.email);
    const known = student ? enrolled.has(student._id) : waiting.has(row.email);
    const problem = row.problem ?? (known || isOpen(course) ? undefined : 'Esta microcredencial no admite alumnos nuevos.');
    if (problem) return { ...row, problem, state: 'error', from: 0, to: 0 };
    const from = (student ? enrolled.get(student._id) : waiting.get(row.email)) ?? 0;
    // El avance solo sube: el profesor puede haber apuntado algo que la lista no sabe.
    const locked = Boolean(student && certified.includes(student._id));
    const progress = { from, to: locked ? from : Math.max(from, row.completed ?? 0), locked };
    if (student) {
      const details = { ...row, ...progress, student, confirmed: confirmed.has(student._id) };
      if (!enrolled.has(student._id)) return { ...details, state: 'ready' };
      return { ...details, state: details.confirmed ? 'enrolled' : 'confirm' };
    }
    return { ...row, ...progress, state: waiting.has(row.email) ? 'waiting' : 'invite' };
  });
}

/** Matricula al alumno. Devuelve false si ya lo estaba. */
export async function enroll(studentId: string, courseId: Types.ObjectId, professorName?: string) {
  const key = { studentId, courseId };
  const { upsertedCount } = await Enrollment.updateOne(key, { $setOnInsert: key }, { upsert: true });
  if (upsertedCount) await Activity.create({ ...key, action: 'enrolled', professorName });
  return upsertedCount > 0;
}

/** Sube el avance, salvo que haya cambiado mientras tanto. Devuelve si se ha cambiado. */
async function advance(studentId: string, courseId: Types.ObjectId, from: number, to: number, professorName: string) {
  if (to <= from) return false;
  const { matchedCount } = await Enrollment.updateOne({ studentId, courseId, completedTasks: from }, { completedTasks: to });
  if (matchedCount) await Activity.create({ studentId, courseId, action: 'progress', professorName, from, to });
  return matchedCount > 0;
}

export async function importRoster(course: CourseId, source: RosterRow[], professorName: string) {
  const rows = await previewRoster(course, source);
  const result = { enrolled: 0, invited: 0, confirmed: 0, advanced: 0 };
  for (const { state, student, email, name, from, to } of rows) {
    if (student && (state === 'ready' || state === 'confirm')) {
      if (await confirmFromList(student, name) && state === 'confirm') result.confirmed += 1;
      if (await enroll(student._id, course._id, professorName)) result.enrolled += 1;
    } else if (state === 'invite' || (state === 'waiting' && to > from)) {
      const key = { courseId: course._id, email };
      const { upsertedCount } = await Invitation.updateOne(key, { $setOnInsert: { name }, $set: { completedTasks: to } }, { upsert: true });
      result.invited += upsertedCount;
      if (!upsertedCount) result.advanced += 1;
    }
    if (student && await advance(student._id, course._id, from, to, professorName)) result.advanced += 1;
  }
  if (result.invited) {
    await Activity.create({ courseId: course._id, action: 'imported', professorName, to: result.invited });
  }
  return result;
}

/** Al entrar, matricula al alumno en los cursos cuya lista incluía su correo. */
export async function acceptInvitations({ id, email }: User) {
  if (!email) return;
  const invitations = await Invitation.find({ email: email.toLowerCase() }).populate<{ courseId: Course | null }>('courseId').lean();
  for (const { _id, courseId: course, name, completedTasks = 0 } of invitations) {
    if (course) {
      const student = await Student.findById(id).lean();
      if (student) await confirmFromList(student, name);
      await enroll(id, course._id, course.professorName);
      await advance(id, course._id, 0, Math.min(completedTasks, course.tasks), course.professorName);
    }
    await Invitation.deleteOne({ _id });
  }
}

/** Alumnos matriculados en un curso, por orden alfabético. */
export async function classOf(courseId: Types.ObjectId) {
  const enrollments = await Enrollment.find({ courseId }).populate<{ studentId: StudentDoc | null }>('studentId').lean();
  return enrollments
    .flatMap(({ _id, studentId: student, completedTasks }) => (student ? [{ id: String(_id), student, completedTasks }] : []))
    .sort((a, b) => (a.student.displayName ?? '').localeCompare(b.student.displayName ?? '', 'es'));
}
