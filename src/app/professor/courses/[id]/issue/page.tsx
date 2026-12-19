import Link from 'next/link';
import { requireCourse } from '@/access';
import { ActionForm } from '@/components/ActionForm';
import { Hidden, Previews } from '@/components/Certificate';
import { AcademicStatus } from '@/components/Learning';
import { getTexts, titled } from '@/i18n/server';
import { stamp } from '@/learning';
import { Certificate } from '@/models';
import { classOf } from '@/services/roster';
import { issueCertificates } from '../../../actions';

export const generateMetadata = () => titled('Revisar y emitir');

/** Vista previa: el profesor ve cada certificado tal como quedará antes de emitirlo. */
export default async function Issue({ params, searchParams }: PageProps<'/professor/courses/[id]/issue'>) {
  const { course } = await requireCourse((await params).id);
  const { t, plural } = await getTexts();
  const selected = [(await searchParams).student ?? []].flat();
  const [students, active] = await Promise.all([
    classOf(course._id), Certificate.find({ courseId: course._id, active: true }).lean(),
  ]);
  const items = students
    .filter(({ student, completedTasks }) => selected.includes(student._id) && completedTasks >= course.tasks)
    .map(({ student }) => ({ student, certificate: active.find(({ studentId }) => studentId === student._id) }))
    .filter(({ certificate }) => certificate?.status !== 'issued')
    .map(({ student, certificate }) => ({
      student,
      data: certificate ?? {
        studentName: student.displayName ?? '',
        school: course.school?.name,
        courseName: course.name,
        courseDescription: course.description,
        professorName: course.professorName,
        learning: course.approved?.learning,
        learningApprovedAt: course.approved?.at,
      },
    }));
  const back = <p className="volver"><Link href={`/professor/courses/${course._id}`}>{t('Volver al curso')}</Link></p>;
  if (!items.length) {
    return <div className="pagina">{back}<h1>{t('Revisar y emitir')}</h1><p className="entrada">{t('Marca al menos un alumno que haya terminado.')}</p></div>;
  }
  return (
    <ActionForm className="pagina" action={issueCertificates}>
      <Hidden values={{ courseId: String(course._id), approvedAt: stamp(course.approved?.at) }} />
      {back}
      <div className="titular">
        <div>
          <h1>{t('Revisar y emitir')}</h1>
          <p className="entrada">{t('Comprueba los nombres. Una vez emitido, un certificado no se edita: solo se puede revocar y emitir otro.')}</p>
        </div>
        <button className="boton">{t('Emitir')} {plural(items.length, 'certificado', 'certificados')}</button>
      </div>
      <AcademicStatus course={course} />
      <Previews items={items} />
    </ActionForm>
  );
}
