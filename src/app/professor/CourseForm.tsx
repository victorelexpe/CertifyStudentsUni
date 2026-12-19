import { ActionForm } from '@/components/ActionForm';
import { Hidden } from '@/components/Certificate';
import { getTexts } from '@/i18n/server';
import type { CourseWithSchool } from '@/services/staff';
import type { School } from '@/types';
import { createCourse, editCourse } from './actions';

/** Datos de un curso. Sin "course" crea uno nuevo. */
export async function CourseForm({ course, school, tasksLocked }: { course?: CourseWithSchool; school?: School; tasksLocked?: boolean }) {
  const { t } = await getTexts();
  return (
    <ActionForm className="panel ficha" action={course ? editCourse : createCourse}>
      <Hidden values={course ? { courseId: String(course._id) } : { school: String(school?._id) }} />
      <label htmlFor="name">{t('Nombre')}</label>
      <input id="name" name="name" defaultValue={course?.name} maxLength={120} required />
      <label htmlFor="description">{t('Descripción')}</label>
      <textarea id="description" name="description" defaultValue={course?.description} maxLength={300} rows={3} required />
      <label htmlFor="website">{t('Página del curso')}</label>
      <input id="website" name="website" type="url" defaultValue={course?.website} maxLength={300} placeholder="https://" required />
      <label htmlFor="tasks">{t('Número de tareas')}</label>
      <input id="tasks" className="corto" name="tasks" type="number" min="1" max="1000" defaultValue={course?.tasks} required disabled={tasksLocked} />
      {tasksLocked && <p className="nota">{t('No se puede cambiar porque ya hay alumnos que han terminado.')}</p>}
      {school && school.degrees.length > 0 && (
        <fieldset className="opciones">
          <legend>{t('Carreras')}</legend>
          {school.degrees.map(({ _id, name }) => (
            <label key={String(_id)}>
              <input type="checkbox" name="degree" value={String(_id)} defaultChecked={course?.degrees.some((degree) => degree._id.equals(_id))} /> {name}
            </label>
          ))}
        </fieldset>
      )}
      <button className="boton">{course ? t('Guardar cambios') : t('Crear curso')}</button>
    </ActionForm>
  );
}
