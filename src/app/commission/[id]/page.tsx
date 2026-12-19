import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ActionForm } from '@/components/ActionForm';
import { Hidden } from '@/components/Certificate';
import { LearningRows } from '@/components/Learning';
import { NewTab } from '@/components/NewTab';
import { getTexts, titled } from '@/i18n/server';
import { awaitsCommission, sameLearning, stamp, validUntil } from '@/learning';
import { decideMicro } from '../actions';
import { requireMicro } from '../course';

export const generateMetadata = () => titled('Revisar microcredencial');

export default async function Micro({ params }: PageProps<'/commission/[id]'>) {
  const { course, own } = await requireMicro((await params).id);
  if (!awaitsCommission(course)) redirect('/commission');
  const { t, date } = await getTexts();
  const { approved, authorised } = course;
  const before = authorised && !sameLearning(approved!.learning, authorised.learning) && authorised;
  const hidden = { courseId: String(course._id), endorsedAt: stamp(approved!.at) };
  return (
    <div className="pagina">
      <p className="volver"><Link href="/commission">{t('Comisión de Títulos Propios')}</Link></p>
      <h1>{course.name}</h1>
      <p className="entrada">{course.description} <a href={course.website} target="_blank" rel="noopener noreferrer">{t('Página del curso')}<NewTab /></a></p>
      {own && <p className="alerta">{t('No puedes decidir sobre una microcredencial que impartes o que has avalado.')}</p>}
      <div className={before ? 'revision doble' : 'revision'}>
        <div className="panel datos destacado">
          <h2>{course.renewalAt ? t('Renovación') : before ? t('Cambio en los datos') : t('Propuesta')}</h2>
          <dl>
            <div><dt>{t('Escuela')}</dt><dd>{course.school?.name}</dd></div>
            <div><dt>{t('Profesor')}</dt><dd>{course.professorName}</dd></div>
            <div><dt>{t('Aval de la escuela')}</dt><dd>{t('Por {name}, el {date}', { name: approved!.by, date: date(approved!.at) })}</dd></div>
            <LearningRows learning={approved!.learning} />
          </dl>
          {!own && (
            <>
              <ActionForm className="decision" action={decideMicro}>
                <Hidden values={{ ...hidden, decision: 'approve' }} />
                <p className="nota">{t('Si la apruebas, valdrá hasta el {date}.', { date: date(validUntil(course)) })}</p>
                <button className="boton">{t('Aprobar microcredencial')}</button>
              </ActionForm>
              <details className="peligro">
                <summary>{t('Devolver a la escuela')}</summary>
                <ActionForm action={decideMicro}>
                  <Hidden values={{ ...hidden, decision: 'return' }} />
                  <label htmlFor="reason">{t('Motivo (lo verán la escuela y el profesor)')}</label>
                  <input id="reason" name="reason" maxLength={200} required />
                  <button className="boton rojo">{t('Devolver microcredencial')}</button>
                </ActionForm>
              </details>
            </>
          )}
        </div>
        {before && (
          <div className="panel datos">
            <h2>{t('Aprobada ahora')}</h2>
            <p className="nota">{t('Por {name}, el {date}', { name: before.by, date: date(before.at) })}</p>
            <dl><LearningRows learning={before.learning} /></dl>
          </div>
        )}
      </div>
    </div>
  );
}
