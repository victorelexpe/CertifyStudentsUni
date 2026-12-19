import Form from 'next/form';
import Link from 'next/link';
import { requireManager } from '@/access';
import { Table } from '@/components/Table';
import { getTexts } from '@/i18n/server';
import { canRenew, reviewOf } from '@/learning';
import { Certificate, Course, Enrollment } from '@/models';
import { withSchools } from '@/services/staff';

export async function generateMetadata({ params }: PageProps<'/school/[school]'>) {
  return { title: (await requireManager((await params).school)).school.name };
}

export default async function SchoolCourses({ params, searchParams }: PageProps<'/school/[school]'>) {
  const { school } = await requireManager((await params).school);
  const asked = (await searchParams).degree;
  const { t, plural } = await getTexts();
  const courses = await withSchools(await Course.find({ schoolId: school._id }).sort('name').lean());
  if (!courses.length) {
    return <div className="panel vacio"><p>{t('Todavía no hay cursos. Añade al profesorado para que pueda crearlos.')}</p></div>;
  }
  const inCourses = { courseId: { $in: courses.map(({ _id }) => _id) } };
  const [enrollments, inForce] = await Promise.all([
    Enrollment.find(inCourses).lean(), Certificate.find({ ...inCourses, status: 'issued' }).lean(),
  ]);
  const degree = school.degrees.find(({ _id }) => String(_id) === asked);
  const shown = courses.filter(({ degrees }) => !degree || degrees.some(({ _id }) => _id.equals(degree._id)));
  const toReview = new Set(courses.filter((course) => reviewOf(course) === 'pending').map(({ _id }) => _id));
  const toRenew = new Set(courses.filter(canRenew).map(({ _id }) => _id));
  const base = `/school/${school._id}`;
  return (
    <section className="panel clase">
      <div className="barra">
        <p>
          <b>{plural(courses.length, 'curso', 'cursos')}</b>{' '}
          {plural(new Set(enrollments.map(({ studentId }) => studentId)).size, 'alumno', 'alumnos')}, {plural(inForce.length, 'certificado en vigor', 'certificados en vigor')}
          {toReview.size > 0 && <>. {t('Datos académicos por aprobar: {count}', { count: toReview.size })}</>}
        </p>
        {school.degrees.length > 0 && (
          <Form className="filtro" action={base}>
            <select name="degree" aria-label={t('Carrera')} defaultValue={degree ? String(degree._id) : ''}>
              <option value="">{t('Todas las carreras')}</option>
              {school.degrees.map(({ _id, name }) => <option key={String(_id)} value={String(_id)}>{name}</option>)}
            </select>
            <button className="boton segundo">{t('Filtrar')}</button>
          </Form>
        )}
      </div>
      {shown.length > 0 ? (
        <Table head={[t('Curso'), t('Profesor'), t('Alumnos'), t('Certificados')]}>
          {shown.map(({ _id, name, degrees, professorName, micro }) => (
            <tr key={String(_id)}>
              <th scope="row">
                <Link href={`${base}/courses/${_id}`}>{name}</Link>
                {micro && <span>{t('Microcredencial')}</span>}
                {degrees.map((item) => <span key={String(item._id)}>{item.name}</span>)}
                {toReview.has(_id) && <span><b className="estado">{t('Datos por aprobar')}</b></span>}
                {toRenew.has(_id) && <span><b className="estado">{t('Hay que renovarla')}</b></span>}
              </th>
              <td>{professorName}</td>
              <td>{plural(enrollments.filter(({ courseId }) => courseId.equals(_id)).length, 'alumno', 'alumnos')}</td>
              <td>{plural(inForce.filter(({ courseId }) => courseId.equals(_id)).length, 'certificado', 'certificados')}</td>
            </tr>
          ))}
        </Table>
      ) : <p className="vacia">{t('No hay cursos de esta carrera.')}</p>}
    </section>
  );
}
