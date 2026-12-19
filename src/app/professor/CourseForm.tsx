import { ActionForm } from '@/components/ActionForm';
import { Hidden } from '@/components/Certificate';
import { getTexts } from '@/i18n/server';
import { LEVELS, MICRO_MAX, MODES, reviewOf } from '@/learning';
import type { CourseWithSchool } from '@/services/staff';
import type { School } from '@/types';
import { createCourse, editCourse } from './actions';

/** Datos de un curso. Sin "course" crea uno nuevo. */
export async function CourseForm({ course, school, tasksLocked }: { course?: CourseWithSchool; school?: School; tasksLocked?: boolean }) {
  const { t } = await getTexts();
  const learning = course?.learning;
  const micro = Boolean(course?.micro);
  const locked = micro && Boolean(course?.approved || course?.authorised);
  return (
    <ActionForm className="panel ficha" action={course ? editCourse : createCourse}>
      <Hidden values={course ? { courseId: String(course._id) } : { school: String(school?._id) }} />
      {!course && (
        <fieldset className="opciones destino">
          <legend>{t('Tipo de curso')}</legend>
          <label>
            <input type="radio" name="kind" value="course" defaultChecked />
            <span><b>{t('Curso')}</b>{t('Admite alumnos desde que lo creas y tú emites los certificados.')}</span>
          </label>
          <label>
            <input type="radio" name="kind" value="micro" />
            <span><b>{t('Microcredencial')}</b>{t('Menos de 15 ECTS y con todos los datos académicos. No se publica hasta que la aprueban la escuela y la Comisión de Títulos Propios, y el rectorado firma cada certificado.')}</span>
          </label>
        </fieldset>
      )}
      <label htmlFor="name">{t('Nombre')}</label>
      <input id="name" name="name" defaultValue={course?.name} maxLength={120} required disabled={locked} />
      <label htmlFor="description">{t('Descripción')}</label>
      <textarea id="description" name="description" defaultValue={course?.description} maxLength={300} rows={3} required disabled={locked} />
      {locked && <p className="nota">{t('La escuela ya ha avalado la microcredencial: el nombre y la descripción no se pueden cambiar.')}</p>}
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
      <fieldset className="opciones academicos">
        <legend>{t('Datos académicos')}</legend>
        {micro ? <p className="nota">{t('Son obligatorios. Si los cambias, tendrán que aprobarlos otra vez la escuela y la Comisión.')}</p> : <p className="nota">{t('Opcionales en un curso normal. Son los que la UE pide a las microcredenciales: ayudan a que otra universidad o una empresa valore el certificado. Si rellenas uno, hacen falta todos menos los créditos.')} {t('Saldrán en los certificados cuando la escuela los apruebe.')}</p>}
        {course && reviewOf(course) === 'returned' && (
          <p className="alerta">
            {t(course.returnedByCommission ? 'La Comisión los ha devuelto. Motivo: {reason}' : 'La escuela los ha devuelto. Motivo: {reason}', { reason: course.learningReturned! })}
          </p>
        )}
        <div className="pareja">
          <div>
            <label htmlFor="hours">{t('Horas de trabajo')}</label>
            <input id="hours" name="hours" type="number" min="1" max="2000" defaultValue={learning?.hours} aria-describedby="hours-note" />
          </div>
          <div>
            <label htmlFor="ects">{micro ? t('Créditos ECTS') : t('Créditos ECTS (si tiene)')}</label>
            <input id="ects" name="ects" type="number" min="0.5" max={micro ? MICRO_MAX : 80} step="0.5" defaultValue={learning?.ects} aria-describedby="hours-note" />
          </div>
        </div>
        <p className="nota" id="hours-note">{t('Clases, estudio y evaluación. Cada crédito son entre 25 y 30 horas.')}</p>
        <div className="pareja">
          <div>
            <label htmlFor="level">{t('Nivel europeo (EQF)')}</label>
            <select id="level" name="level" defaultValue={learning?.level ?? ''}>
              <option value="">{t('Sin indicar')}</option>
              {LEVELS.map(({ value, label }) => <option key={value} value={value}>{t(label)}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="mode">{t('Modalidad')}</label>
            <select id="mode" name="mode" defaultValue={learning?.mode ?? ''}>
              <option value="">{t('Sin indicar')}</option>
              {Object.entries(MODES).map(([value, { label }]) => <option key={value} value={value}>{t(label)}</option>)}
            </select>
          </div>
        </div>
        <label htmlFor="assessment">{t('Forma de evaluación')}</label>
        <input id="assessment" name="assessment" defaultValue={learning?.assessment} maxLength={150} placeholder={t('Ej.: Prácticas y examen final')} />
        <label htmlFor="outcomes">{t('Resultados de aprendizaje')}</label>
        <textarea id="outcomes" name="outcomes" defaultValue={learning?.outcomes.join('\n')} rows={4} aria-describedby="outcomes-note"
          placeholder={t('Ej.: Diseñar una red permisionada')} />
        <p className="nota" id="outcomes-note">{t('Qué sabrá hacer quien lo complete. Uno por línea, 8 como mucho.')}</p>
      </fieldset>
      <button className="boton">{course ? t('Guardar cambios') : t('Crear curso')}</button>
    </ActionForm>
  );
}
