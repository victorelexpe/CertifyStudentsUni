import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { after, userAgent } from 'next/server';
import { Banner } from '@/components/Banner';
import { Diploma } from '@/components/Diploma';
import { Outcomes } from '@/components/Learning';
import { container } from '@/container';
import { getTexts } from '@/i18n/server';
import { factsOf } from '@/learning';
import { countView, openShare } from '@/services/shares';
import type { Verification } from '@/services/certificates';
import { getUser } from '@/session';

// Sin nombres: las aplicaciones de mensajería leen el título al pegar el enlace.
export async function generateMetadata() {
  const { t } = await getTexts();
  return { title: t('Certificados compartidos'), robots: { index: false } };
}

const inForce = ({ result }: Verification) => result === 'valid';

function summary(checked: Verification[]) {
  if (checked.every(inForce)) {
    return { tone: 'bien', heading: 'Certificados auténticos', detail: 'Se acaban de comprobar uno a uno en el registro y están en vigor.' };
  }
  if (checked.some(({ result }) => result === 'unavailable')) {
    return { tone: 'gris', heading: 'No se puede comprobar ahora', detail: 'El registro no responde. Vuelve a abrir el enlace más tarde.' };
  }
  return { tone: 'gris', heading: 'Alguno ya no está en vigor', detail: 'Debajo de cada certificado se indica cómo está en este momento.' };
}

const STATES: Record<string, string> = {
  valid: 'En vigor', revoked: 'Revocado: ya no tiene validez', affected: 'Pendiente de revisión: alguno de sus cursos ya no está en vigor',
};

/**
 * Los certificados que un alumno ha elegido enseñar. No incluye sus códigos, ni siquiera en el código
 * fuente de la página: anular el enlace quita también el acceso a ellos.
 */
export default async function Shared({ params }: PageProps<'/share/[token]'>) {
  const share = await openShare((await params).token);
  if (!share) notFound();
  const [user, agent] = [await getUser(), userAgent({ headers: await headers() })];
  // No cuentan el propio alumno ni las vistas previas de las aplicaciones de mensajería.
  if (user?.id !== share.studentId && !agent.isBot) after(() => countView(share._id));
  const texts = await getTexts();
  const { t, date } = texts;
  const checked = await Promise.all(share.certificateIds.map((id) => container().certificates.verify(id)));
  const holder = checked.find(({ certificate }) => certificate)?.certificate?.studentName;
  return (
    <>
      <Banner {...summary(checked)} />
      <div className="pagina">
        {holder && <h2 className="titular-compartido">{t('Certificados de {name}', { name: holder })}</h2>}
        <p className="entrada">{t('Compartidos para «{audience}» hasta el {date}.', { audience: share.audience, date: date(share.expiresAt) })}</p>
        <div className="galeria">
          {checked.map(({ result, certificate }, index) => (
            <article key={index}>
              {certificate && <Diploma data={certificate} />}
              <p className={result === 'valid' ? 'situacion' : 'situacion alerta'}>
                {certificate && <b>{certificate.courseName}</b>}
                {t(STATES[result] ?? (result === 'unavailable' ? 'No se ha podido comprobar' : 'Este certificado no es fiable: no se muestran sus datos'))}
              </p>
              {certificate?.learning && <p className="nota">{factsOf(certificate.learning, texts, certificate.learningApprovedAt)}</p>}
              <Outcomes learning={certificate?.learning} />
            </article>
          ))}
        </div>
      </div>
    </>
  );
}
