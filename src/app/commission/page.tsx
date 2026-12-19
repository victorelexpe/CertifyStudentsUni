import Link from 'next/link';
import { requireCommission } from '@/access';
import { Table } from '@/components/Table';
import { getTexts, titled } from '@/i18n/server';
import { awaitsCommission, factsOf, isOpen } from '@/learning';
import { Course } from '@/models';
import { withSchools } from '@/services/staff';

export const generateMetadata = () => titled('Comisión de Títulos Propios');

export default async function Commission() {
  await requireCommission();
  const texts = await getTexts();
  const { t, date } = texts;
  const courses = await withSchools(await Course.find({ micro: true }).sort('name').lean());
  const pending = courses.filter(awaitsCommission);
  const decided = courses.filter(({ authorised }) => authorised);
  return (
    <div className="pagina">
      <h1>{t('Comisión de Títulos Propios')}</h1>
      <p className="entrada">{t('Las escuelas avalan las microcredenciales. No se publican ni admiten alumnos hasta que la Comisión las aprueba.')}</p>
      {pending.length > 0 ? (
        <div className="panel clase">
          <Table head={[t('Microcredencial'), t('Escuela'), t('Motivo de la revisión'), t('Decisión')]}>
            {pending.map(({ _id, name, school, approved, authorised, renewalAt }) => (
              <tr key={String(_id)}>
                <th scope="row">{name}<span>{factsOf(approved!.learning, texts)}</span></th>
                <td>{school?.name}<br /><span className="nota">{t('Por {name}, el {date}', { name: approved!.by, date: date(approved!.at) })}</span></td>
                <td>{renewalAt ? t('Renovación') : authorised ? t('Cambio en los datos') : t('Nueva')}</td>
                <td><Link className="boton" href={`/commission/${_id}`}>{t('Revisar')}<span className="oculto">: {name}</span></Link></td>
              </tr>
            ))}
          </Table>
        </div>
      ) : <div className="panel vacio"><p>{t('No hay microcredenciales pendientes.')}</p></div>}
      {decided.length > 0 && (
        <>
          <h2 className="apartado">{t('Microcredenciales aprobadas')}</h2>
          <div className="panel clase">
            <Table head={[t('Microcredencial'), t('Escuela'), t('Aprobada'), t('Vigencia')]}>
              {decided.map((course) => (
                <tr key={String(course._id)}>
                  <th scope="row">{course.name}<span>{factsOf(course.authorised!.learning, texts)}</span></th>
                  <td>{course.school?.name}</td>
                  <td>{t('Por {name}, el {date}', { name: course.authorised!.by, date: date(course.authorised!.at) })}</td>
                  <td>
                    {isOpen(course)
                      ? t('Hasta el {date}', { date: date(course.authorised!.until) })
                      : <span className="alerta">{t('Caducó el {date}', { date: date(course.authorised!.until) })}</span>}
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
