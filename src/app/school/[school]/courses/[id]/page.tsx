import Link from 'next/link';
import { requireSchoolCourse } from '@/access';
import { ActionForm } from '@/components/ActionForm';
import { CertificateLinks, Hidden } from '@/components/Certificate';
import { Table } from '@/components/Table';
import { getTexts } from '@/i18n/server';
import { Certificate, Staff } from '@/models';
import { classOf } from '@/services/roster';
import { withSchools } from '@/services/staff';
import { assignProfessor } from '../../../actions';
import { NewTab } from '@/components/NewTab';

export async function generateMetadata({ params }: PageProps<'/school/[school]/courses/[id]'>) {
  const { school, id } = await params;
  return { title: (await requireSchoolCourse(school, id)).course.name };
}

/** Un curso visto por la escuela: puede cambiar quién lo imparte, pero no el progreso ni los certificados. */
export default async function SchoolCourse({ params }: PageProps<'/school/[school]/courses/[id]'>) {
  const { school: schoolId, id } = await params;
  const { course } = await requireSchoolCourse(schoolId, id);
  const { t, plural } = await getTexts();
  const [[{ degrees }], rows, active, staff] = await Promise.all([
    withSchools([course]),
    classOf(course._id),
    Certificate.find({ courseId: course._id, status: 'issued' }).lean(),
    Staff.find({ schoolId, userId: { $ne: null as never } }).sort('name').lean(),
  ]);
  const others = staff.filter(({ userId }) => userId !== course.professorId);
  // El profesor ya no está en la escuela: nadie puede emitir en este curso hasta asignar otro.
  const orphan = others.length === staff.length;
  return (
    <div className="pagina">
      <p className="volver"><Link href={`/school/${schoolId}`}>{t('Cursos de la escuela')}</Link></p>
      <h1>{course.name}</h1>
      <p className="entrada">{course.description} <a href={course.website} target="_blank" rel="noopener noreferrer">{t('Página del curso')}<NewTab /></a></p>
      {degrees.length > 0 && <p className="nota">{degrees.map(({ name }) => name).join(', ')}</p>}

      <div className={orphan ? 'panel asignado destacado' : 'panel asignado'}>
        <p>
          {t('Profesor')}: <b>{course.professorName}</b>
          {orphan && <>. {t('Ya no está en la escuela: elige quién continúa con el curso.')}</>}
        </p>
        {others.length > 0 && (
          <ActionForm key={course.professorId} className="filtro" action={assignProfessor}>
            <Hidden values={{ schoolId, courseId: id }} />
            <select name="userId" aria-label={t('Nuevo profesor')} required defaultValue="">
              <option value="">{t('Elige un profesor')}</option>
              {others.map(({ userId, name }) => <option key={userId} value={userId}>{name}</option>)}
            </select>
            <button className="boton segundo">{t('Cambiar profesor')}</button>
          </ActionForm>
        )}
      </div>

      {rows.length > 0 ? (
        <section className="panel clase">
          <div className="barra">
            <p><b>{plural(rows.length, 'alumno', 'alumnos')}</b> {t('Solo el profesor del curso puede cambiar el progreso, emitir o revocar.')}</p>
          </div>
          <Table head={[t('Alumno'), t('Tareas completadas'), t('Certificado')]}>
            {rows.map(({ id: key, student, completedTasks }) => {
              const certificate = active.find(({ studentId }) => studentId === student._id);
              return (
                <tr key={key}>
                  <th scope="row">{student.displayName}<span>{student.email}</span></th>
                  <td>{completedTasks} {t('de {total}', { total: course.tasks })}</td>
                  <td>
                    {certificate
                      ? <div className="emitido"><CertificateLinks id={certificate._id} /></div>
                      : <span className="nota">{completedTasks >= course.tasks ? t('Pendiente de emitir') : t('En curso')}</span>}
                  </td>
                </tr>
              );
            })}
          </Table>
        </section>
      ) : <div className="panel vacio"><p>{t('Todavía no hay alumnos matriculados.')}</p></div>}
    </div>
  );
}
