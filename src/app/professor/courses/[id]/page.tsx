import Form from 'next/form';
import Link from 'next/link';
import { requireCourse } from '@/access';
import { ActionForm } from '@/components/ActionForm';
import { Hidden, IssuedCertificate, KeptCertificates } from '@/components/Certificate';
import { AcademicStatus } from '@/components/Learning';
import { NotebookBar } from '@/components/NotebookBar';
import { Table } from '@/components/Table';
import { Tasks } from '@/components/Tasks';
import { container } from '@/container';
import { getTexts } from '@/i18n/server';
import { Certificate, Invitation } from '@/models';
import { classOf } from '@/services/roster';
import { decideName, revokeCertificate, saveProgress } from '../../actions';
import { NewTab } from '@/components/NewTab';

export async function generateMetadata({ params }: PageProps<'/professor/courses/[id]'>) {
  return { title: (await requireCourse((await params).id)).course.name };
}

/** El cuaderno del profesor: progreso y certificados de toda la clase. */
export default async function Course({ params }: PageProps<'/professor/courses/[id]'>) {
  const { course } = await requireCourse((await params).id);
  const { t, plural } = await getTexts();
  const micro = Boolean(course.micro);
  const [students, active, waiting, rejections] = await Promise.all([
    classOf(course._id),
    Certificate.find({ courseId: course._id, active: true }).lean(),
    Invitation.countDocuments({ courseId: course._id }),
    Certificate.find({ courseId: course._id, status: 'rejected' }).sort('decidedAt').lean(),
  ]);
  const rows = students.map((row) => {
    const certificate = active.find(({ studentId }) => studentId === row.student._id);
    return {
      ...row,
      issued: certificate?.status === 'issued' ? certificate : null,
      pending: certificate?.status === 'pending',
      proposed: certificate?.status === 'proposed',
      rejected: certificate ? undefined : rejections.findLast(({ studentId }) => studentId === row.student._id),
      finished: row.completedTasks >= course.tasks,
    };
  });
  const kept = active.filter(({ status, studentId }) => status === 'issued' && !students.some(({ student }) => student._id === studentId));
  const requests = students.flatMap(({ student }) => (
    student.nameRequest && !student.nameRequest.rejected ? [{ student, name: student.nameRequest.name }] : []));
  const canIssue = !micro || Boolean(course.authorised);
  const ready = canIssue ? rows.filter(({ finished, issued, proposed }) => finished && !issued && !proposed).length : 0;
  const editable = rows.some(({ issued, pending, proposed }) => !issued && !pending && !proposed);
  const base = `/professor/courses/${course._id}`;
  return (
    <div className="pagina">
      <p className="volver"><Link href="/professor">{t('Todos los cursos')}</Link></p>
      <div className="titular">
        <div>
          <h1>{course.name}</h1>
          {micro && <p className="nota">{t('Microcredencial')}</p>}
          <p className="entrada">{course.description} <a href={course.website} target="_blank" rel="noopener noreferrer">{t('Página del curso')}<NewTab /></a></p>
        </div>
        <nav className="acciones" aria-label={t('Opciones del curso')}>
          {canIssue && container().moodle && <Link className="boton segundo" href={`${base}/moodle`}>{t('Traer de Moodle')}</Link>}
          {canIssue && <Link className="boton segundo" href={`${base}/import`}>{t('Importar alumnos')}</Link>}
          <Link className="boton segundo" href={`${base}/activity`}>{t('Historial')}</Link>
          <Link className="boton segundo" href={`${base}/edit`}>{t('Editar curso')}</Link>
        </nav>
      </div>

      {waiting > 0 && (
        <p className="nota">
          {plural(waiting, 'alumno importado aún no ha entrado', 'alumnos importados aún no han entrado')}. <Link href={`${base}/import`}>{t('Ver lista')}</Link>
        </p>
      )}

      <AcademicStatus course={course} />

      {requests.map(({ student, name }) => (
        <ActionForm key={`${student._id} ${name}`} className="panel destacado asignado" action={decideName}>
          <Hidden values={{ courseId: String(course._id), studentId: student._id, name }} />
          <div>
            <h2>{t('Petición para corregir un nombre')}</h2>
            <p>{t('{current} pide figurar como {name} en sus certificados.', { current: student.displayName ?? student.username, name })}</p>
            <p className="nota">{student.email}</p>
          </div>
          <div className="acciones">
            <button className="boton segundo" name="decision" value="reject">{t('Rechazar')}</button>
            <button className="boton" name="decision" value="accept">{t('Aceptar cambio')}</button>
          </div>
        </ActionForm>
      ))}

      {rows.length > 0 ? (
        // Con otros datos guardados se parte de cero: ningún cambio queda a medias.
        <div key={rows.map(({ id, completedTasks }) => `${id}:${completedTasks}`).join()}>
          <ActionForm id="progreso" action={saveProgress}><Hidden values={{ courseId: String(course._id) }} /></ActionForm>
          <Form id="emitir" action={`${base}/issue`}>{null}</Form>
          <section className="panel clase">
            <NotebookBar unsaved={t('Hay cambios sin guardar.')} save={editable ? t('Guardar progreso') : undefined}
              review={ready ? (micro ? t('Revisar y proponer') : t('Revisar y emitir')) : undefined}>
              <b>{plural(rows.length, 'alumno', 'alumnos')}</b>{' '}
              {t(micro ? '{ready} por proponer, {issued} con certificado' : '{ready} por emitir, {issued} con certificado', { ready, issued: rows.filter(({ issued }) => issued).length })}
            </NotebookBar>
            <Table head={[t('Alumno'), t('Tareas completadas'), t('Certificado')]}>
              {rows.map(({ id, student, completedTasks, issued, pending, proposed, rejected, finished }) => (
                <tr key={id}>
                  <th scope="row">{student.displayName}<span>{student.email}</span></th>
                  <td>
                    {issued || pending || proposed
                      ? <Tasks done={completedTasks} total={course.tasks} />
                      : <Progress id={id} name={student.displayName ?? ''} done={completedTasks} total={course.tasks} />}
                  </td>
                  <td>
                    {issued ? (
                      <IssuedCertificate certificate={issued} correct={`${base}/correct`} revoke={revokeCertificate} hidden={{ courseId: String(course._id) }} />
                    ) : proposed ? <span className="estado">{t('Pendiente del rectorado')}</span> : finished && canIssue ? (
                      <>
                      {rejected && <p className="alerta">{t('Rechazado por el rectorado. Motivo: {reason}', { reason: rejected.revocationReason ?? '' })}</p>}
                      <label className="marcar">
                        <input type="checkbox" form="emitir" name="student" value={student._id} defaultChecked /> {pending ? t('Falta registrarlo') : micro ? t('Listo para proponer') : t('Listo para emitir')}
                      </label>
                      </>
                    ) : <span className="nota">{finished ? t('Pendiente de emitir') : t('En curso')}</span>}
                  </td>
                </tr>
              ))}
            </Table>
          </section>
        </div>
      ) : <div className="panel"><p>{t('Todavía no hay alumnos matriculados. Aparecerán aquí cuando se apunten.')}</p></div>}
      <KeptCertificates certificates={kept} revoke={revokeCertificate} hidden={{ courseId: String(course._id) }} />
    </div>
  );
}

/** Una casilla por tarea o, si son muchas, un número. */
async function Progress({ id, name, done, total }: { id: string; name: string; done: number; total: number }) {
  const { t } = await getTexts();
  const label = t('Tareas completadas por {name}', { name });
  return (
    <>
      <input type="hidden" form="progreso" name={`was_${id}`} value={done} />
      {total <= 12 ? (
        <fieldset className="celdas">
          <legend>{label}</legend>
          {Array.from({ length: total + 1 }, (_, value) => (
            <label key={value}>
              <input type="radio" form="progreso" name={`done_${id}`} value={value} defaultChecked={value === done} /><span>{value}</span>
            </label>
          ))}
        </fieldset>
      ) : (
        <label className="contador">
          <input type="number" form="progreso" name={`done_${id}`} min="0" max={total} defaultValue={done} required aria-label={label} /> {t('de {total}', { total })}
        </label>
      )}
    </>
  );
}
