import { createHash } from 'node:crypto';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ActionForm } from '@/components/ActionForm';
import { sheetOf } from '@/components/Diploma';
import { LiveProof } from '@/components/LiveProof';
import { VerifyForm } from '@/components/VerifyForm';
import { container } from '@/container';
import { demoUsers } from '@/demoUsers';
import { getTexts } from '@/i18n/server';
import { Approver } from '@/models';
import { membershipsOf } from '@/services/staff';
import { getUser } from '@/session';
import type { User } from '@/types';
import { enterDemo } from './session-actions';

const EXAMPLE = {
  studentName: 'Ana García López',
  school: 'E.T.S. de Ingenieros Informáticos',
  courseName: 'Introducción a blockchain',
  courseDescription: 'Redes permisionadas y contratos inteligentes.',
  professorName: 'Carmen Ruiz',
  learning: { hours: 75, ects: 3, level: 6, mode: 'blended' as const, outcomes: [] },
  learningApprovedAt: new Date('2026-02-02T10:00:00Z'),
  issuedAt: new Date('2026-06-15T10:00:00Z'),
};
const EXAMPLE_HASH = createHash('sha256').update(EXAMPLE.studentName).digest('hex');

/** Cada cuenta empieza en la zona donde más tiene que hacer. */
async function homeOf({ id, role }: User) {
  if (role === 'student') return '/student';
  if ((await membershipsOf(id)).some(({ manager }) => manager)) return '/school';
  const approver = await Approver.findOne({ userId: id }).lean();
  if (approver) return approver.commission ? '/commission' : '/rectorate';
  return '/professor';
}

export default async function Home() {
  const user = await getUser();
  if (user) redirect(await homeOf(user));
  const { t } = await getTexts();
  return (
    <>
      <section className="apertura">
        <div className="accion-principal">
          <h1>{t('Comprueba un certificado')}</h1>
          <p>{t('Escanea el QR del documento o escribe su código. Sabrás al momento si es auténtico, está revocado o se ha alterado.')}</p>
          <VerifyForm />
        </div>
        <LiveProof original={EXAMPLE.studentName} sheet={{ ...await sheetOf(EXAMPLE), hash: EXAMPLE_HASH, sample: t('Ejemplo') }}
          inputLabel={t('Nombre del certificado de ejemplo')} same={t('Coincide con el registro. Cambia una letra del nombre.')}
          changed={t('Alterado: ya no coincide con el registro.')} />
      </section>

      {container().config.authMode === 'demo' && (
        <section className="acceso" id="entrar">
          <div><h2>{t('Prueba la plataforma')}</h2><p>{t('Elige una cuenta de ejemplo. No necesitas contraseña.')}</p></div>
          <ActionForm action={enterDemo}>
            {demoUsers.map(({ id, username, role, manager, approver, commission }) => (
              <button key={id} name="userId" value={id}>
                <b>{username}</b>
                <span>{manager ? t('Responsable') : commission ? t('Comisión') : approver ? t('Rectorado') : role === 'professor' ? t('Profesorado') : t('Alumnado')}</span>
              </button>
            ))}
          </ActionForm>
        </section>
      )}

      <section className="como papeles">
        <h2>{t('Qué puede hacer cada persona')}</h2>
        <div>
          <div>
            <h3>{t('Alumnado')}</h3>
            <p>{t('Sigue tu avance, descarga tus certificados y compártelos con una empresa en un enlace que puedes anular.')}</p>
            <Link href="/guide#students">{t('Guía para el alumnado')}</Link>
          </div>
          <div>
            <h3>{t('Profesorado')}</h3>
            <p>{t('Crea cursos y microcredenciales, importa la clase, anota el avance y revisa cada certificado antes de emitirlo.')}</p>
            <Link href="/guide#teachers">{t('Guía para el profesorado')}</Link>
          </div>
          <div>
            <h3>{t('Escuela')}</h3>
            <p>{t('Aprueba las horas, los créditos y los resultados de cada curso, y reúne varios en un programa.')}</p>
            <Link href="/guide#schools">{t('Guía para la escuela')}</Link>
          </div>
          <div>
            <h3>{t('Comisión y rectorado')}</h3>
            <p>{t('La Comisión aprueba cada microcredencial antes de publicarla. El rectorado firma sus certificados y los de programa.')}</p>
            <Link href="/guide#commission">{t('Guía para la Comisión y el rectorado')}</Link>
          </div>
        </div>
      </section>

      <section className="como">
        <h2>{t('Cómo se protege cada certificado')}</h2>
        <div>
          <div><h3>{t('Una huella por documento')}</h3><p>{t('Al emitirlo se calcula una huella de 64 cifras con todos sus datos. El sol del certificado la dibuja: un rayo por cifra.')}</p></div>
          <div><h3>{t('Un registro aparte')}</h3><p>{t('La huella se guarda fuera de la base de datos, sin nombres ni datos personales. No se puede editar ni borrar desde la plataforma.')}</p></div>
          <div><h3>{t('Una comprobación pública')}</h3><p>{t('Al escanear el QR, la huella se calcula otra vez y se compara con la registrada. No hace falta cuenta.')}</p></div>
        </div>
      </section>
    </>
  );
}
