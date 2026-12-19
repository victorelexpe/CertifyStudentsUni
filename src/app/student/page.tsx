import Form from 'next/form';
import { requireStudent } from '@/access';
import { ActionForm } from '@/components/ActionForm';
import { Hidden } from '@/components/Certificate';
import { factsOf, isOpen } from '@/learning';
import { Tasks } from '@/components/Tasks';
import { getTexts, titled } from '@/i18n/server';
import { Certificate, Course, Enrollment, Program, School } from '@/models';
import { isConfirmed } from '@/services/names';
import { coursesIn, progressOf } from '@/services/programs';
import { withSchools, type CourseWithSchool } from '@/services/staff';
import type { Certificate as CertificateDoc, Course as CourseDoc, Program as ProgramDoc, Student } from '@/types';
import { cancelNameRequest, deleteAccount, enrollMe, leaveCourse, saveDegree, saveName } from './actions';
import { NewTab } from '@/components/NewTab';

export const generateMetadata = () => titled('Mis cursos');

async function load(student: Student, schoolId: unknown) {
  const [found, courses, active, schools, allPrograms] = await Promise.all([
    Enrollment.find({ studentId: student._id }).populate<{ courseId: CourseDoc | null }>('courseId').lean(),
    Course.find().sort('name').lean(),
    Certificate.find({ studentId: student._id, active: true }).lean(),
    School.find().sort('name').lean(),
    Program.find().sort('name').lean(),
  ]);
  const enrollments = found.flatMap(({ courseId: course, completedTasks }) => (course ? [{ course, completedTasks }] : []));
  const enrolled = new Set(enrollments.map(({ course }) => String(course._id)));
  const open = await withSchools(courses.filter((course) => isOpen(course) && !enrolled.has(String(course._id))));

  // Primero los de su carrera. No limita la matrícula: hay optativas y dobles grados.
  const { degreeId } = student;
  const isMine = ({ degrees }: CourseWithSchool) => Boolean(degreeId) && degrees.some(({ _id }) => _id.equals(degreeId));
  const others = open.filter((course) => !isMine(course));
  const filters = schools.filter(({ _id }) => others.some(({ school }) => school?._id.equals(_id)));
  const filter = filters.find(({ _id }) => String(_id) === schoolId);

  // Programas de su carrera o en los que ya tiene algún curso.
  const programs = allPrograms.filter((program) => (degreeId && program.degreeId?.equals(degreeId))
    || coursesIn([program]).some((id) => enrolled.has(String(id))));
  return {
    enrollments,
    programs,
    active,
    certified: new Map(active.map((item) => [String(item.courseId), item])),
    courseNames: new Map(courses.map(({ _id, name }) => [String(_id), name])),
    schools: schools.filter(({ degrees }) => degrees.length),
    degree: schools.flatMap(({ degrees }) => degrees).find(({ _id }) => _id.equals(degreeId)),
    mine: open.filter(isMine),
    others: others.filter(({ school }) => !filter || school?._id.equals(filter._id)),
    filters,
    filter,
  };
}

export default async function Dashboard({ searchParams }: PageProps<'/student'>) {
  const student = await requireStudent();
  const data = await load(student, (await searchParams).school);
  const { enrollments, programs, certified, schools, degree, mine, others, filters, filter } = data;
  const { t, plural } = await getTexts();
  const confirmed = await isConfirmed(student);
  const hasCertificates = await Certificate.exists({ studentId: student._id, status: { $in: ['issued', 'revoked'] } });
  const request = student.nameRequest;
  const canEnroll = Boolean(student.displayName);
  return (
    <div className="pagina">
      <h1>{t('Mis cursos')}</h1>

      {student.displayName ? (
        <div className="identidad" key={`${student.displayName} ${request?.name} ${request?.rejected}`}>
          <p>{t('Tus certificados saldrán a nombre de')} <b>{student.displayName}</b>.</p>
          {request && !request.rejected ? (
            <>
              <p>{t('Has pedido cambiarlo a {name}. Lo revisará un profesor de tus cursos.', { name: request.name })}</p>
              <ActionForm action={cancelNameRequest}><button className="enlace">{t('Cancelar petición')}</button></ActionForm>
            </>
          ) : (
            <details>
              <summary>{confirmed ? t('Pedir una corrección') : t('Corregir')}</summary>
              {confirmed && <p>{t('Lo ha confirmado la universidad, así que un profesor de tus cursos tiene que aprobar el cambio.')}</p>}
              <NameForm name={student.displayName} button={confirmed ? t('Enviar petición') : undefined} />
            </details>
          )}
          {request?.rejected && <p className="alerta">{t('No se ha aceptado el cambio a {name}. Habla con tu profesor.', { name: request.name })}</p>}
        </div>
      ) : (
        <div className="panel destacado">
          <h2>{t('Escribe tu nombre para empezar')}</h2>
          <p>{t('Aparecerá tal cual en tus certificados. Lo necesitas para matricularte.')}</p>
          <NameForm />
        </div>
      )}

      {schools.length > 0 && (
        <div className="identidad" key={`carrera-${degree?._id}`}>
          <p>{degree ? <>{t('Tu carrera')}: <b>{degree.name}</b>.</> : t('Indica tu carrera para ver primero sus cursos.')}</p>
          <details>
            <summary>{degree ? t('Cambiar') : t('Elegir carrera')}</summary>
            <ActionForm className="filtro" action={saveDegree}>
              <select name="degreeId" aria-label={t('Carrera')} defaultValue={degree ? String(degree._id) : ''}>
                <option value="">{t('Ninguna')}</option>
                {schools.map(({ _id, name, degrees }) => (
                  <optgroup key={String(_id)} label={name}>
                    {degrees.map((item) => <option key={String(item._id)} value={String(item._id)}>{item.name}</option>)}
                  </optgroup>
                ))}
              </select>
              <button className="boton">{t('Guardar')}</button>
            </ActionForm>
          </details>
        </div>
      )}

      {enrollments.length > 0 && (
        <div className="rejilla">
          {enrollments.map(({ course, completedTasks }) => {
            const certificate = certified.get(String(course._id));
            return (
              <article key={String(course._id)} className="panel curso">
                <h2>{course.name}</h2>
                {course.micro && <p className="nota">{t('Microcredencial')}</p>}
                <p>{course.professorName}</p>
                <Tasks done={completedTasks} total={course.tasks} />
                <div className="pie-panel">
                  <span>{t('{done} de', { done: completedTasks })} {plural(course.tasks, 'tarea', 'tareas')}</span>
                  {certificate?.status === 'issued'
                    ? <a className="boton" href={`/certificates/${certificate._id}/pdf`}>{t('Descargar certificado')}</a>
                    : certificate?.status === 'proposed'
                      ? <span className="estado">{t('Pendiente del rectorado')}</span>
                    : completedTasks >= course.tasks
                      ? <span className="estado">{t('Pendiente de emitir')}</span>
                      : (
                        <ActionForm action={leaveCourse}>
                          <Hidden values={{ courseId: String(course._id) }} />
                          <button className="enlace">{t('Darme de baja')}</button>
                        </ActionForm>
                      )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {programs.length > 0 && (
        <>
          <h2 className="apartado">{t('Programas')}</h2>
          <div className="rejilla">
            {programs.map((program) => <ProgramCard key={String(program._id)} {...data} program={program} />)}
          </div>
        </>
      )}

      {mine.length > 0 && (
        <>
          <div className="titular apartado"><h2>{t('Cursos de tu carrera')}</h2></div>
          <Courses courses={mine} canEnroll={canEnroll} />
        </>
      )}
      {others.length > 0 && (
        <>
          <div className="titular apartado">
            <h2>{student.degreeId ? t('Otros cursos') : t('Cursos abiertos')}</h2>
            {filters.length > 1 && (
              <Form className="filtro" action="/student">
                <select name="school" aria-label={t('Escuela')} defaultValue={filter ? String(filter._id) : ''}>
                  <option value="">{t('Todas las escuelas')}</option>
                  {filters.map(({ _id, name }) => <option key={String(_id)} value={String(_id)}>{name}</option>)}
                </select>
                <button className="boton segundo">{t('Filtrar')}</button>
              </Form>
            )}
          </div>
          <Courses courses={others} canEnroll={canEnroll} />
        </>
      )}
      {!enrollments.length && !mine.length && !others.length && <p className="entrada">{t('Todavía no hay cursos abiertos.')}</p>}

      <details className="peligro cuenta">
        <summary>{t('Borrar mi cuenta')}</summary>
        <ActionForm className="panel" action={deleteAccount}>
          <p>{t('Se borrarán tu perfil, tus matrículas y tus enlaces para compartir. No se puede deshacer.')}</p>
          {hasCertificates && (
            <fieldset className="opciones destino">
              <legend>{t('Qué hacemos con tus certificados')}</legend>
              <label>
                <input type="radio" name="certificates" value="keep" required />
                <span><b>{t('Conservarlos')}</b>{t('Se podrán seguir comprobando, con tu nombre. Descárgalos antes: sin cuenta no podrás. Si algún día vuelves a entrar, los recuperas y puedes borrarlos.')}</span>
              </label>
              <label>
                <input type="radio" name="certificates" value="delete" required />
                <span><b>{t('Borrarlos también')}</b>{t('Los PDF que ya hayas descargado dejarán de poder comprobarse.')}</span>
              </label>
            </fieldset>
          )}
          <button className="boton rojo">{t('Borrar mi cuenta')}</button>
        </ActionForm>
      </details>
    </div>
  );
}

async function NameForm({ name, button }: { name?: string; button?: string }) {
  const { t } = await getTexts();
  return (
    <ActionForm className="nombre-form" action={saveName}>
      <label htmlFor="displayName">{t('Nombre y apellidos')}</label>
      <div>
        <input id="displayName" name="displayName" defaultValue={name} maxLength={100} required autoComplete="name" />
        <button className="boton">{button ?? t('Guardar')}</button>
      </div>
    </ActionForm>
  );
}

async function Courses({ courses, canEnroll }: { courses: CourseWithSchool[]; canEnroll: boolean }) {
  const texts = await getTexts();
  const { t, plural } = texts;
  return (
    <div className="rejilla">
      {courses.map(({ _id, name, school, description, professorName, website, tasks, authorised }) => (
        <article key={String(_id)} className="panel curso">
          <h2>{name}</h2>
          {authorised && <p className="nota">{t('Microcredencial')}. {factsOf(authorised.learning, texts)}</p>}
          {school && <p className="nota">{school.name}</p>}
          <p>{description}</p>
          <p>{professorName}. <a href={website} target="_blank" rel="noopener noreferrer">{t('Página del curso')}<NewTab /></a></p>
          <div className="pie-panel">
            <span>{plural(tasks, 'tarea', 'tareas')}</span>
            <ActionForm action={enrollMe}>
              <Hidden values={{ courseId: String(_id) }} />
              <button className="boton" disabled={!canEnroll}>{t('Matricularme')}</button>
            </ActionForm>
          </div>
        </article>
      ))}
    </div>
  );
}

async function ProgramCard({ program, active, certified, courseNames }: {
  program: ProgramDoc; active: CertificateDoc[]; certified: Map<string, CertificateDoc>; courseNames: Map<string, string>;
}) {
  const { t, plural } = await getTexts();
  const { done, total, finished } = progressOf(program, active);
  const certificate = certified.get(String(program._id));
  const steps = (ids: ProgramDoc['required']) => (
    <ul className="pasos">
      {ids.map(String).map((id) => {
        const completed = certified.get(id)?.status === 'issued';
        return (
          <li key={id} className={completed ? 'hecho' : undefined}>
            {courseNames.get(id)}{completed && <> <span className="oculto">({t('completado')})</span></>}
          </li>
        );
      })}
    </ul>
  );
  return (
    <article className="panel curso">
      <h3>{program.name}</h3>
      <p>{program.description}</p>
      {steps(program.required)}
      {program.optional.length > 0 && (
        <><p className="nota">{t('Y {count} de estos optativos:', { count: program.optionalCount })}</p>{steps(program.optional)}</>
      )}
      <div className="pie-panel">
        <span>{t('{done} de', { done })} {plural(total, 'curso', 'cursos')}</span>
        {certificate?.status === 'issued'
          ? <a className="boton" href={`/certificates/${certificate._id}/pdf`}>{t('Descargar certificado')}</a>
          : certificate?.status === 'proposed'
            ? <span className="estado">{t('Pendiente del rectorado')}</span>
            : finished && <span className="estado">{t('Pendiente de emitir')}</span>}
      </div>
    </article>
  );
}
