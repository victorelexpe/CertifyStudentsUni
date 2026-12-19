import Link from 'next/link';
import { requireProgram } from '@/access';
import { ActionForm } from '@/components/ActionForm';
import { Hidden, Previews } from '@/components/Certificate';
import { getTexts, titled } from '@/i18n/server';
import { totalOf } from '@/learning';
import { candidatesOf } from '@/services/programs';
import { proposeCertificates } from '../../../../actions';

export const generateMetadata = () => titled('Revisar y proponer');

export default async function Propose({ params, searchParams }: PageProps<'/school/[school]/programs/[id]/issue'>) {
  const { school: schoolId, id } = await params;
  const { school, program, managerName } = await requireProgram(schoolId, id);
  const { t, plural } = await getTexts();
  const selected = [(await searchParams).student ?? []].flat();
  const items = (await candidatesOf(program))
    .filter(({ ready, student }) => ready && selected.includes(student._id))
    .map(({ student, parts, pending }) => ({
      student,
      data: pending ?? {
        studentName: student.displayName ?? '',
        school: school.name,
        courseName: program.name,
        courseDescription: program.description,
        professorName: managerName,
        parts: parts.map(({ courseName }) => ({ courseName })),
        learning: totalOf(parts),
      },
    }));
  const back = <p className="volver"><Link href={`/school/${schoolId}/programs/${id}`}>{t('Volver al programa')}</Link></p>;
  if (!items.length) {
    return <div className="pagina">{back}<h1>{t('Revisar y proponer')}</h1><p className="entrada">{t('Marca al menos un alumno que haya terminado.')}</p></div>;
  }
  return (
    <ActionForm className="pagina" action={proposeCertificates}>
      <Hidden values={{ schoolId, programId: id }} />
      {back}
      <div className="titular">
        <div>
          <h1>{t('Revisar y proponer')}</h1>
          <p className="entrada">{t('Comprueba los nombres. El certificado no será válido hasta que el rectorado lo apruebe.')}</p>
        </div>
        <button className="boton">{t('Proponer')} {plural(items.length, 'certificado', 'certificados')}</button>
      </div>
      <Previews items={items} />
    </ActionForm>
  );
}
