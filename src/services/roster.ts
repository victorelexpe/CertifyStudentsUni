import type { Types } from 'mongoose';
import { Activity, Enrollment, Invitation, Student } from '../models/index.ts';
import type { Course, Student as StudentDoc, User } from '../types.ts';
import { personName, isEmail } from '../validation.ts';
import { confirmedAmong, confirmFromList } from './names.ts';
import { AppError } from '../errors.ts';

export interface RosterRow { email: string; name: string; problem?: string }
export interface PreviewRow extends RosterRow {
  state: 'error' | 'enrolled' | 'confirm' | 'ready' | 'waiting' | 'invite'; student?: StudentDoc; confirmed?: boolean;
}
type CourseId = Pick<Course, '_id'>;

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
  if (rows.length > MAX_ROWS) throw new AppError(400, 'La lista tiene más de {max} alumnos. Divídela en varias.', { max: MAX_ROWS });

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

  const seen = new Set<string>();
  return rows.map((row): RosterRow => {
    const entry = { email: (row[email] || '').toLowerCase(), name: names.map((index) => row[index]).filter(Boolean).join(' ') };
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
export async function previewRoster(course: CourseId, source: unknown): Promise<PreviewRow[]> {
  const rows = readRoster(source);
  const emails = rows.filter(({ problem }) => !problem).map(({ email }) => email);
  const [students, invited] = await Promise.all([
    findByEmail(emails),
    Invitation.find({ courseId: course._id, email: { $in: emails } }).lean(),
  ]);
  const enrolled = new Set((await Enrollment.find({
    courseId: course._id, studentId: { $in: students.map(({ _id }) => _id) },
  }).lean()).map(({ studentId }) => studentId));
  const confirmed = await confirmedAmong(students);
  const byEmail = new Map(students.map((student) => [student.email.toLowerCase(), student]));
  const waiting = new Set(invited.map(({ email }) => email));
  return rows.map((row): PreviewRow => {
    if (row.problem) return { ...row, state: 'error' };
    const student = byEmail.get(row.email);
    if (student) {
      const known = { ...row, student, confirmed: confirmed.has(student._id) };
      if (!enrolled.has(student._id)) return { ...known, state: 'ready' };
      return { ...known, state: known.confirmed ? 'enrolled' : 'confirm' };
    }
    return { ...row, state: waiting.has(row.email) ? 'waiting' : 'invite' };
  });
}

/** Matricula al alumno. Devuelve false si ya lo estaba. */
export async function enroll(studentId: string, courseId: Types.ObjectId, professorName?: string) {
  const key = { studentId, courseId };
  const { upsertedCount } = await Enrollment.updateOne(key, { $setOnInsert: key }, { upsert: true });
  if (upsertedCount) await Activity.create({ ...key, action: 'enrolled', professorName });
  return upsertedCount > 0;
}

export async function importRoster(course: CourseId, source: unknown, professorName: string) {
  const rows = await previewRoster(course, source);
  const result = { enrolled: 0, invited: 0, confirmed: 0 };
  for (const { state, student, email, name } of rows) {
    if (student && (state === 'ready' || state === 'confirm')) {
      if (await confirmFromList(student, name) && state === 'confirm') result.confirmed += 1;
      if (await enroll(student._id, course._id, professorName)) result.enrolled += 1;
    } else if (state === 'invite') {
      const key = { courseId: course._id, email };
      const { upsertedCount } = await Invitation.updateOne(key, { $setOnInsert: { name } }, { upsert: true });
      result.invited += upsertedCount;
    }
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
  for (const { _id, courseId: course, name } of invitations) {
    if (course) {
      const student = await Student.findById(id).lean();
      if (student) await confirmFromList(student, name);
      await enroll(id, course._id, course.professorName);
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
