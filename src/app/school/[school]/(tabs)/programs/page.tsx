import Link from 'next/link';
import { requireManager } from '@/access';
import { Table } from '@/components/Table';
import { getTexts, titled } from '@/i18n/server';
import { Course, Program } from '@/models';
import { candidatesOf } from '@/services/programs';

export const generateMetadata = () => titled('Programas');

export default async function Programs({ params }: PageProps<'/school/[school]/programs'>) {
  const { school } = await requireManager((await params).school);
  const { t, plural } = await getTexts();
  const [courseCount, programs] = await Promise.all([
    Course.countDocuments({ schoolId: school._id }), Program.find({ schoolId: school._id }).sort('name').lean(),
  ]);
  const canCreate = courseCount > 1;
  const candidates = await Promise.all(programs.map(candidatesOf));
  const base = `/school/${school._id}/programs`;
  return (
    <>
      <div className="titular programas">
        <p className="entrada">{t('Un programa reúne varios cursos. Cuando alguien los completa, la escuela propone su certificado y el rectorado lo aprueba.')}</p>
        {canCreate && <Link className="boton" href={`${base}/new`}>{t('Crear programa')}</Link>}
      </div>
      {programs.length > 0 ? (
        <div className="panel clase">
          <Table head={[t('Programa'), t('Cursos'), t('Certificados'), t('Por hacer')]}>
            {programs.map(({ _id, name, degreeId, required, optionalCount }, index) => {
              const rows = candidates[index];
              const [ready, proposed, affected] = (['ready', 'proposed', 'affected'] as const)
                .map((state) => rows.filter((row) => row[state]).length);
              const degree = school.degrees.find((item) => degreeId && item._id.equals(degreeId));
              return (
                <tr key={String(_id)}>
                  <th scope="row"><Link href={`${base}/${_id}`}>{name}</Link>{degree && <span>{degree.name}</span>}</th>
                  <td>{plural(required.length + optionalCount, 'curso', 'cursos')}</td>
                  <td>{plural(rows.filter(({ certificate }) => certificate).length, 'certificado', 'certificados')}</td>
                  <td>
                    {ready > 0 && <span className="estado">{t('{count} por proponer', { count: ready })}</span>}{' '}
                    {proposed > 0 && <span className="nota">{t('{count} en el rectorado', { count: proposed })}</span>}{' '}
                    {affected > 0 && <span className="alerta">{t('{count} por revisar', { count: affected })}</span>}
                  </td>
                </tr>
              );
            })}
          </Table>
        </div>
      ) : !canCreate && <div className="panel vacio"><p>{t('Hacen falta al menos dos cursos en la escuela.')}</p></div>}
    </>
  );
}
