import { requireManager } from '@/access';
import { History } from '@/components/History';
import { titled } from '@/i18n/server';
import { Course, Program } from '@/models';

export const generateMetadata = () => titled('Historial de actividad');

export default async function SchoolActivity({ params, searchParams }: PageProps<'/school/[school]/activity'>) {
  const { school } = await requireManager((await params).school);
  const [courses, programs] = await Promise.all([
    Course.find({ schoolId: school._id }).lean(), Program.find({ schoolId: school._id }).lean(),
  ]);
  return <History courses={[...courses, ...programs]} page={(await searchParams).page} school={String(school._id)} />;
}
