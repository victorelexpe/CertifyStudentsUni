import Form from 'next/form';
import Link from 'next/link';
import { requireManager } from '@/access';
import { Pages } from '@/components/Pages';
import { Table } from '@/components/Table';
import { getTexts, titled } from '@/i18n/server';
import { Certificate, Course, Program } from '@/models';
import { PAGE, pageOf, paginate } from '@/services/history';
import type { CertificateStatus } from '@/types';

export const generateMetadata = () => titled('Certificados');

const STATES: Record<CertificateStatus, { label: string; look: string }> = {
  issued: { label: 'En vigor', look: 'estado' },
  proposed: { label: 'Pendiente del rectorado', look: 'nota' },
  rejected: { label: 'Rechazado', look: 'alerta' },
  revoked: { label: 'Revocado', look: 'alerta' },
  pending: { label: 'Sin registrar', look: 'nota' },
};
const isState = (value: unknown): value is CertificateStatus => typeof value === 'string' && Object.hasOwn(STATES, value);

const VARIANTS: Record<string, string> = { a: '[aáàäâ]', e: '[eéèëê]', i: '[iíìïî]', o: '[oóòöô]', u: '[uúùüû]', n: '[nñ]' };
/** Busca sin distinguir tildes ni mayúsculas. */
const loose = (value: string) => new RegExp(value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  .replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/[aeioun]/g, (letter) => VARIANTS[letter]), 'i');

export default async function Certificates({ params, searchParams }: PageProps<'/school/[school]/certificates'>) {
  const { school } = await requireManager((await params).school);
  const query = await searchParams;
  const page = pageOf(query.page);
  const search = typeof query.q === 'string' ? query.q.trim().slice(0, 100) : '';
  const status = isState(query.status) ? query.status : undefined;
  const { t, date } = await getTexts();

  const inSchool = { schoolId: school._id };
  const ids = (await Promise.all([Course.distinct('_id', inSchool), Program.distinct('_id', inSchool)])).flat();
  const pattern = loose(search);
  const found = await Certificate.find({
    courseId: { $in: ids },
    ...(status && { status }),
    ...(search && { $or: [{ studentName: pattern }, { courseName: pattern }, { _id: search.toLowerCase() }] }),
  }).sort({ issuedAt: -1, _id: 1 }).skip((page - 1) * PAGE).limit(PAGE + 1).lean();
  const { items, newer, older } = paginate(found, page);
  return (
    <>
      <section className="panel clase">
        <div className="barra">
          <Form className="filtro" action={`/school/${school._id}/certificates`} role="search">
            <input name="q" type="search" defaultValue={search} maxLength={100} placeholder={t('Alumno, curso o código')} aria-label={t('Alumno, curso o código')} />
            <select name="status" aria-label={t('Estado')} defaultValue={status ?? ''}>
              <option value="">{t('Todos los estados')}</option>
              {Object.entries(STATES).map(([value, { label }]) => <option key={value} value={value}>{t(label)}</option>)}
            </select>
            <button className="boton segundo">{t('Buscar')}</button>
          </Form>
        </div>
        {items.length > 0 ? (
          <Table head={[t('Titular'), t('Curso'), t('Emitido'), t('Estado')]}>
            {items.map((item) => (
              <tr key={item._id}>
                <th scope="row">{item.studentName}<span><Link href={`/verify/${item._id}`}>{t('Página pública')}</Link></span></th>
                <td>
                  <Link href={`/school/${school._id}/${item.parts.length ? 'programs' : 'courses'}/${item.courseId}`}>{item.courseName}</Link>
                  <br /><span className="nota">{item.professorName}</span>
                </td>
                <td>{date(item.issuedAt)}</td>
                <td>
                  <span className={STATES[item.status].look}>{t(STATES[item.status].label)}</span>
                  {item.revocationReason && <><br /><span className="nota">{t('Motivo: {reason}', { reason: item.revocationReason })}</span></>}
                </td>
              </tr>
            ))}
          </Table>
        ) : <p className="vacia">{t('No hay certificados que mostrar.')}</p>}
      </section>
      <Pages newer={newer} older={older} query={{ q: search, status: status ?? '' }} />
    </>
  );
}
