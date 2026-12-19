import Link from 'next/link';
import { requireStudent } from '@/access';
import { Diploma } from '@/components/Diploma';
import { getTexts, titled } from '@/i18n/server';
import { Certificate } from '@/models';

export const generateMetadata = () => titled('Mis certificados');

export default async function Certificates() {
  const student = await requireStudent();
  const { t, date } = await getTexts();
  const certificates = await Certificate.find({
    studentId: student._id, status: { $nin: ['proposed', 'rejected'] },
  }).sort('-issuedAt').lean();
  if (!certificates.length) {
    return (
      <div className="pagina">
        <h1>{t('Mis certificados')}</h1>
        <p className="entrada">{t('Aparecerán aquí cuando termines un curso y tu profesor los emita.')}</p>
        <Link className="boton" href="/student">{t('Ver cursos')}</Link>
      </div>
    );
  }
  return (
    <div className="pagina">
      <div className="titular">
        <div>
          <h1>{t('Mis certificados')}</h1>
          <p className="entrada">{t('La credencial digital es un archivo firmado en formato Open Badges 3.0, para carteras y perfiles compatibles.')}</p>
        </div>
        <Link className="boton" href="/student/certificates/share">{t('Compartir certificados')}</Link>
      </div>
      <div className="galeria">
        {certificates.map((certificate) => (
          <article key={certificate._id}>
            <Diploma data={certificate} />
            {certificate.status === 'issued' ? (
              <p className="acciones">
                <a className="boton" href={`/certificates/${certificate._id}/pdf`}>{t('Descargar PDF')}</a>
                <a className="boton segundo" href={`/certificates/${certificate._id}/credential`}>{t('Credencial digital')}</a>
                <Link className="boton segundo" href={`/verify/${certificate._id}`}>{t('Ver página pública')}</Link>
              </p>
            ) : certificate.status === 'revoked' && certificate.revokedAt ? (
              <p className="alerta">
                {t(certificate.corrected ? 'Sustituido para corregirlo el {date}. Motivo: {reason}' : 'Revocado el {date}. Motivo: {reason}', { date: date(certificate.revokedAt), reason: certificate.revocationReason ?? '' })}
              </p>
            ) : <p>{t('Pendiente de confirmarse en el registro.')}</p>}
          </article>
        ))}
      </div>
    </div>
  );
}
