import Link from 'next/link';
import { redirect } from 'next/navigation';
import { requireProfessor } from '@/access';
import { getTexts, titled } from '@/i18n/server';
import { CourseForm } from '../../CourseForm';

export const generateMetadata = () => titled('Crear curso');

export default async function NewCourse({ searchParams }: PageProps<'/professor/courses/new'>) {
  const { memberships } = await requireProfessor();
  if (!memberships.length) redirect('/professor'); // allí se explica qué hacer
  const asked = (await searchParams).school;
  const schools = memberships.map(({ school }) => school);
  const school = schools.length === 1 ? schools[0] : schools.find(({ _id }) => String(_id) === asked);
  const { t } = await getTexts();
  return (
    <div className="pagina estrecha">
      <p className="volver"><Link href="/professor">{t('Volver')}</Link></p>
      <h1>{t('Crear curso')}</h1>
      {school ? (
        <><p className="entrada">{school.name}</p><CourseForm school={school} /></>
      ) : (
        <>
          <p className="entrada">{t('¿En qué escuela?')}</p>
          <p className="acciones paginas">
            {schools.map(({ _id, name }) => (
              <Link key={String(_id)} className="boton segundo" href={`/professor/courses/new?school=${_id}`}>{name}</Link>
            ))}
          </p>
        </>
      )}
    </div>
  );
}
