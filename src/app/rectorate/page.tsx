import Link from 'next/link';
import { requireApprover } from '@/access';
import { Table } from '@/components/Table';
import { getTexts, titled } from '@/i18n/server';
import { Certificate } from '@/models';
import { groupsOf } from './proposal';

export const generateMetadata = () => titled('Rectorado');

export default async function Rectorate() {
  await requireApprover();
  const { t, plural, date } = await getTexts();
  const [proposed, decided] = await Promise.all([
    Certificate.find({ status: 'proposed' }).sort('issuedAt').lean(),
    Certificate.find({ decidedAt: { $exists: true } }).sort('-decidedAt').limit(20).lean(),
  ]);
  const groups = groupsOf(proposed);
  return (
    <div className="pagina">
      <h1>{t('Rectorado')}</h1>
      <p className="entrada">{t('Aquí llegan los certificados de programa y de microcredencial. Solo son válidos con tu aprobación.')}</p>
      {proposed.length > 0 ? (
        <div className="panel clase">
          <Table head={[t('Alumno'), t('Certificado'), t('Propuesto por'), t('Decisión')]}>
            {groups.map(([{ _id, courseId, studentName, courseName, parts, professorName, school, issuedAt }, ...others]) => (
              <tr key={_id}>
                <th scope="row">{others.length ? plural(others.length + 1, 'alumno', 'alumnos') : studentName}</th>
                <td>{courseName}<br /><span className="nota">{parts.length ? t('Programa de {courses}', { courses: plural(parts.length, 'curso', 'cursos') }) : t('Microcredencial')}</span></td>
                <td>{professorName}<br /><span className="nota">{school}, {date(issuedAt)}</span></td>
                <td><Link className="boton" href={others.length ? `/rectorate/courses/${courseId}` : `/rectorate/${_id}`}>{others.length ? t('Revisar juntos') : t('Revisar')}<span className="oculto">: {!others.length && `${studentName}, `}{courseName}</span></Link></td>
              </tr>
            ))}
          </Table>
        </div>
      ) : <div className="panel vacio"><p>{t('No hay propuestas pendientes.')}</p></div>}
      {decided.length > 0 && (
        <>
          <h2 className="apartado">{t('Últimas decisiones')}</h2>
          <div className="panel clase">
            <Table head={[t('Alumno'), t('Certificado'), t('Decisión'), t('Hecho por')]}>
              {decided.map(({ _id, studentName, courseName, school, status, revocationReason, approverName, decidedAt }) => (
                <tr key={_id}>
                  <th scope="row">{studentName}</th>
                  <td>{courseName}<br /><span className="nota">{school}</span></td>
                  <td>
                    {status === 'rejected' ? (
                      <>
                        <span className="alerta">{t('Rechazado')}</span><br />
                        <span className="nota">{t('Motivo: {reason}', { reason: revocationReason ?? '' })}</span>
                      </>
                    ) : <Link href={`/verify/${_id}`}>{t('Aprobado')}</Link>}
                    {status === 'revoked' && <><br /><span className="nota">{t('Revocado después')}</span></>}
                  </td>
                  <td>{approverName}<br /><span className="nota">{decidedAt && date(decidedAt)}</span></td>
                </tr>
              ))}
            </Table>
          </div>
        </>
      )}
    </div>
  );
}
