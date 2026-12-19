import { container } from '@/container';
import { getTexts } from '@/i18n/server';

/** Elegir el curso de Moodle entre los de quien ha entrado. */
export async function MoodleSource({ email, chosen }: { email: string; chosen?: number }) {
  const { t } = await getTexts();
  const courses = await container().moodle!.coursesOf(email);
  if (!courses.length) return <div className="panel vacio"><p>{t('No hay cursos en Moodle para {email}.', { email })}</p></div>;
  return (
    <div className="panel ficha">
      <label htmlFor="moodleId">{t('Curso de Moodle')}</label>
      <select id="moodleId" name="moodleId" defaultValue={courses.some(({ id }) => id === chosen) ? chosen : ''} required aria-describedby="moodle-note">
        <option value="">{t('Elige un curso')}</option>
        {courses.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
      </select>
      <p className="nota" id="moodle-note">{t('Aparecen los cursos de Moodle de {email}. Tienes que ser profesor del que elijas.', { email })}</p>
      <button className="boton">{t('Ver qué cambiaría')}</button>
    </div>
  );
}
