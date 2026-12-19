import Link from 'next/link';
import { isValidObjectId } from 'mongoose';
import { redirect } from 'next/navigation';
import { requireApprover } from '@/access';
import { ActionForm } from '@/components/ActionForm';
import { Diploma } from '@/components/Diploma';
import { LearningRows } from '@/components/Learning';
import { Table } from '@/components/Table';
import { container } from '@/container';
import { messageOf } from '@/errors';
import { getTexts, titled } from '@/i18n/server';
import { Certificate, Student } from '@/models';
import { inParallel } from '@/parallel';
import type { Certificate as CertificateDoc } from '@/types';
import { approveProposals } from '../../actions';
import { correctedAmong, groupsOf } from '../../proposal';

export const generateMetadata = () => titled('Revisar propuestas');

const LIMIT = 100;

/** Las propuestas de un mismo curso o programa, para firmarlas juntas. Cada certificado lleva su propia firma. */
export default async function Proposals({ params }: PageProps<'/rectorate/courses/[id]'>) {
  const approver = await requireApprover();
  const { id } = await params;
  const found = isValidObjectId(id)
    ? await Certificate.find({ courseId: id, status: 'proposed' }).sort({ studentName: 1, _id: 1 }).limit(LIMIT + 1).lean() : [];
  if (!found.length) redirect('/rectorate');
  const { t } = await getTexts();
  const groups = groupsOf(found.slice(0, LIMIT));
  return (
    <div className="pagina">
      <p className="volver"><Link href="/rectorate">{t('Rectorado')}</Link></p>
      <h1>{t('Revisar propuestas')}</h1>
      <p className="entrada">{t('Comprueba los datos comunes y los nombres. Desmarca los dudosos: seguirán pendientes y podrás abrirlos uno a uno.')}</p>
      {found.length > LIMIT && <p className="nota">{t('Se muestran las primeras {count}. Las demás aparecerán al decidir estas.', { count: LIMIT })}</p>}
      {groups.length > 1 && <p className="nota">{t('Están separadas porque se propusieron con datos distintos.')}</p>}
      {groups.map((group) => <Group key={group[0]._id} certificates={group} approverId={approver.userId} />)}
    </div>
  );
}

async function Group({ certificates, approverId }: { certificates: CertificateDoc[]; approverId?: string }) {
  const { t, plural, date } = await getTexts();
  const [sample] = certificates;
  const [students, corrected, reviews] = await Promise.all([
    Student.find({ _id: { $in: certificates.map(({ studentId }) => studentId) } }).lean(),
    correctedAmong(certificates),
    inParallel(certificates, (certificate) => container().certificates.review(certificate).catch((error) => {
      console.error('No se pudo consultar el registro:', messageOf(error));
      return null;
    })),
  ]);
  const own = sample.proposedBy === approverId;
  const rows = certificates.map((certificate, index) => {
    const review = reviews[index];
    const problem = !review || review.parts.some(({ result }) => result === 'unavailable') ? t('Sin comprobar')
      : !review.intact ? t('Los datos no coinciden con los propuestos')
        : review.parts.some(({ result }) => result !== 'valid') ? t('Algún curso ya no está en vigor') : '';
    return { certificate, problem, email: students.find(({ _id }) => _id === certificate.studentId)?.email };
  });
  return (
    <>
      <div className="comprobado">
        <Diploma data={sample} />
        <div className="panel datos">
          <h2>{t('Datos comunes')}</h2>
          <dl>
            <div><dt>{sample.parts.length ? t('Programa') : t('Microcredencial')}</dt><dd>{sample.courseName}</dd></div>
            <div><dt>{t('Escuela')}</dt><dd>{sample.school}</dd></div>
            <div><dt>{t('Propuesto por')}</dt><dd>{sample.professorName}</dd></div>
            {sample.parts.length > 0 && <div><dt>{t('Cursos')}</dt><dd>{sample.parts.map(({ courseName }) => courseName).join(', ')}</dd></div>}
            {sample.authorisedAt && <div><dt>{t('Comisión')}</dt><dd>{t('Aprobada el {date}', { date: date(sample.authorisedAt) })}</dd></div>}
            {sample.learning && <LearningRows learning={sample.learning} />}
          </dl>
        </div>
      </div>
      <ActionForm className="panel clase" action={approveProposals}>
        <div className="barra">
          <p><b>{plural(rows.length, 'alumno', 'alumnos')}</b></p>
          {own ? <p className="alerta">{t('No puedes aprobar una propuesta tuya: debe hacerlo otra persona del rectorado.')}</p>
            : rows.some(({ problem }) => !problem) && <div><button className="boton">{t('Aprobar los marcados')}</button></div>}
        </div>
        <Table head={[t('Alumno'), t('Aprobar'), t('Propuesta')]}>
          {rows.map(({ certificate: { _id, studentId, studentName, issuedAt }, problem, email }) => (
            <tr key={_id}>
              <th scope="row">{studentName}<span>{email}</span></th>
              <td>
                {problem ? <span className="alerta">{problem}</span> : own ? null : (
                  <label className="marcar"><input type="checkbox" name="certificate" value={_id} defaultChecked /> {t('Aprobar')}<span className="oculto">: {studentName}</span></label>
                )}
              </td>
              <td>
                <Link href={`/rectorate/${_id}`}>{t('Ver o rechazar')}<span className="oculto">: {studentName}</span></Link>
                <br /><span className="nota">{date(issuedAt)}{corrected.has(studentId) && <>. {t('Corrige a uno anterior')}</>}</span>
              </td>
            </tr>
          ))}
        </Table>
      </ActionForm>
    </>
  );
}
