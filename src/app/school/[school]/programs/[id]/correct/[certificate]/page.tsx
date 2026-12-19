import Link from 'next/link';
import { redirect } from 'next/navigation';
import { requireProgram } from '@/access';
import { Correction, draftOf } from '@/components/Correction';
import { container } from '@/container';
import { getTexts, titled } from '@/i18n/server';
import { candidatesOf } from '@/services/programs';
import { getUser } from '@/session';
import { correctProgramCertificate } from '../../../../../actions';

export const generateMetadata = () => titled('Corregir certificado');

export default async function Correct({ params }: PageProps<'/school/[school]/programs/[id]/correct/[certificate]'>) {
  const { school: schoolId, id, certificate: certificateId } = await params;
  const { school, program, managerName } = await requireProgram(schoolId, id);
  const base = `/school/${schoolId}/programs/${id}`;
  const row = (await candidatesOf(program)).find(({ certificate }) => certificate?._id === certificateId);
  if (!row?.certificate) redirect(base);
  const { t } = await getTexts();
  const managerId = (await getUser())!.id;
  return (
    <Correction certificate={row.certificate} signed
      {...await draftOf(() => container().certificates.forProgram({ student: row.student, program, school, managerId, managerName, parts: row.finished ? row.parts : null }))}
      back={{ href: base, label: t('Volver al programa') }} action={correctProgramCertificate} hidden={{ schoolId, programId: id }}>
      <li>{t('El nombre y los cursos: cada profesor corrige primero el certificado de su curso.')}</li>
      <li>{t('El programa:')} <Link href={`${base}/edit`}>{t('Editar programa')}</Link>.</li>
    </Correction>
  );
}
