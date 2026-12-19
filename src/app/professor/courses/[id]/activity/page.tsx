import Link from 'next/link';
import { requireCourse } from '@/access';
import { History } from '@/components/History';
import { getTexts, titled } from '@/i18n/server';

export const generateMetadata = () => titled('Historial de actividad');

export default async function CourseActivity({ params, searchParams }: PageProps<'/professor/courses/[id]/activity'>) {
  const { course } = await requireCourse((await params).id);
  const { t } = await getTexts();
  return (
    <div className="pagina">
      <p className="volver"><Link href={`/professor/courses/${course._id}`}>{t('Volver al curso')}</Link></p>
      <h1>{t('Historial de actividad')}</h1>
      <p className="entrada">{course.name}. {t('Las emisiones y revocaciones quedan además en el registro de certificados.')}</p>
      <History courses={[course]} page={(await searchParams).page} />
    </div>
  );
}
