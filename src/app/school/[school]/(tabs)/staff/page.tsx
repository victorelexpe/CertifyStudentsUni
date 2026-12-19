import { requireManager } from '@/access';
import { ActionForm } from '@/components/ActionForm';
import { Hidden } from '@/components/Certificate';
import { Table } from '@/components/Table';
import { getTexts, titled } from '@/i18n/server';
import { Course, Staff } from '@/models';
import { addStaff, removeStaff } from '../../../actions';

export const generateMetadata = () => titled('Profesorado');

export default async function SchoolStaff({ params }: PageProps<'/school/[school]/staff'>) {
  const { school } = await requireManager((await params).school);
  const { t, plural } = await getTexts();
  const [staff, courses] = await Promise.all([
    Staff.find({ schoolId: school._id }).sort('name').lean(), Course.find({ schoolId: school._id }).lean(),
  ]);
  const schoolId = String(school._id);
  return (
    <>
      <section className="panel alta">
        <h2>{t('Añadir a un profesor')}</h2>
        <p className="nota">{t('Usa el correo con el que entra en la universidad. El nombre aparecerá en los certificados de sus cursos.')}</p>
        <ActionForm key={staff.length} className="campos" action={addStaff}>
          <Hidden values={{ schoolId }} />
          <div><label htmlFor="name">{t('Nombre y apellidos')}</label><input id="name" name="name" maxLength={100} autoComplete="off" required /></div>
          <div><label htmlFor="email">{t('Correo')}</label><input id="email" name="email" type="email" maxLength={200} autoComplete="off" required /></div>
          <button className="boton">{t('Añadir')}</button>
        </ActionForm>
      </section>
      <div className="panel clase">
        <Table head={[t('Nombre y apellidos'), t('Cursos'), t('Opciones')]}>
          {staff.map(({ _id, name, email, userId, manager }) => (
            <tr key={String(_id)}>
              <th scope="row">{name}<span>{email}</span></th>
              <td>
                {userId
                  ? plural(courses.filter(({ professorId }) => professorId === userId).length, 'curso', 'cursos')
                  : <span className="nota">{t('Aún no ha entrado')}</span>}
              </td>
              <td>
                {manager ? <span className="estado">{t('Responsable')}</span> : (
                  <details className="peligro">
                    <summary>{t('Quitar')}</summary>
                    <ActionForm action={removeStaff}>
                      <Hidden values={{ schoolId, staffId: String(_id) }} />
                      <p>{t('Dejará de entrar en sus cursos de esta escuela. Los certificados emitidos siguen siendo válidos.')}</p>
                      <button className="boton rojo">{t('Quitar a {name}', { name })}</button>
                    </ActionForm>
                  </details>
                )}
              </td>
            </tr>
          ))}
        </Table>
      </div>
    </>
  );
}
