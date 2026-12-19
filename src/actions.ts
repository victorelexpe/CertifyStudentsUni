import type { ReactNode } from 'react';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import type { Types } from 'mongoose';
import { AppError, isAppError, type Params } from './errors.ts';
import { getTexts } from './i18n/server.ts';
import { Activity } from './models/index.ts';
import type { Action, ActivityEntry, Student } from './types.ts';

/** Lo que una acción devuelve a su formulario: un error o un contenido que sustituye al actual. */
export interface ActionState { error?: string; view?: ReactNode }
export type FormAction = (state: ActionState, form: FormData) => Promise<ActionState>;

/** Ejecuta una acción. Si va bien, lleva a la página que devuelve; si no, explica el error en el formulario. */
export async function attempt(work: () => Promise<string | ActionState>): Promise<ActionState> {
  let result;
  try {
    result = await work();
  } catch (error) {
    if (!isAppError(error)) throw error;
    return { error: (await getTexts()).t(error.message, error.params) };
  }
  return typeof result === 'string' ? redirect(result) : result;
}

/** Aviso que se muestra una sola vez, en la página siguiente. */
export async function flash(message: string, params?: Params, kind: 'ok' | 'error' = 'ok') {
  const text = (await getTexts()).t(message, params).slice(0, 1_000); // cabe en una cookie
  (await cookies()).set('flash', JSON.stringify({ id: Date.now(), text, kind }), { maxAge: 30, sameSite: 'lax', path: '/' });
}

export const field = (form: FormData, name: string) => String(form.get(name) ?? '');
export const fields = (form: FormData, name: string) => form.getAll(name).map(String);

export const record = (courseId: Types.ObjectId, professorName: string, entries: ActivityEntry[]) => (
  Activity.insertMany(entries.map((entry) => ({ ...entry, courseId, professorName })))
);

/** Traduce un fallo del registro a un aviso comprensible. */
export async function onLedger<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (isAppError(error)) throw error;
    console.error('Falló una operación en el registro:', error);
    throw new AppError(503, 'El registro de certificados no responde. Inténtalo más tarde.');
  }
}

/**
 * Emite los certificados marcados, o los propone si son de programa, y avisa del resultado. Cada alumno
 * va por separado: si uno falla, los demás se emiten. Devuelve las entradas del historial.
 */
export async function issueSelected(
  form: FormData, students: Student[], issueOne: (student: Student) => Promise<{ _id: string } | null>,
  action: Extract<Action, 'issued' | 'proposed'> = 'issued',
) {
  const { t, plural } = await getTexts();
  const entries: ActivityEntry[] = [];
  const problems: string[] = [];
  let issued = 0;
  for (const student of students) {
    const name = student.displayName ?? '';
    if (form.get(`name_${student._id}`) !== name) {
      problems.push(t('{name} ha cambiado su nombre: revísalo de nuevo.', { name }));
      continue;
    }
    try {
      const certificate = await issueOne(student);
      if (certificate) entries.push({ action, studentId: student._id, certificateId: certificate._id });
      issued += 1;
    } catch (error) {
      if (!isAppError(error)) console.error('No se pudo registrar el certificado:', error);
      problems.push(isAppError(error)
        ? `${name}: ${t(error.message, error.params)}`
        : t('{name}: el registro no responde. Vuelve a intentarlo más tarde.', { name }));
    }
  }
  const summary = action === 'proposed'
    ? plural(issued, 'propuesta enviada al rectorado', 'propuestas enviadas al rectorado')
    : plural(issued, 'certificado emitido', 'certificados emitidos');
  await flash('{summary}', { summary: [`${summary}.`, ...problems].join(' ') }, problems.length ? 'error' : 'ok');
  return entries;
}
