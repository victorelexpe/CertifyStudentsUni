import { cache } from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Banner } from '@/components/Banner';
import { Diploma } from '@/components/Diploma';
import { Sol } from '@/components/Sheet';
import { VerifyForm } from '@/components/VerifyForm';
import { container } from '@/container';
import { getTexts } from '@/i18n/server';
import { MODES } from '@/learning';
import type { Result, Verification } from '@/services/certificates';

const RESULTS: Record<Exclude<Result, 'not-found'>, { tone: string; heading: string; detail: string }> = {
  valid: { tone: 'bien', heading: 'Certificado auténtico', detail: 'Los datos del certificado coinciden con la huella que se guardó al emitirlo.' },
  revoked: { tone: 'mal', heading: 'Certificado revocado', detail: 'Se emitió, pero se ha anulado después. Ya no tiene validez.' },
  affected: { tone: 'gris', heading: 'Certificado pendiente de revisión', detail: 'Es auténtico, pero alguno de sus cursos ya no está en vigor. Consulta con la escuela.' },
  proposed: { tone: 'gris', heading: 'Certificado pendiente de aprobar', detail: 'La escuela lo ha propuesto, pero el rectorado todavía no lo ha aprobado. Aún no tiene validez.' },
  rejected: { tone: 'mal', heading: 'Certificado no aprobado', detail: 'El rectorado rechazó la propuesta. No tiene validez.' },
  unapproved: { tone: 'mal', heading: 'Certificado no fiable', detail: 'No consta la aprobación del rectorado, que es obligatoria en los programas. No lo des por bueno.' },
  altered: { tone: 'mal', heading: 'Certificado no fiable', detail: 'Los datos no coinciden con el registro. No lo des por bueno.' },
  pending: { tone: 'gris', heading: 'Certificado sin registrar todavía', detail: 'La emisión no se ha confirmado todavía. Vuelve a probar más tarde.' },
  unavailable: { tone: 'gris', heading: 'No se puede comprobar ahora', detail: 'El registro no responde. Esto no significa que el certificado sea falso.' },
};

const verify = cache((id: string) => container().certificates.verify(id));

export async function generateMetadata({ params }: PageProps<'/verify/[id]'>) {
  const { result } = await verify((await params).id);
  const { t } = await getTexts();
  return { title: t(result === 'not-found' ? 'Certificado no encontrado' : RESULTS[result].heading), robots: { index: false } };
}

export default async function Verified({ params }: PageProps<'/verify/[id]'>) {
  const { id } = await params;
  const { result, certificate, registeredHash, currentHash } = await verify(id);
  if (result === 'not-found') notFound();
  const { t } = await getTexts();
  return (
    <>
      <Banner {...RESULTS[result]} />
      <div className="pagina">
        {certificate && <div className="comprobado"><Diploma data={certificate} /><Data certificate={certificate} /></div>}
        {registeredHash && currentHash && (
          <div className="panel comparacion">
            <figure>
              <Sol hash={registeredHash} label={t('Sol de la huella registrada')} />
              <figcaption>{t('Huella registrada al emitirlo')}<span>{registeredHash}</span></figcaption>
            </figure>
            <figure className="distinto">
              <Sol hash={currentHash} label={t('Sol de la huella de los datos actuales')} />
              <figcaption>{t('Huella de los datos actuales')}<span>{currentHash}</span></figcaption>
            </figure>
          </div>
        )}
        <div className="panel"><VerifyForm id={id} /></div>
      </div>
    </>
  );
}

async function Data({ certificate }: { certificate: NonNullable<Verification['certificate']> }) {
  const { t, plural, number, date } = await getTexts();
  const { learning, parts, approvedAt, revokedAt, ledgerTx, approvalTx } = certificate;
  const program = parts.length > 0;
  return (
    <div className="panel datos">
      <h2>{t('Datos del certificado')}</h2>
      <dl>
        <div><dt>{t('Titular')}</dt><dd>{certificate.studentName}</dd></div>
        <div><dt>{program ? t('Programa') : t('Curso')}</dt><dd>{certificate.courseName}</dd></div>
        {certificate.school && <div><dt>{t('Escuela')}</dt><dd>{certificate.school}</dd></div>}
        <div><dt>{program ? t('Responsable') : t('Profesor')}</dt><dd>{certificate.professorName}</dd></div>
        {program ? (
          <div>
            <dt>{t('Cursos')}</dt>
            <dd>
              <ul className="partes">
                {parts.map((part) => (
                  <li key={part.certificateId}>
                    <Link href={`/verify/${part.certificateId}`}>{part.courseName}</Link>
                    {part.result && part.result !== 'valid'
                      && <> <span className="alerta">{part.result === 'revoked' ? t('Revocado') : t('No fiable')}</span></>}
                  </li>
                ))}
              </ul>
            </dd>
          </div>
        ) : <div><dt>{t('Tareas completadas')}</dt><dd>{certificate.completedTasks}</dd></div>}
        {learning && (
          <>
            <div>
              <dt>{t('Carga de trabajo')}</dt>
              <dd>{plural(learning.hours, 'hora', 'horas')}{learning.ects && ` (${number(learning.ects)} ECTS)`}</dd>
            </div>
            {learning.level && <div><dt>{t('Nivel')}</dt><dd>{t('{level} del Marco Europeo de Cualificaciones', { level: learning.level })}</dd></div>}
            {learning.mode && <div><dt>{t('Modalidad')}</dt><dd>{t(MODES[learning.mode].label)}</dd></div>}
            {learning.assessment && <div><dt>{t('Evaluación')}</dt><dd>{learning.assessment}</dd></div>}
            {learning.outcomes.length > 0 && (
              <div>
                <dt>{t('Resultados de aprendizaje')}</dt>
                <dd><ul className="puntos">{learning.outcomes.map((outcome) => <li key={outcome}>{outcome}</li>)}</ul></dd>
              </div>
            )}
          </>
        )}
        <div><dt>{t('Emisor')}</dt><dd>{certificate.issuer}</dd></div>
        <div><dt>{t('Emitido')}</dt><dd>{date(certificate.issuedAt)}</dd></div>
        {approvedAt && <div><dt>{t('Aprobado')}</dt><dd>{t('Por el rectorado, el {date}', { date: date(approvedAt) })}</dd></div>}
        {revokedAt && <div className="alerta"><dt>{t('Revocado')}</dt><dd>{date(revokedAt)}</dd></div>}
      </dl>
      <details>
        <summary>{t('Datos técnicos')}</summary>
        <dl className="tecnicos">
          <div><dt>{t('Huella SHA-256')}</dt><dd>{certificate.hash}</dd></div>
          {ledgerTx && <div><dt>{program ? t('Firma de la escuela en el registro') : t('Transacción en el registro')}</dt><dd>{ledgerTx}</dd></div>}
          {approvalTx && <div><dt>{t('Firma del rectorado en el registro')}</dt><dd>{approvalTx}</dd></div>}
        </dl>
      </details>
    </div>
  );
}
