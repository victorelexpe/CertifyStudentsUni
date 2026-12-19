import type { Config } from '../config.ts';
import { isDuplicate } from '../errors.ts';
import { textsFor, type Texts } from '../i18n/index.ts';
import { awaitsCommission, reviewOf } from '../learning.ts';
import { Approver, Certificate, Course, Mail, Program, Recipient, Staff, Student } from '../models/index.ts';
import type { Certificate as CertificateDoc, Course as CourseDoc, Mail as MailDoc } from '../types.ts';
import { createMailer } from './mailer.ts';

type Content = Pick<MailDoc, 'subject' | 'course' | 'lines' | 'reason' | 'items' | 'label' | 'path'>;
/** Asuntos pendientes de un tipo: desde cuándo espera cada uno y cómo se cuentan. */
interface Pending { path: string; since: Date[]; where?: string; text: (t: Texts['t'], count: number) => string }

const EVERY = 30_000;
const DAY = 86_400_000;
const REMIND_AFTER = 7 * DAY;
const MAX_ATTEMPTS = 10;
const clock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short', hour: '2-digit', hourCycle: 'h23',
});
const madrid = (date: Date) => {
  const part = Object.fromEntries(clock.formatToParts(date).map(({ type, value }) => [type, value]));
  return { day: `${part.year}-${part.month}-${part.day}`, hour: Number(part.hour), weekend: ['Sat', 'Sun'].includes(part.weekday) };
};

/**
 * Avisos por correo. Cada uno se guarda en una cola y lo envía este mismo proceso: si el servidor de correo
 * falla, la decisión que lo originó ya está hecha y el aviso se reintenta. No llevan nombres de alumnos.
 */
export function createNotices(config: Pick<Config, 'mail' | 'publicUrl' | 'authMode'>) {
  const demo = config.authMode === 'demo'; // no sale ningún correo: se leen en la propia demo
  const enabled = demo || Boolean(config.mail.url);
  const send = !demo && enabled ? createMailer(config.mail, config.publicUrl) : null;
  let timer: NodeJS.Timeout | undefined;
  let busy = false;
  let remindedOn = '';

  async function queue(address: string | undefined, write: (texts: Texts) => Content) {
    const to = address?.trim().toLowerCase();
    if (!to) return;
    const known = await Recipient.findById(to).lean();
    if (known?.muted) return;
    const texts = textsFor(known?.lang ?? 'es');
    await Mail.create({ to, lang: texts.lang, ...write(texts), ...(demo && { sentAt: new Date() }) });
  }

  /** Un aviso que falla no puede deshacer ni ocultar lo que ya se ha decidido. */
  const safely = <A extends unknown[]>(work: (...args: A) => Promise<unknown>) => async (...args: A) => {
    if (!enabled) return;
    try {
      await work(...args);
    } catch (error) {
      console.error('No se pudo preparar un aviso:', error);
    }
  };

  const emailOf = async (userId?: string, schoolId?: CourseDoc['schoolId']) => (userId
    ? (await Staff.findOne({ userId, ...(schoolId && { schoolId }) }).lean())?.email : undefined);

  const certificatesReady = safely(async (courseName: string, studentIds: string[]) => {
    const students = await Student.find({ _id: { $in: studentIds } }).lean();
    await Promise.all(students.map(({ email }) => queue(email, ({ t }) => ({
      subject: t('Tu certificado de «{name}» está listo', { name: courseName }),
      course: courseName,
      lines: [t('Ya puedes descargarlo o compartirlo.')],
      label: t('Ver mis certificados'),
      path: '/student/certificates',
    }))));
  });

  const certificateCorrected = safely(async (courseName: string, studentId: string) => {
    await queue((await Student.findById(studentId).lean())?.email, ({ t }) => ({
      subject: t('Hemos corregido tu certificado de «{name}»', { name: courseName }),
      course: courseName,
      lines: [
        t('El anterior ya no vale, pero quien lo compruebe verá un enlace al nuevo.'),
        t('Vuelve a descargar el PDF y la credencial digital. Si lo habías compartido, crea otro enlace.'),
      ],
      label: t('Ver mis certificados'),
      path: '/student/certificates',
    }));
  });

  /** Al profesor, cuando la escuela decide sobre los datos académicos. Sin motivo, los ha aprobado. */
  const learningDecided = safely(async ({ _id, name, micro, professorId, schoolId }: CourseDoc, reason: string) => {
    await queue(await emailOf(professorId, schoolId), ({ t }) => ({
      subject: reason ? t('La escuela ha devuelto los datos de «{name}»', { name })
        : micro ? t('La escuela ha avalado «{name}»', { name }) : t('La escuela ha aprobado los datos de «{name}»', { name }),
      reason,
      lines: reason ? [t('Corrige los datos académicos del curso y volverán a la escuela.')]
        : [micro ? t('Ahora decide la Comisión de Títulos Propios.') : t('Saldrán en los certificados que emitas desde ahora.')],
      label: t('Abrir el curso'),
      path: `/professor/courses/${_id}`,
    }));
  });

  /** Al profesor y a los responsables de la escuela, cuando decide la Comisión. */
  const microDecided = safely(async ({ _id, name, professorId, schoolId }: CourseDoc, { until, reason }: { until?: Date; reason?: string }) => {
    const [teacher, managers] = await Promise.all([
      emailOf(professorId, schoolId), schoolId ? Staff.find({ schoolId, manager: true }).lean() : [],
    ]);
    const paths = new Map(managers.map(({ email }) => [email, `/school/${schoolId}/courses/${_id}`]));
    if (teacher) paths.set(teacher, `/professor/courses/${_id}`);
    await Promise.all([...paths].map(([email, path]) => queue(email, ({ t, date }) => ({
      subject: until ? t('La Comisión ha aprobado «{name}»', { name }) : t('La Comisión ha devuelto «{name}»', { name }),
      reason,
      lines: until ? [t('La microcredencial ya admite alumnos. La aprobación vale hasta el {date}.', { date: date(until) })]
        : [t('El profesor puede corregirla. Después, la escuela tiene que avalarla otra vez.')],
      label: t('Abrir el curso'),
      path,
    }))));
  });

  /** A quien propuso un certificado que el rectorado rechaza. No dice de quién es. */
  const proposalRejected = safely(async ({ courseId, courseName, proposedBy }: CertificateDoc, reason: string) => {
    const program = await Program.findById(courseId).lean();
    await queue(await emailOf(proposedBy, program?.schoolId), ({ t }) => ({
      subject: t('El rectorado ha rechazado un certificado de «{name}»', { name: courseName }),
      reason,
      lines: [t('En la plataforma verás de qué alumno es. Cuando esté corregido, puedes volver a proponerlo.')],
      label: t('Ver el certificado rechazado'),
      path: program ? `/school/${program.schoolId}/programs/${program._id}` : `/professor/courses/${courseId}`,
    }));
  });

  /** Lo que espera a cada persona que aprueba o firma, sin contar lo que no puede decidir ella misma. */
  async function pendingByPerson() {
    const [approvers, managers, proposals, courses] = await Promise.all([
      Approver.find().lean(),
      Staff.find({ manager: true }).populate<{ schoolId: { _id: unknown; name: string } | null }>('schoolId').lean(),
      Certificate.find({ status: 'proposed' }, { proposedBy: 1, issuedAt: 1 }).lean(),
      Course.find({ learning: { $exists: true } }).lean(),
    ]);
    const people = new Map<string, Pending[]>();
    const add = (email: string, pending: Pending) => {
      if (pending.since.length) people.set(email, [...people.get(email) ?? [], pending]);
    };
    for (const { email, userId, commission } of approvers) {
      if (commission) {
        add(email, {
          path: '/commission',
          since: courses.filter((course) => awaitsCommission(course) && !(userId && [course.professorId, course.approved?.byId].includes(userId)))
            .map(({ approved }) => approved!.at),
          text: (t, count) => t(count === 1 ? 'microcredencial por decidir' : 'microcredenciales por decidir'),
        });
      } else {
        add(email, {
          path: '/rectorate',
          since: proposals.filter(({ proposedBy }) => !userId || proposedBy !== userId).map(({ issuedAt }) => issuedAt),
          text: (t, count) => t(count === 1 ? 'certificado por firmar' : 'certificados por firmar'),
        });
      }
    }
    for (const { email, userId, schoolId: school } of managers) {
      if (!school) continue;
      add(email, {
        path: `/school/${school._id}`,
        since: courses.filter((course) => String(course.schoolId) === String(school._id) && reviewOf(course) === 'pending' && course.professorId !== userId)
          .map(({ learningSentAt }) => learningSentAt ?? new Date(0)),
        where: school.name,
        text: (t, count) => t(count === 1 ? 'curso con datos académicos por revisar' : 'cursos con datos académicos por revisar'),
      });
    }
    return people;
  }

  /** Un resumen por persona, como mucho uno al día: solo si hay algo nuevo, o cada semana mientras siga pendiente. */
  const remind = safely(async (now: Date) => {
    for (const [email, pending] of await pendingByPerson()) {
      const last = (await Recipient.findById(email).lean())?.digestAt;
      const fresh = !last || pending.some(({ since }) => since.some((date) => date > last)) || now.getTime() - last.getTime() >= REMIND_AFTER;
      if (!fresh || (last && madrid(last).day === madrid(now).day)) continue;
      try {
        // Si hay varios servidores, solo uno consigue apuntar la fecha.
        const { matchedCount, upsertedCount } = await Recipient.updateOne(
          { _id: email, digestAt: last ?? { $exists: false } }, { $set: { digestAt: now } }, { upsert: true },
        );
        if (!matchedCount && !upsertedCount) continue;
      } catch (error) {
        if (isDuplicate(error)) continue;
        throw error;
      }
      await queue(email, ({ t }) => ({
        subject: t('Tienes asuntos pendientes'),
        lines: [t('Esto espera tu decisión:')],
        items: pending.map(({ since, text, where, path }) => ({ count: since.length, text: text(t, since.length), where, path })),
        label: t('Abrir la plataforma'),
        path: pending.length === 1 ? pending[0].path : '/',
      }));
    }
  });

  /** Envía lo que toca. Si falla, espera cada vez más; a los diez intentos, o si el servidor lo rechaza, lo descarta. */
  const deliver = safely(async () => {
    if (!send) return;
    for (;;) {
      const now = Date.now();
      // Aplazarlo antes de enviarlo evita que otro servidor lo envíe a la vez.
      const mail = await Mail.findOneAndUpdate(
        { nextAt: { $lte: new Date(now) } }, { $set: { nextAt: new Date(now + 10 * 60_000) }, $inc: { attempts: 1 } },
        { returnDocument: 'after', sort: 'nextAt' },
      ).lean();
      if (!mail) return;
      try {
        await send(mail);
        await Mail.deleteOne({ _id: mail._id });
      } catch (error) {
        const { code, responseCode = 0 } = error as { code?: string; responseCode?: number };
        const rejected = code === 'EENVELOPE' && responseCode >= 500;
        const last = rejected || mail.attempts >= MAX_ATTEMPTS;
        // El mensaje del servidor puede incluir la dirección: solo se anota el código.
        console.error(`No se pudo enviar un aviso (${code ?? 'error'} ${responseCode || ''}, intento ${mail.attempts})${last ? ': descartado' : ''}`);
        if (last) await Mail.deleteOne({ _id: mail._id });
        else await Mail.updateOne({ _id: mail._id }, { nextAt: new Date(now + Math.min(2 ** mail.attempts * 60_000, DAY / 4)) });
        if (!rejected) return; // es el servidor: con los demás pasaría lo mismo
      }
    }
  });

  async function tick() {
    if (busy) return;
    busy = true;
    try {
      const now = new Date();
      const { day, hour, weekend } = madrid(now);
      if (remindedOn !== day && (demo || (hour >= 8 && !weekend))) {
        await remind(now);
        remindedOn = day;
      }
      await deliver();
    } finally {
      busy = false;
    }
  }

  return {
    enabled, demo, certificatesReady, certificateCorrected, learningDecided, microDecided, proposalRejected, remind, deliver,
    start() {
      if (!enabled) return;
      timer = setInterval(tick, EVERY);
      timer.unref();
      void tick();
    },
    stop() { clearInterval(timer); },
  };
}
