import { getTexts } from '@/i18n/server';
import type { Learning } from '@/types';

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
