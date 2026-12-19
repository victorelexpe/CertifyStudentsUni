import Link from 'next/link';
import { requireManager } from '@/access';
import { ActionForm } from '@/components/ActionForm';
import { Hidden } from '@/components/Certificate';
import { Table } from '@/components/Table';
import { getTexts, titled } from '@/i18n/server';
import { Course } from '@/models';
import { addDegree, removeDegree } from '../../../actions';

export const generateMetadata = () => titled('Carreras');

export default async function Degrees({ params }: PageProps<'/school/[school]/degrees'>) {
  const { school } = await requireManager((await params).school);
  const { t, plural } = await getTexts();
  const courses = await Course.find({ schoolId: school._id }).lean();
  const schoolId = String(school._id);
  return (
    <>
      <section className="panel alta">
        <h2>{t('Añadir una carrera')}</h2>
        <ActionForm key={school.degrees.length} className="campos" action={addDegree}>
          <Hidden values={{ schoolId }} />
          <div>
            <label htmlFor="name">{t('Nombre')}</label>
            <input id="name" name="name" maxLength={120} placeholder={t('Grado en…')} autoComplete="off" required />
          </div>
          <button className="boton">{t('Añadir')}</button>
        </ActionForm>
      </section>
      {school.degrees.length > 0 && (
        <div className="panel clase">
          <Table head={[t('Carrera'), t('Cursos'), t('Opciones')]}>
            {school.degrees.map(({ _id, name }) => {
              const count = courses.filter(({ degreeIds = [] }) => degreeIds.some((id) => id.equals(_id))).length;
              return (
                <tr key={String(_id)}>
                  <th scope="row">{name}</th>
                  <td>{plural(count, 'curso', 'cursos')}</td>
                  <td>
                    {count > 0 ? <Link href={`/school/${schoolId}?degree=${_id}`}>{t('Ver cursos')}</Link> : (
                      <ActionForm action={removeDegree}>
                        <Hidden values={{ schoolId, degreeId: String(_id) }} />
                        <button className="enlace">{t('Quitar')}</button>
                      </ActionForm>
                    )}
                  </td>
                </tr>
              );
            })}
          </Table>
        </div>
      )}
    </>
  );
}
