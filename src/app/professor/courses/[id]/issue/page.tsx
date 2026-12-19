import Link from 'next/link';
import { requireCourse } from '@/access';
import { ActionForm } from '@/components/ActionForm';
import { Hidden, Previews } from '@/components/Certificate';
import { AcademicStatus } from '@/components/Learning';
import { getTexts, titled } from '@/i18n/server';
import { inUse, stamp } from '@/learning';
import { Certificate } from '@/models';
import { classOf } from '@/services/roster';
import { issueCertificates } from '../../../actions';

export const generateMetadata = () => titled('Revisar y emitir');

/** Vista previa: el profesor ve cada certificado tal como quedará antes de emitirlo. */
export default async function Issue({ params, searchParams }: PageProps<'/professor/courses/[id]/issue'>) {
  const { course } = await requireCourse((await params).id);
  const { t, plural } = await getTexts();
  const micro = Boolean(course.micro);
  const title = micro ? t('Revisar y proponer') : t('Revisar y emitir');
  const details = inUse(course);
  const selected = [(await searchParams).student ?? []].flat();
  const [students, active] = await Promise.all([
    classOf(course._id), Certificate.find({ courseId: course._id, active: true }).lean(),
  ]);
  const items = students
    .filter(({ student, completedTasks }) => selected.includes(student._id) && completedTasks >= course.tasks)
    .map(({ student }) => ({ student, certificate: active.find(({ studentId }) => studentId === student._id) }))
    .filter(({ certificate }) => certificate?.status !== 'issued' && certificate?.status !== 'proposed')
    .map(({ student, certificate }) => ({
      student,
      data: certificate ?? {
        studentName: student.displayName ?? '',
        school: course.school?.name,
        courseName: course.name,
        courseDescription: course.description,
        professorName: course.professorName,
        ...details,
      },
    }));
  const back = <p className="volver"><Link href={`/professor/courses/${course._id}`}>{t('Volver al curso')}</Link></p>;
  if (!items.length || (micro && !details)) {
    return <div className="pagina">{back}<h1>{title}</h1><p className="entrada">{t('Marca al menos un alumno que haya terminado.')}</p></div>;
  }
  return (
    <ActionForm className="pagina" action={issueCertificates}>
      <Hidden values={{ courseId: String(course._id), approvedAt: stamp(details?.authorisedAt ?? details?.learningApprovedAt) }} />
      {back}
      <div className="titular">
        <div>
          <h1>{title}</h1>
          <p className="entrada">{micro && <>{t('El certificado será válido cuando lo firme el rectorado.')} </>}{t('Comprueba los nombres. Una vez emitido, un certificado no se edita: para corregirlo hay que emitir otro.')}</p>
        </div>
        <button className="boton">{micro ? t('Enviar al rectorado') : t('Emitir')} {plural(items.length, 'certificado', 'certificados')}</button>
      </div>
      <AcademicStatus course={course} />
      <Previews items={items} />
    </ActionForm>
  );
}
