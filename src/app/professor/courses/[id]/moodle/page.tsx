import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireCourse, requireProfessor } from '@/access';
import { ActionForm } from '@/components/ActionForm';
import { Hidden } from '@/components/Certificate';
import { container } from '@/container';
import { isAppError } from '@/errors';
import { getTexts, titled } from '@/i18n/server';
import { syncMoodle } from '../../../actions';
import { MoodleSource } from '../../../MoodleSource';

export const generateMetadata = () => titled('Traer de Moodle');

export default async function Moodle({ params }: PageProps<'/professor/courses/[id]/moodle'>) {
  const { course } = await requireCourse((await params).id);
  const { user } = await requireProfessor();
  const { moodle } = container();
  if (!moodle) notFound();
  const { t, dateTime } = await getTexts();
  // Se consulta antes de pintar: si Moodle no responde, se explica aquí mismo.
  const problem = await moodle.coursesOf(user.email).then(() => null, (error) => {
    if (!isAppError(error)) throw error;
    return t(error.message, error.params);
  });
  const courseId = String(course._id);
  return (
    <div className="pagina">
      <p className="volver"><Link href={`/professor/courses/${courseId}`}>{t('Volver al curso')}</Link></p>
      <h1>{t('Traer de Moodle')}</h1>
      <p className="entrada">{course.name}</p>
      <p className="nota">{t('Trae los alumnos de un curso de Moodle y lo que llevan hecho. Solo se leen datos: en Moodle no cambia nada.')}</p>
      {course.moodle && (
        <p className="nota">{t('Última vez: {date}, desde «{name}».', { date: dateTime(course.moodle.syncedAt), name: course.moodle.name })}</p>
      )}
      {problem
        ? <p className="alerta fallo" role="alert">{problem}</p>
        : <ActionForm action={syncMoodle} fixed={<Hidden values={{ courseId }} />}><MoodleSource email={user.email} chosen={course.moodle?.id} /></ActionForm>}
    </div>
  );
}
