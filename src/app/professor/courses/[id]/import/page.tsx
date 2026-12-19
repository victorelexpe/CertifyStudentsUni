import Link from 'next/link';
import { requireCourse } from '@/access';
import { ActionForm } from '@/components/ActionForm';
import { Hidden } from '@/components/Certificate';
import { Table } from '@/components/Table';
import { getTexts, titled } from '@/i18n/server';
import { Invitation } from '@/models';
import { importStudents, removeInvitation } from '../../../actions';
import { RosterSource } from '../../../RosterForm';

export const generateMetadata = () => titled('Importar alumnos');

export default async function Import({ params }: PageProps<'/professor/courses/[id]/import'>) {
  const { course } = await requireCourse((await params).id);
  const { t } = await getTexts();
  const invitations = await Invitation.find({ courseId: course._id }).sort('name').lean();
  const courseId = String(course._id);
  return (
    <div className="pagina">
      <p className="volver"><Link href={`/professor/courses/${courseId}`}>{t('Volver al curso')}</Link></p>
      <h1>{t('Importar alumnos')}</h1>
      <p className="entrada">{course.name}</p>
      <ActionForm action={importStudents} fixed={<Hidden values={{ courseId }} />}><RosterSource /></ActionForm>
      {invitations.length > 0 && (
        <>
          <h2 className="apartado">{t('Pendientes de entrar')}</h2>
          <p className="entrada">{t('Se matricularán solos la primera vez que entren con ese correo.')}</p>
          <div className="panel clase">
            <Table head={[t('Nombre y apellidos'), t('Correo'), t('Opciones')]}>
              {invitations.map(({ _id, name, email }) => (
                <tr key={String(_id)}>
                  <th scope="row">{name}</th>
                  <td>{email}</td>
                  <td>
                    <ActionForm action={removeInvitation}>
                      <Hidden values={{ courseId, invitationId: String(_id) }} />
                      <button className="enlace" aria-label={t('Quitar a {name}', { name })}>{t('Quitar')}</button>
                    </ActionForm>
                  </td>
                </tr>
              ))}
            </Table>
          </div>
        </>
      )}
    </div>
  );
}
