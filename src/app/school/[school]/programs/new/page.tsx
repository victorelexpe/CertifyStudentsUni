import { requireManager } from '@/access';
import { titled } from '@/i18n/server';
import { ProgramForm } from '../ProgramForm';

export const generateMetadata = () => titled('Crear programa');

export default async function NewProgram({ params }: PageProps<'/school/[school]/programs/new'>) {
  const { school } = await requireManager((await params).school);
  return <ProgramForm school={school} />;
}
