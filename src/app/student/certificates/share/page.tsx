import Link from 'next/link';
import QRCode from 'qrcode';
import { requireStudent } from '@/access';
import { ActionForm } from '@/components/ActionForm';
import { Hidden } from '@/components/Certificate';
import { CopyButton } from '@/components/CopyButton';
import { Sol } from '@/components/Sheet';
import { container } from '@/container';
import { getTexts, titled } from '@/i18n/server';
import { Certificate, Share } from '@/models';
import { PERIODS } from '@/services/shares';
import type { Share as ShareDoc } from '@/types';
import { removeShare, shareCertificates } from './actions';
import { NewTab } from '@/components/NewTab';

export const generateMetadata = () => titled('Compartir certificados');

export default async function Shares() {
  const student = await requireStudent();
  const { t, plural, date } = await getTexts();
  const [certificates, shares] = await Promise.all([
    Certificate.find({ studentId: student._id, status: 'issued' }).sort('-issuedAt').lean(),
    Share.find({ studentId: student._id }).sort('-createdAt').lean(),
  ]);
  return (
    <div className="pagina">
      <p className="volver"><Link href="/student/certificates">{t('Volver a mis certificados')}</Link></p>
      <h1>{t('Compartir certificados')}</h1>
      <p className="entrada">{t('Crea un enlace con los que quieras enseñar a una empresa o a otra universidad. Cada vez que lo abran, se comprobarán en el registro.')}</p>

      {shares.length > 0 && (
        <div className="enlaces">
          {shares.map((share) => (
            <SharePanel key={share._id} share={share} names={certificates.filter(({ _id }) => share.certificateIds.includes(_id))
              .map(({ courseName }) => courseName)} />
          ))}
        </div>
      )}

      {certificates.length > 0 ? (
        <ActionForm className="panel ficha" action={shareCertificates} key={shares.map(({ _id }) => _id).join()}>
          <h2>{t('Nuevo enlace')}</h2>
          <fieldset className="opciones">
            <legend>{t('Qué certificados quieres enseñar')}</legend>
            {certificates.map(({ _id, courseName, school, issuedAt, hash }) => (
              <label key={_id} className="compartible">
                <input type="checkbox" name="certificate" value={_id} />
                <Sol hash={hash} />
                <span><b>{courseName}</b><small>{[school, date(issuedAt)].filter(Boolean).join(' · ')}</small></span>
              </label>
            ))}
          </fieldset>
          <label htmlFor="audience">{t('Para quién es')}</label>
          <input id="audience" name="audience" maxLength={80} required placeholder={t('Ej.: Prácticas en Indra')} aria-describedby="audience-note" />
          <p className="nota" id="audience-note">{t('Lo verá quien abra el enlace.')}</p>
          <fieldset className="opciones plazo">
            <legend>{t('Cuánto tiempo valdrá')}</legend>
            {PERIODS.map((days) => (
              <label key={days}><input type="radio" name="days" value={days} defaultChecked={days === 30} /> {plural(days, 'día', 'días')}</label>
            ))}
          </fieldset>
          <button className="boton">{t('Crear enlace')}</button>
        </ActionForm>
      ) : <div className="panel ficha"><p>{t('Podrás compartir tus certificados cuando tengas alguno en vigor.')}</p></div>}
    </div>
  );
}

async function SharePanel({ share, names }: { share: ShareDoc; names: string[] }) {
  const { t, plural, date, dateTime } = await getTexts();
  const url = `${container().config.publicUrl}/share/${share._id}`;
  const expired = share.expiresAt <= new Date();
  const qr = await QRCode.toDataURL(url, { margin: 2, width: 1000 });
  return (
    <article className={expired ? 'panel enlace-creado caducado' : 'panel enlace-creado'}>
      <div className="titular">
        <div>
          <h2>{share.audience}</h2>
          <p>{names.join(' · ')}</p>
        </div>
        <ActionForm action={removeShare}>
          <Hidden values={{ shareId: share._id }} />
          <button className="enlace" aria-label={t('Anular el enlace para {name}', { name: share.audience })}>{expired ? t('Quitar') : t('Anular')}</button>
        </ActionForm>
      </div>
      {!expired && (
        <div className="copiar">
          <input id={`enlace-${share._id}`} readOnly value={url} aria-label={t('Enlace para {name}', { name: share.audience })} />
          <CopyButton target={`enlace-${share._id}`} label={t('Copiar')} done={t('Copiado')} />
        </div>
      )}
      <div className="pie-panel">
        <span>
          {expired ? t('Caducó el {date}', { date: date(share.expiresAt) }) : t('Vale hasta el {date}', { date: date(share.expiresAt) })}.{' '}
          {share.lastViewAt
            ? <>{t('Abierto')} {plural(share.views, 'vez', 'veces')}, {t('la última el {date}', { date: dateTime(share.lastViewAt) })}.</>
            : t('Todavía no lo ha abierto nadie.')}
        </span>
        {!expired && <a href={`/share/${share._id}`} target="_blank">{t('Ver como lo verán')}<NewTab /></a>}
      </div>
      {!expired && (
        <details>
          <summary>{t('Código QR')}</summary>
          <p className="qr">
            <img src={qr} width="180" height="180" alt={t('QR del enlace')} />
            <a className="boton segundo" href={qr} download="certificados-qr.png">{t('Descargar QR')}</a>
          </p>
        </details>
      )}
    </article>
  );
}
