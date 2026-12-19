import Form from 'next/form';
import Link from 'next/link';
import { requireProgram } from '@/access';
import { ActionForm } from '@/components/ActionForm';
import { Hidden, IssuedCertificate, KeptCertificates } from '@/components/Certificate';
import { Table } from '@/components/Table';
import { getTexts } from '@/i18n/server';
import { Certificate, Course } from '@/models';
import { candidatesOf } from '@/services/programs';
import type { Program as ProgramDoc } from '@/types';
import { deleteProgram, revokeProgramCertificate } from '../../../actions';

export async function generateMetadata({ params }: PageProps<'/school/[school]/programs/[id]'>) {
  const { school, id } = await params;
  return { title: (await requireProgram(school, id)).program.name };
}

export default async function Program({ params }: PageProps<'/school/[school]/programs/[id]'>) {
  const { school: schoolId, id } = await params;
  const { program } = await requireProgram(schoolId, id);
  const { t, plural } = await getTexts();
  const [courses, rows, used, issued] = await Promise.all([
    Course.find({ schoolId }).sort('name').lean(), candidatesOf(program), Certificate.exists({ courseId: program._id }),
    Certificate.find({ courseId: program._id, status: 'issued' }).lean(),
  ]);
  const kept = issued.filter(({ studentId }) => !rows.some(({ student }) => student._id === studentId));
  const keptParts = kept.flatMap(({ parts }) => parts.map(({ certificateId }) => certificateId));
  const inForce = new Set(await Certificate.distinct('_id', { _id: { $in: keptParts }, status: 'issued' }));
  const affected = new Set(kept.filter(({ parts }) => parts.some(({ certificateId }) => !inForce.has(certificateId))).map(({ _id }) => _id));
  const named = (ids: ProgramDoc['required']) => courses.filter(({ _id }) => ids.some((item) => item.equals(_id)))
    .map(({ name }) => name).join(', ');
  const ready = rows.filter((row) => row.ready).length;
  const base = `/school/${schoolId}/programs/${id}`;
  const hidden = { schoolId, programId: id };
  return (
    <div className="pagina">
      <p className="volver"><Link href={`/school/${schoolId}/programs`}>{t('Programas')}</Link></p>
      <div className="titular">
        <div>
          <h1>{program.name}</h1>
          <p className="entrada">{program.description}</p>
          <p className="nota">
            {t('Obligatorios')}: {named(program.required) || t('ninguno')}.
            {program.optional.length > 0 && <> {t('Optativos, a elegir {count}', { count: program.optionalCount })}: {named(program.optional)}.</>}
          </p>
        </div>
        <nav className="acciones" aria-label={t('Opciones del programa')}>
          <Link className="boton segundo" href={`${base}/edit`}>{t('Editar programa')}</Link>
        </nav>
      </div>

      {rows.length > 0 ? (
        <>
          <Form id="emitir" action={`${base}/issue`}>{null}</Form>
          <section className="panel clase">
            <div className="barra">
              <p>
                <b>{plural(rows.length, 'alumno', 'alumnos')}</b>{' '}
                {t('{ready} por proponer, {issued} con certificado', { ready, issued: rows.filter(({ certificate }) => certificate).length })}
              </p>
              <div>{ready > 0 && <button className="boton" form="emitir">{t('Revisar y proponer')}</button>}</div>
            </div>
            <Table head={[t('Alumno'), t('Cursos completados'), t('Certificado')]}>
              {rows.map(({ student, done, total, certificate, proposed, rejected, pending, affected, ready: canPropose }) => (
                <tr key={student._id}>
                  <th scope="row">{student.displayName}<span>{student.email}</span></th>
                  <td>{done} {t('de {total}', { total })}</td>
                  <td>
                    {certificate ? (
                      <IssuedCertificate certificate={certificate} correct={`${base}/correct`} revoke={revokeProgramCertificate} hidden={hidden}
                        warning={affected ? t('Uno de sus cursos ya no está en vigor. Decide si lo corriges o lo revocas.') : undefined} />
                    ) : proposed ? <span className="estado">{t('Pendiente del rectorado')}</span> : canPropose ? (
                      <>
                        {rejected && (
                          <p className="alerta">{t('Rechazado por el rectorado. Motivo: {reason}', { reason: rejected.revocationReason ?? '' })}</p>
                        )}
                        <label className="marcar">
                          <input type="checkbox" form="emitir" name="student" value={student._id} defaultChecked /> {pending ? t('Falta registrarlo') : t('Listo para proponer')}
                        </label>
                      </>
                    ) : <span className="nota">{t('En curso')}</span>}
                  </td>
                </tr>
              ))}
            </Table>
          </section>
        </>
      ) : <div className="panel vacio"><p>{t('Aparecerán aquí los alumnos con certificado en alguno de sus cursos.')}</p></div>}
      <KeptCertificates certificates={kept} affected={affected} revoke={revokeProgramCertificate} hidden={hidden} />

      {!used && (
        <details className="peligro cuenta">
          <summary>{t('Borrar programa')}</summary>
          <ActionForm className="panel" action={deleteProgram}>
            <Hidden values={hidden} />
            <p>{t('Los cursos y sus certificados no cambian.')}</p>
            <button className="boton rojo">{t('Borrar programa')}</button>
          </ActionForm>
        </details>
      )}
    </div>
  );
}
