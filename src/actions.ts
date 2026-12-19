import type { ReactNode } from 'react';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import type { Types } from 'mongoose';
import { AppError, isAppError, type Params } from './errors.ts';
import { getTexts } from './i18n/server.ts';
import { changesBetween, stampOf } from './correction.ts';
import { container } from './container.ts';
import { Activity } from './models/index.ts';
import { inParallel } from './parallel.ts';
import type { CertificateService } from './services/certificates.ts';
import type { Action, ActivityEntry, Certificate, Student } from './types.ts';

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
  // Diez a la vez: con Fabric cada firma tarda un par de segundos.
  await inParallel(students, async (student) => {
    const name = student.displayName ?? '';
    if (form.get(`name_${student._id}`) !== name) {
      problems.push(t('{name} ha cambiado su nombre: revísalo de nuevo.', { name }));
      return;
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
  });
  const summary = action === 'proposed'
    ? plural(issued, 'propuesta enviada al rectorado', 'propuestas enviadas al rectorado')
    : plural(issued, 'certificado emitido', 'certificados emitidos');
  await flash('{summary}', { summary: [`${summary}.`, ...problems].join(' ') }, problems.length ? 'error' : 'ok');
  return entries;
}

/**
 * Sustituye un certificado por otro con los datos de ahora. "details" ya está comprobado: se revoca el
 * antiguo solo si el nuevo se puede emitir. Si algo falla después, el alumno queda en la lista, listo para emitir.
 */
export async function replaceCertificate({ form, certificate, student, details, reason, by }: {
  form: FormData; certificate: Certificate; student: Student; details: Parameters<CertificateService['create']>[2]; reason: string; by: string;
}) {
  if (field(form, 'reviewed') !== stampOf(details)) throw new AppError(409, 'Los datos han cambiado mientras revisabas. Revísalos de nuevo.');
  if (!changesBetween(certificate, details, await getTexts()).length) {
    throw new AppError(409, 'El certificado nuevo diría lo mismo. Corrige antes los datos.');
  }
  const { certificates, notices } = container();
  const { courseId, studentId } = certificate;
  await onLedger(() => certificates.revoke(certificate, reason, true));
  await record(courseId, by, [{ action: 'corrected', studentId, certificateId: certificate._id }]);
  let next;
  try {
    next = await certificates.create(student, courseId, details);
  } catch (error) {
    console.error('Se revocó un certificado para corregirlo, pero falta emitir el nuevo:', error);
  }
  if (!next) {
    await flash('El certificado anterior ya está revocado, pero el nuevo no se ha podido registrar. Emítelo desde esta lista.', {}, 'error');
    return;
  }
  const proposed = next.status === 'proposed';
  await record(courseId, by, [{ action: proposed ? 'proposed' : 'issued', studentId, certificateId: next._id }]);
  if (proposed) await flash('Corrección de {name} enviada al rectorado.', { name: next.studentName });
  else {
    await notices.certificateCorrected(next.courseName, studentId);
    await flash('Certificado de {name} sustituido.', { name: next.studentName });
  }
}
