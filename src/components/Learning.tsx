import { getTexts } from '@/i18n/server';
import { MODES, reviewOf } from '@/learning';
import type { Course, Learning } from '@/types';

/** Lo que se aprende en un curso, en una lista legible: en el dibujo del certificado sale muy pequeño. */
export async function Outcomes({ learning }: { learning?: Learning }) {
  const { t } = await getTexts();
  if (!learning?.outcomes.length) return null;
  return (
    <div className="aprendizaje">
      <p>{t('Resultados de aprendizaje')}</p>
      <ul>{learning.outcomes.map((outcome) => <li key={outcome}>{outcome}</li>)}</ul>
    </div>
  );
}

/** Filas de una lista de datos (dl) con los datos académicos. */
export async function LearningRows({ learning }: { learning: Learning }) {
  const { t, plural, number } = await getTexts();
  return (
    <>
      <div>
        <dt>{t('Carga de trabajo')}</dt>
        <dd>{plural(learning.hours, 'hora', 'horas')}{learning.ects && ` (${number(learning.ects)} ECTS)`}</dd>
      </div>
      {learning.level && <div><dt>{t('Nivel')}</dt><dd>{t('{level} del Marco Europeo de Cualificaciones', { level: learning.level })}</dd></div>}
      {learning.mode && <div><dt>{t('Modalidad')}</dt><dd>{t(MODES[learning.mode].label)}</dd></div>}
      {learning.assessment && <div><dt>{t('Evaluación')}</dt><dd>{learning.assessment}</dd></div>}
      {learning.outcomes.length > 0 && (
        <div>
          <dt>{t('Resultados de aprendizaje')}</dt>
          <dd><ul className="puntos">{learning.outcomes.map((outcome) => <li key={outcome}>{outcome}</li>)}</ul></dd>
        </div>
      )}
    </>
  );
}

/** Qué ha decidido la escuela y qué llevarán los certificados que se emitan ahora. */
export async function AcademicStatus({ course }: { course: Course }) {
  const { t, date } = await getTexts();
  const state = reviewOf(course);
  const { approved, learningReturned, schoolId } = course;
  if (state === 'none') return null;
  if (state === 'approved') return <p className="nota">{t('Datos académicos aprobados por la escuela el {date}.', { date: date(approved!.at) })}</p>;
  return (
    <div className="panel destacado">
      <h2>{state === 'returned' ? t('La escuela ha devuelto los datos académicos') : t('Datos académicos pendientes de aprobar')}</h2>
      {state === 'returned' && <p>{t('Motivo: {reason}', { reason: learningReturned! })}</p>}
      {!schoolId && <p>{t('Este curso no pertenece a ninguna escuela que pueda aprobarlos.')}</p>}
      <p>
        {approved
          ? t('Los certificados que emitas ahora llevarán los datos aprobados el {date}.', { date: date(approved.at) })
          : t('Puedes emitir certificados, pero saldrán sin estos datos.')}
      </p>
    </div>
  );
}
