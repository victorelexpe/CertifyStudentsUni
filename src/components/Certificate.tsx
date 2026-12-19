import Link from 'next/link';
import type { FormAction } from '@/actions';
import { container } from '@/container';
import { getTexts } from '@/i18n/server';
import { confirmedAmong } from '@/services/names';
import type { Certificate, Diploma as DiplomaData, Student } from '@/types';
import { ActionForm } from './ActionForm';
import { Diploma } from './Diploma';
import { Sol } from './Sheet';
import { Table } from './Table';

/** Enlaces a un certificado en vigor. Los archivos se descargan: no pasan por el enrutador. */
export async function CertificateLinks({ id }: { id: string }) {
  const { t } = await getTexts();
  return (
    <span>
      <a href={`/certificates/${id}/pdf`}>PDF</a> <Link href={`/verify/${id}`}>{t('Página pública')}</Link>
      {container().credentials.europass && <> <a href={`/certificates/${id}/europass`}>Europass</a></>}
    </span>
  );
}

/** Certificado emitido, con la opción de revocarlo. "correct" es la página para sustituirlo. */
export async function IssuedCertificate({ certificate, revoke, hidden, warning, correct }: {
  certificate: Certificate; revoke: FormAction; hidden: Record<string, string>; warning?: string; correct?: string;
}) {
  const { t } = await getTexts();
  const id = `reason-${certificate._id}`;
  return (
    <div className="emitido">
      <Sol hash={certificate.hash} label={t('Sol de la huella')} />
      <CertificateLinks id={certificate._id} />
      {warning && <p className="alerta">{warning}</p>}
      {correct && <Link href={`${correct}/${certificate._id}`}>{t('Corregir')}<span className="oculto">: {certificate.studentName}</span></Link>}
      <details className="peligro">
        <summary>{t('Revocar')}</summary>
        <ActionForm action={revoke}>
          <Hidden values={{ ...hidden, certificateId: certificate._id }} />
          <label htmlFor={id}>{t('Motivo (lo verá el alumno)')}</label>
          <input id={id} name="reason" maxLength={200} required />
          <button className="boton rojo">{t('Revocar certificado')}</button>
        </ActionForm>
      </details>
    </div>
  );
}

/** Certificados en vigor de quien borró su cuenta y quiso conservarlos: la universidad debe poder revocarlos. */
export async function KeptCertificates({ certificates, affected, ...revocation }: {
  certificates: Certificate[]; affected?: Set<string>; revoke: FormAction; hidden: Record<string, string>;
}) {
  const { t } = await getTexts();
  if (!certificates.length) return null;
  return (
    <section className="panel clase conservados">
      <div className="barra"><p><b>{t('Cuentas borradas')}</b> {t('Estos alumnos borraron su cuenta y conservaron el certificado.')}</p></div>
      <Table head={[t('Titular'), t('Certificado')]}>
        {certificates.map((certificate) => (
          <tr key={certificate._id}>
            <th scope="row">{certificate.studentName}</th>
            <td>
              <IssuedCertificate certificate={certificate} {...revocation}
                warning={affected?.has(certificate._id) ? t('Uno de sus cursos ya no está en vigor. Decide si lo revocas.') : undefined} />
            </td>
          </tr>
        ))}
      </Table>
    </section>
  );
}

export const Hidden = ({ values }: { values: Record<string, string> }) => (
  Object.entries(values).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)
);

/** Cada certificado tal como quedará, para revisarlo antes de emitirlo. */
export async function Previews({ items }: { items: { student: Student; data: DiplomaData }[] }) {
  const { t } = await getTexts();
  const confirmed = await confirmedAmong(items.map(({ student }) => student));
  return (
    <div className="galeria">
      {items.map(({ student, data }) => (
        <article key={student._id}>
          <Diploma data={data} />
          <p>
            {student.email}
            {!confirmed.has(student._id) && <span className="alerta aclaracion">{t('Este nombre lo ha escrito el alumno: compruébalo.')}</span>}
          </p>
          <Hidden values={{ student: student._id, [`name_${student._id}`]: student.displayName ?? '' }} />
        </article>
      ))}
    </div>
  );
}
