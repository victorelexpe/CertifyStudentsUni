import type { ReactNode } from 'react';
import Link from 'next/link';
import type { FormAction } from '@/actions';
import { changesBetween, stampOf, type Contents } from '@/correction';
import { isAppError, messageOf } from '@/errors';
import { getTexts } from '@/i18n/server';
import type { Certificate, Diploma as DiplomaData } from '@/types';
import { ActionForm } from './ActionForm';
import { Hidden } from './Certificate';
import { Diploma } from './Diploma';
import { Table } from './Table';

type Draft = Contents & DiplomaData;

/** Prepara el certificado nuevo, o explica por qué no se puede. */
export async function draftOf(prepare: () => Draft | Promise<Draft>): Promise<{ draft?: Draft; obstacle?: string }> {
  const { t } = await getTexts();
  try {
    return { draft: await prepare() };
  } catch (error) {
    if (isAppError(error)) return { obstacle: t(error.message, error.params) };
    console.error('No se pudo preparar la corrección:', messageOf(error));
    return { obstacle: t('El registro de certificados no responde. Inténtalo más tarde.') };
  }
}

/** Sustituir un certificado: qué cambia, cómo queda y el motivo. "children" explica cómo corregir los datos. */
export async function Correction({ certificate, draft, obstacle, back, action, hidden, signed, notes, children }: {
  certificate: Certificate; draft?: Draft; obstacle?: string; back: { href: string; label: string }; action: FormAction;
  hidden: Record<string, string>; signed: boolean; notes?: string; children: ReactNode;
}) {
  const texts = await getTexts();
  const { t } = texts;
  const changes = draft ? changesBetween(certificate, draft, texts) : [];
  return (
    <div className="pagina">
      <p className="volver"><Link href={back.href}>{back.label}</Link></p>
      <h1>{t('Corregir certificado')}</h1>
      <p className="entrada">{t('Se emite otro con los datos de ahora y el actual se revoca. Quien compruebe el antiguo, también con un QR impreso, verá un enlace al nuevo.')}</p>
      {obstacle && <p className="alerta">{obstacle}</p>}
      {draft && changes.length > 0 ? (
        <div className="comprobado">
          <Diploma data={draft} />
          <div className="panel datos">
            <h2>{t('Antes de sustituirlo')}</h2>
            {signed && <p>{t('El nuevo necesita la firma del rectorado. Hasta entonces, el alumno no tendrá ninguno en vigor.')}</p>}
            {notes && <p className="alerta">{notes}</p>}
            <ActionForm className="decision" action={action}>
              <Hidden values={{ ...hidden, certificateId: certificate._id, reviewed: stampOf(draft) }} />
              <label htmlFor="reason">{t('Motivo (lo verá el alumno)')}</label>
              <input id="reason" name="reason" maxLength={200} required />
              <button className="boton">{t('Sustituir certificado')}</button>
            </ActionForm>
          </div>
        </div>
      ) : (
        <div className="panel datos">
          <h2>{obstacle ? t('Todavía no se puede corregir') : t('Los datos de ahora son los mismos')}</h2>
          <p>{t('Corrige primero lo que esté mal y vuelve a esta página:')}</p>
          <ul className="puntos">{children}</ul>
        </div>
      )}
      {changes.length > 0 && (
        <div className="panel clase">
          <div className="barra"><h2>{t('Qué cambia')}</h2></div>
          <Table head={[t('Dato'), t('Certificado actual'), t('Certificado nuevo')]}>
            {changes.map(({ label, before, after }) => <tr key={label}><th scope="row">{label}</th><td>{before}</td><td><b>{after}</b></td></tr>)}
          </Table>
        </div>
      )}
    </div>
  );
}
