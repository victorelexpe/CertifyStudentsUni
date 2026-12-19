import Link from 'next/link';
import { requireProfessor } from '@/access';
import { getTexts, titled } from '@/i18n/server';
import { Certificate, Course, Enrollment } from '@/models';
import { teaches, withSchools } from '@/services/staff';

export const generateMetadata = () => titled('Mis cursos');

export default async function Courses() {
  const { user, memberships } = await requireProfessor();
  const { t, plural } = await getTexts();
  const own = await Course.find({ professorId: user.id }).sort('name').lean();
  const courses = await withSchools(own.filter((course) => teaches(user.id, memberships, course)));
  const inCourses = { courseId: { $in: courses.map(({ _id }) => _id) } };
  const [enrollments, issued] = await Promise.all([
    Enrollment.find(inCourses).lean(),
    Certificate.find({ ...inCourses, status: 'issued' }).lean(),
  ]);
  const certified = new Set(issued.map(({ courseId, studentId }) => `${courseId} ${studentId}`));
  const canCreate = memberships.length > 0;
  return (
    <div className="pagina">
      <div className="titular">
        <h1>{t('Mis cursos')}</h1>
        {canCreate && <Link className="boton" href="/professor/courses/new">{t('Crear curso')}</Link>}
      </div>
      {!canCreate && (
        <div className="panel destacado"><p>{t('Tu cuenta no está en ninguna escuela. Pide a su responsable que te añada.')}</p></div>
      )}
      {courses.length > 0 ? (
        <div className="rejilla">
          {courses.map(({ _id, name, description, school, tasks }) => {
            const enrolled = enrollments.filter(({ courseId }) => courseId.equals(_id));
            const waiting = enrolled.filter(({ completedTasks, studentId }) => completedTasks >= tasks
              && !certified.has(`${_id} ${studentId}`)).length;
            return (
              <article key={String(_id)} className="panel curso">
                <h2><Link href={`/professor/courses/${_id}`}>{name}</Link></h2>
                <p>{description}</p>
                {memberships.length > 1 && school && <p className="nota">{school.name}</p>}
                <div className="pie-panel">
                  <span>{plural(enrolled.length, 'alumno', 'alumnos')}, {plural(tasks, 'tarea', 'tareas')}</span>
                  {waiting > 0 && <span className="estado">{t('{count} por emitir', { count: waiting })}</span>}
                </div>
              </article>
            );
          })}
        </div>
      ) : canCreate && <p className="entrada">{t('Crea tu primer curso y los alumnos podrán matricularse.')}</p>}
    </div>
  );
}
