import { getTexts } from '@/i18n/server';
import { factsOf } from '@/learning';
import type { Diploma as DiplomaData } from '@/types';
import { Sheet, type SheetProps } from './Sheet';

/** Textos y datos del certificado en el idioma de la petición. */
export async function sheetOf(data: DiplomaData): Promise<Omit<SheetProps, 'name'>> {
  const texts = await getTexts();
  const { t, date } = texts;
  const { learning } = data;
  const program = Boolean(data.parts?.length);
  return {
    labels: {
      title: data.authorisedAt ? t('Microcredencial') : t('Certificado de finalización'),
      awarded: t('Otorgado a'),
      completed: program ? t('por haber completado el programa') : t('por haber completado el curso'),
      seal: t('Sol de la huella de este certificado'),
    },
    details: [
      { label: program ? t('Responsable') : t('Profesor'), value: data.professorName },
      { label: t('Fecha de emisión'), value: data.issuedAt ? date(data.issuedAt) : t('Al emitir') },
    ],
    course: data.courseName,
    description: data.courseDescription,
    school: data.school,
    courses: data.parts?.map(({ courseName }) => courseName).join(' · '),
    facts: learning && factsOf(learning, texts, data.learningApprovedAt, data.authorisedAt),
    outcomes: learning?.outcomes.length ? `${t('Resultados de aprendizaje')}: ${learning.outcomes.join(' · ')}` : undefined,
    hash: data.hash,
    revoked: data.status === 'revoked',
  };
}

export async function Diploma({ data }: { data: DiplomaData }) {
  const long = data.studentName.length > 24;
  return <Sheet {...await sheetOf(data)} name={<p className={long ? 'quien largo' : 'quien'}>{data.studentName}</p>} />;
}
