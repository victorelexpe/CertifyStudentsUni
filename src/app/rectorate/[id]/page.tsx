import Link from 'next/link';
import { redirect } from 'next/navigation';
import { requireApprover } from '@/access';
import { ActionForm } from '@/components/ActionForm';
import { Hidden } from '@/components/Certificate';
import { LearningRows } from '@/components/Learning';
import { Diploma } from '@/components/Diploma';
import { container } from '@/container';
import { messageOf } from '@/errors';
import { getTexts, titled } from '@/i18n/server';
import { Student } from '@/models';
import type { Result } from '@/services/certificates';
import { approveProposal, rejectProposal } from '../actions';
import { correctedAmong, requireProposal } from '../proposal';

export const generateMetadata = () => titled('Revisar propuesta');

export default async function Proposal({ params }: PageProps<'/rectorate/[id]'>) {
  const approver = await requireApprover();
  const certificate = await requireProposal((await params).id);
  if (certificate.status !== 'proposed') redirect('/rectorate');
  const { t, date } = await getTexts();
  const [student, review] = await Promise.all([
    Student.findById(certificate.studentId).lean(),
    container().certificates.review(certificate).catch((error) => {
      console.error('No se pudo consultar el registro:', messageOf(error));
      return null;
    }),
  ]);
  const corrects = (await correctedAmong([certificate])).size > 0;
  const own = certificate.proposedBy === approver.userId;
  const parts = review?.parts ?? certificate.parts.map((part) => ({ ...part, result: 'unavailable' as const }));
  const canApprove = !own && review?.intact && parts.every(({ result }) => result === 'valid');
  return (
    <div className="pagina">
      <p className="volver"><Link href="/rectorate">{t('Rectorado')}</Link></p>
      <h1>{t('Revisar propuesta')}</h1>
      <p className="entrada">{certificate.authorisedAt
        ? t('Al aprobarla, el rectorado firma la misma huella que propuso el profesor. Después, solo el profesor puede revocar el certificado.')
        : t('Al aprobarla, el rectorado firma la misma huella que propuso la escuela. Después, solo la escuela puede revocar el certificado.')}</p>
      {!review && <p className="alerta">{t('El registro de certificados no responde. Inténtalo más tarde.')}</p>}
      {review && !review.intact && <p className="alerta">{t('Los datos no coinciden con los que propuso la escuela. No se puede aprobar.')}</p>}
      {own && <p className="alerta">{t('No puedes aprobar una propuesta tuya: debe hacerlo otra persona del rectorado.')}</p>}
      <div className="comprobado">
        <Diploma data={certificate} />
        <div className="panel datos">
          <h2>{t('Propuesta')}</h2>
          <dl>
            <div><dt>{t('Alumno')}</dt><dd>{certificate.studentName}{student && <><br /><span className="nota">{student.email}</span></>}</dd></div>
            <div><dt>{t('Escuela')}</dt><dd>{certificate.school}</dd></div>
            <div><dt>{t('Propuesto por')}</dt><dd>{certificate.professorName}</dd></div>
            {corrects && <div><dt>{t('Corrección')}</dt><dd>{t('Corrige a uno anterior')}</dd></div>}
            {certificate.authorisedAt && certificate.learning && (
              <>
                <div><dt>{t('Microcredencial')}</dt><dd>{t('Aprobada por la Comisión el {date}', { date: date(certificate.authorisedAt) })}</dd></div>
                <LearningRows learning={certificate.learning} />
              </>
            )}
            {parts.length > 0 && <div>
              <dt>{t('Cursos')}</dt>
              <dd>
                <ul className="partes">
                  {parts.map(({ certificateId, courseName, result }) => (
                    <li key={certificateId}><Link href={`/verify/${certificateId}`}>{courseName}</Link> <PartResult result={result} /></li>
                  ))}
                </ul>
              </dd>
            </div>}
          </dl>
          {canApprove && (
            <ActionForm className="decision" action={approveProposal}>
              <Hidden values={{ id: certificate._id }} />
              <button className="boton">{t('Aprobar certificado')}</button>
            </ActionForm>
          )}
          <details className="peligro">
            <summary>{t('Rechazar')}</summary>
            <ActionForm action={rejectProposal}>
              <Hidden values={{ id: certificate._id }} />
              <label htmlFor="reason">{certificate.authorisedAt ? t('Motivo (lo verá el profesor)') : t('Motivo (lo verá la escuela)')}</label>
              <input id="reason" name="reason" maxLength={200} required />
              <button className="boton rojo">{t('Rechazar propuesta')}</button>
            </ActionForm>
          </details>
        </div>
      </div>
    </div>
  );
}

async function PartResult({ result }: { result: Result }) {
  const { t } = await getTexts();
  if (result === 'valid') return <span className="estado">{t('Auténtico')}</span>;
  if (result === 'unavailable') return <span className="nota">{t('Sin comprobar')}</span>;
  return <span className="alerta">{result === 'revoked' ? t('Revocado') : t('No fiable')}</span>;
}
