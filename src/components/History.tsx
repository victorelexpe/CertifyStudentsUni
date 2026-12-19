import Link from 'next/link';
import { getTexts } from '@/i18n/server';
import { history, pageOf } from '@/services/history';
import type { Course, Program } from '@/types';
import { Pages } from './Pages';
import { Table } from './Table';

/** Historial de uno o varios cursos. Con "school" añade de qué curso o programa es cada entrada. */
export async function History({ courses, page, school }: { courses: (Course | Program)[]; page: unknown; school?: string }) {
  const { t, plural, dateTime } = await getTexts();
  const { entries, newer, older } = await history(pageOf(page), courses);
  if (!entries.length) return <div className="panel vacio"><p>{t('Todavía no hay actividad.')}</p></div>;
  return (
    <>
      <div className="panel clase">
        <Table head={[t('Acción'), ...(school ? [t('Curso')] : []), t('Alumno'), t('Hecho por'), t('Fecha')]}>
          {entries.map(({ _id, label, action, from = 0, to = 0, certificate, course, studentName, missing, professorName, at }) => (
            <tr key={String(_id)}>
              <th scope="row">
                {t(label)}
                {action === 'progress' && <span>{t('De {from} a {to} tareas', { from, to })}</span>}
                {action === 'imported' && <span>{plural(to, 'alumno pendiente de entrar', 'alumnos pendientes de entrar')}</span>}
                {certificate && ['revoked', 'rejected', 'corrected'].includes(action)
                  && <span>{t('Motivo: {reason}', { reason: certificate.revocationReason ?? '' })}</span>}
                {certificate && <span><Link href={`/verify/${certificate._id}`}>{t('Página pública')}</Link></span>}
              </th>
              {school && course && (
                <td><Link href={`/school/${school}/${'required' in course ? 'programs' : 'courses'}/${course._id}`}>{course.name}</Link></td>
              )}
              <td>{studentName ?? (missing && t(missing))}</td>
              <td>{professorName || t('El propio alumno')}</td>
              <td><time dateTime={at.toISOString()}>{dateTime(at)}</time></td>
            </tr>
          ))}
        </Table>
      </div>
      <Pages newer={newer} older={older} />
    </>
  );
}
