import Link from 'next/link';
import { requireCourse } from '@/access';
import { getTexts, titled } from '@/i18n/server';
import { Enrollment } from '@/models';
import { CourseForm } from '../../../CourseForm';

export const generateMetadata = () => titled('Editar curso');

export default async function EditCourse({ params }: PageProps<'/professor/courses/[id]/edit'>) {
  const { course } = await requireCourse((await params).id);
  const finished = await Enrollment.exists({ courseId: course._id, completedTasks: { $gte: course.tasks } });
  const { t } = await getTexts();
  return (
    <div className="pagina estrecha">
      <p className="volver"><Link href={`/professor/courses/${course._id}`}>{t('Volver')}</Link></p>
      <h1>{t('Editar curso')}</h1>
      {course.school && <p className="entrada">{course.school.name}</p>}
      <CourseForm course={course} school={course.school} tasksLocked={Boolean(finished)} />
    </div>
  );
}
