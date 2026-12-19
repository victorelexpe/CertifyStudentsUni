import { requireProgram } from '@/access';
import { titled } from '@/i18n/server';
import { ProgramForm } from '../../ProgramForm';

export const generateMetadata = () => titled('Editar programa');

export default async function EditProgram({ params }: PageProps<'/school/[school]/programs/[id]/edit'>) {
  const { school: schoolId, id } = await params;
  const { school, program } = await requireProgram(schoolId, id);
  return <ProgramForm school={school} program={program} />;
}
