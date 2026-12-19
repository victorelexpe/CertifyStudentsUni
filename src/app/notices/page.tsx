import Link from 'next/link';
import { requireNotices } from '@/access';
import { ActionForm } from '@/components/ActionForm';
import { container } from '@/container';
import { getTexts, titled } from '@/i18n/server';
import { Mail, Recipient } from '@/models';
import { getUser } from '@/session';
import { saveNotices } from './actions';

export const generateMetadata = () => titled('Avisos por correo');

export default async function Notices() {
  const email = await requireNotices();
  const { t, dateTime } = await getTexts();
  const { demo } = container().notices;
  const [user, recipient, received] = await Promise.all([
    getUser(), Recipient.findById(email).lean(), demo ? Mail.find({ to: email }).sort('-createdAt').limit(20).lean() : [],
  ]);
  const muted = Boolean(recipient?.muted);
  return (
    <div className="pagina estrecha">
      <h1>{t('Avisos por correo')}</h1>
      <div className="panel avisos">
        <h2>{muted ? t('No recibes avisos') : t('Recibes los avisos en {email}', { email })}</h2>
        <p>{user?.role === 'student'
          ? t('Te escribimos cuando un certificado tuyo está listo.')
          : t('Te escribimos cuando te aprueban o devuelven algo. Si tienes asuntos por decidir, recibes como mucho un resumen al día.')}</p>
        <p className="nota">{t('Los correos no llevan certificados adjuntos ni nombres de alumnos.')}</p>
        <ActionForm action={saveNotices}>
          <button className="boton segundo" name="receive" value={muted ? 'yes' : 'no'}>{muted ? t('Volver a recibirlos') : t('Dejar de recibirlos')}</button>
        </ActionForm>
      </div>
      {demo && (
        <>
          <h2 className="apartado">{t('Buzón de la demo')}</h2>
          <p className="entrada">{t('La demo no envía correos. Aquí ves los que habrías recibido.')}</p>
          {received.length ? (
            <div className="enlaces">
              {received.map(({ _id, subject, reason, lines, items, label, path, createdAt }) => (
                <article key={String(_id)} className="panel avisos">
                  <p className="nota">{dateTime(createdAt)}</p>
                  <h3>{subject}</h3>
                  {reason && <p>{t('Motivo: {reason}', { reason })}</p>}
                  {lines.map((line) => <p key={line}>{line}</p>)}
                  {items?.map(({ count, text, where, path: link }) => <p key={link}><Link href={link}>{`${count} ${text}`}</Link>{where && ` (${where})`}</p>)}
                  <p><Link href={path}>{label}</Link></p>
                </article>
              ))}
            </div>
          ) : <div className="panel vacio"><p>{t('Todavía no hay ninguno.')}</p></div>}
        </>
      )}
    </div>
  );
}
