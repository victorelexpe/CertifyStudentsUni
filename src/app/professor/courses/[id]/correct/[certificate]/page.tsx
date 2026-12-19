import Link from 'next/link';
import { redirect } from 'next/navigation';
import { requireCourse } from '@/access';
import { Correction, draftOf } from '@/components/Correction';
import { container } from '@/container';
import { getTexts, titled } from '@/i18n/server';
import { Certificate } from '@/models';
import { classOf } from '@/services/roster';
import { correctCertificate } from '../../../../actions';

export const generateMetadata = () => titled('Corregir certificado');

export default async function Correct({ params }: PageProps<'/professor/courses/[id]/correct/[certificate]'>) {
  const { id, certificate: certificateId } = await params;
  const { course } = await requireCourse(id);
  const base = `/professor/courses/${course._id}`;
  const [certificate, students] = await Promise.all([
    Certificate.findOne({ _id: certificateId, courseId: course._id, status: 'issued' }).lean(), classOf(course._id),
  ]);
  const row = students.find(({ student }) => student._id === certificate?.studentId);
  if (!certificate || !row) redirect(base);
  const { t } = await getTexts();
  const inProgram = await Certificate.exists({ 'parts.certificateId': certificate._id, active: true });
  return (
    <Correction certificate={certificate} {...await draftOf(() => container().certificates.forCourse({ student: row.student, course, enrollment: row }))}
      back={{ href: base, label: t('Volver al curso') }} action={correctCertificate} hidden={{ courseId: String(course._id) }} signed={Boolean(course.micro)}
      notes={inProgram ? t('Forma parte del certificado de un programa: la escuela tendrá que corregir también ese.') : undefined}>
      <li>{t('El nombre: el alumno pide el cambio desde su página y tú lo aceptas en la del curso.')}</li>
      <li>{t('El curso y sus datos académicos:')} <Link href={`${base}/edit`}>{t('Editar curso')}</Link>. {t('Los datos académicos necesitan además la aprobación de la escuela.')}</li>
    </Correction>
  );
}
