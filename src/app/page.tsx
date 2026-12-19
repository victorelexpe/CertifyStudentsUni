import { createHash } from 'node:crypto';
import { redirect } from 'next/navigation';
import { ActionForm } from '@/components/ActionForm';
import { sheetOf } from '@/components/Diploma';
import { Journey } from '@/components/Journey';
import { LiveProof } from '@/components/LiveProof';
import { Sol } from '@/components/Sheet';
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
  const { t, lang } = await getTexts();
  const accounts = [
    { title: t('Aprueban y firman'), people: [
      ['demo-responsable', t('Revisa un cambio de créditos y propone el certificado de un programa.')],
      ['demo-comision', t('Decide si se publica una microcredencial nueva.')],
      ['demo-rectorado', t('Tiene por firmar el certificado de Marta.')],
    ] },
    { title: t('Profesorado'), people: [
      ['demo-profesora', t('Tiene dos alumnos listos para certificar y dos microcredenciales.')],
      ['demo-profesor', t('Da clase en otra escuela: no ve los cursos de Carmen.')],
    ] },
    { title: t('Alumnado'), people: [
      ['demo-ana', t('Tiene dos certificados para descargar o compartir.')],
      ['demo-luis', t('Ha terminado dos cursos y espera sus certificados.')],
      ['demo-marta', t('Su microcredencial espera la firma del rectorado.')],
    ] },
  ];
  const roleOf = ({ manager, approver, commission }: (typeof demoUsers)[number]) => (
    manager ? t('Escuela') : commission ? t('Comisión') : approver ? t('Rectorado') : ''
  );
  return (
    <>
      <section className="apertura">
        <div className="accion-principal">
          <h1>{t('Certificados y microcredenciales que cualquiera puede comprobar')}</h1>
          <p>{t('La escuela los emite aquí. Quien los recibe sabe al momento si son auténticos: escanea el QR o escribe el código.')}</p>
          <VerifyForm />
        </div>
        <LiveProof original={EXAMPLE.studentName} sheet={{ ...await sheetOf(EXAMPLE), hash: EXAMPLE_HASH, sample: t('Ejemplo') }}
          inputLabel={t('Nombre del certificado de ejemplo')} same={t('Coincide con el registro. Cambia una letra del nombre.')}
          changed={t('Alterado: ya no coincide con el registro.')} />
      </section>

      <Journey />

      <section className="pantallas">
        <h2>{t('Así se trabaja')}</h2>
        <div>
          <figure>
            <img src={`/portada/clase-${lang}.webp`} width={1520} height={1105} loading="lazy" alt={t('Lista de una clase con las tareas hechas por cada alumno y los certificados listos para emitir.')} />
            <figcaption><h3>{t('El profesor lleva la clase en una lista')}</h3><p>{t('Anota el avance o lo trae de Moodle. Antes de emitir, ve cómo quedará cada certificado.')}</p></figcaption>
          </figure>
          <figure>
            <img src={`/portada/comision-${lang}.webp`} width={1520} height={1105} loading="lazy" alt={t('Propuesta de microcredencial con sus datos académicos y los botones para aprobarla o devolverla.')} />
            <figcaption><h3>{t('La Comisión decide con todo a la vista')}</h3><p>{t('Nadie aprueba lo que enseña o ha avalado. Cada decisión queda en el historial, con autor y fecha.')}</p></figcaption>
          </figure>
        </div>
      </section>

      <section className="proteccion">
        <Sol hash={EXAMPLE_HASH} />
        <div>
          <h2>{t('Cómo se protege cada certificado')}</h2>
          <dl>
            <div><dt>{t('Una huella por documento')}</dt><dd>{t('Al emitirlo se calcula una huella de 64 cifras con todos sus datos. El sol del certificado la dibuja: un rayo por cifra.')}</dd></div>
            <div><dt>{t('Un registro aparte')}</dt><dd>{t('La huella se guarda fuera de la base de datos, sin nombres ni datos personales. No se puede editar ni borrar desde la plataforma.')}</dd></div>
            <div><dt>{t('Una comprobación pública')}</dt><dd>{t('Al escanear el QR, la huella se calcula otra vez y se compara con la registrada. No hace falta cuenta.')}</dd></div>
          </dl>
        </div>
      </section>

      <section className="conexiones">
        <div>
          <h2>{t('Se conecta con lo que ya se usa')}</h2>
          <p>{t('El acceso y Moodle se han probado con servidores propios, no con los de la UPM.')}</p>
        </div>
        <dl>
          <div><dt>{t('Cuenta de la universidad')}</dt><dd>{t('Se entra con el usuario de siempre, mediante SAML.')}</dd></div>
          <div><dt>Moodle</dt><dd>{t('Trae los alumnos y su avance. En Moodle no cambia nada.')}</dd></div>
          <div><dt>Open Badges 3.0</dt><dd>{t('El alumno descarga una credencial digital para su cartera o su perfil.')}</dd></div>
          <div><dt>Europass</dt><dd>{t('Genera el archivo europeo. Para que sea oficial, la universidad debe ponerle su sello electrónico.')}</dd></div>
        </dl>
      </section>

      {container().config.authMode === 'demo' && (
        <section className="acceso" id="entrar">
          <h2>{t('Prueba la plataforma')}</h2>
          <p>{t('Elige una cuenta de ejemplo. No necesitas contraseña.')}</p>
          <ActionForm action={enterDemo}>
            {accounts.map(({ title, people }) => (
              <div key={title}>
                <h3>{title}</h3>
                {people.map(([id, what]) => {
                  const account = demoUsers.find((candidate) => candidate.id === id)!;
                  return (
                    <button key={id} name="userId" value={id}>
                      <b>{account.username}{roleOf(account) && <small>{roleOf(account)}</small>}</b>
                      <span>{what}</span>
                    </button>
                  );
                })}
              </div>
            ))}
          </ActionForm>
        </section>
      )}
    </>
  );
}
