import Link from 'next/link';
import { requireSchoolCourse } from '@/access';
import { ActionForm } from '@/components/ActionForm';
import { CertificateLinks, Hidden } from '@/components/Certificate';
import { LearningRows, MicroStatus } from '@/components/Learning';
import { Table } from '@/components/Table';
import { getTexts } from '@/i18n/server';
import { canRenew, reviewOf, stamp } from '@/learning';
import { Certificate, Staff } from '@/models';
import { classOf } from '@/services/roster';
import { withSchools } from '@/services/staff';
import { askRenewal, assignProfessor, decideLearning } from '../../../actions';
import { NewTab } from '@/components/NewTab';
import type { Course } from '@/types';

export async function generateMetadata({ params }: PageProps<'/school/[school]/courses/[id]'>) {
  const { school, id } = await params;
  return { title: (await requireSchoolCourse(school, id)).course.name };
}

/** Un curso visto por la escuela: puede cambiar quién lo imparte, pero no el progreso ni los certificados. */
export default async function SchoolCourse({ params }: PageProps<'/school/[school]/courses/[id]'>) {
  const { school: schoolId, id } = await params;
  const { course, user } = await requireSchoolCourse(schoolId, id);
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
      {course.micro && <p className="nota">{t('Microcredencial')}</p>}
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

      {course.micro && <MicroStatus course={course} />}
      {canRenew(course) && course.professorId !== user.id && (
        <ActionForm className="panel asignado" action={askRenewal}>
          <Hidden values={{ schoolId, courseId: id }} />
          <p>{t('Pide la renovación cuando la Junta de Centro la apoye. Si se concede, valdrá tres años más.')}</p>
          <button className="boton">{t('Pedir la renovación')}</button>
        </ActionForm>
      )}
      <Review schoolId={schoolId} course={course} own={course.professorId === user.id} />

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

/** Datos académicos del curso: los que hay que revisar y, al lado, los que están en uso. */
async function Review({ schoolId, course, own }: { schoolId: string; course: Course; own: boolean }) {
  const { t, date } = await getTexts();
  const state = reviewOf(course);
  const { learning, approved, learningReturned, learningSentAt } = course;
  if (!learning) return null;
  const inUse = approved && (
    <div className="panel datos">
      <h2>{t('Datos académicos aprobados')}</h2>
      <p className="nota">{t('Por {name}, el {date}', { name: approved.by, date: date(approved.at) })}</p>
      <dl><LearningRows learning={approved.learning} /></dl>
    </div>
  );
  if (state === 'approved') return inUse;
  const hidden = { schoolId, courseId: String(course._id), sentAt: stamp(learningSentAt) };
  return (
    <div className={approved ? 'revision doble' : 'revision'}>
      <div className="panel datos destacado">
        <h2>{state === 'returned' ? t('Datos académicos devueltos') : t('Datos académicos por aprobar')}</h2>
        {learningReturned && <p className="nota">{t('Motivo: {reason}', { reason: learningReturned })}</p>}
        <dl><LearningRows learning={learning} /></dl>
        {own ? <p className="alerta">{t('No puedes revisar los datos de un curso que impartes: debe hacerlo otro responsable.')}</p> : (
          <>
            <ActionForm className="decision" action={decideLearning}>
              <Hidden values={{ ...hidden, decision: 'approve' }} />
              <p className="nota">
                {course.micro
                  ? t('Apruébalos cuando la Junta de Centro avale la microcredencial. Después decide la Comisión de Títulos Propios.')
                  : t('Saldrán en los certificados que se emitan desde ahora, con la fecha de aprobación. Los ya emitidos no cambian.')}
              </p>
              <button className="boton">{t('Aprobar datos')}</button>
            </ActionForm>
            {state === 'pending' && (
              <details className="peligro">
                <summary>{t('Devolver al profesor')}</summary>
                <ActionForm action={decideLearning}>
                  <Hidden values={{ ...hidden, decision: 'return' }} />
                  <label htmlFor="reason">{t('Motivo (lo verá el profesor)')}</label>
                  <input id="reason" name="reason" maxLength={200} required />
                  <button className="boton rojo">{t('Devolver datos')}</button>
                </ActionForm>
              </details>
            )}
          </>
        )}
      </div>
      {inUse}
    </div>
  );
}
