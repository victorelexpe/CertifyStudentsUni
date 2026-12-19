import nodemailer from 'nodemailer';
import { translate } from '../i18n/index.ts';
import type { Mail } from '../types.ts';

export type Message = Pick<Mail, 'to' | 'lang' | 'subject' | 'lines' | 'label' | 'path'>;

const LOCAL = ['localhost', '127.0.0.1', '[::1]'];
const escape = (text: string) => text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

/** El correo, en texto y en HTML con el mismo contenido. Sin imágenes ni nada que avise de que se ha abierto. */
export function compose({ lang, lines, label, path }: Message, publicUrl: string) {
  const t = (text: string) => translate(lang, text);
  const url = publicUrl + path;
  const settings = `${publicUrl}/notices`;
  const about = t('Proyecto académico de Victor Elexpe. No es un servicio oficial de la universidad.');
  const stop = t('Para dejar de recibir estos avisos:');
  return {
    text: [...lines, `${label}: ${url}`, `--\n${about}\n${stop} ${settings}`].join('\n\n'),
    html: `<!doctype html><html lang="${lang}"><body style="margin:0;padding:24px;font:16px/1.5 Arial,sans-serif;color:#151515">
${lines.map((line) => `<p style="margin:0 0 14px">${escape(line)}</p>`).join('\n')}
<p style="margin:24px 0"><a href="${escape(url)}" style="display:inline-block;padding:11px 18px;background:#004a94;color:#ffffff;font-weight:bold;text-decoration:none">${escape(label)}</a></p>
<p style="margin:0;padding-top:14px;border-top:1px solid #d4d4d4;color:#555454;font-size:14px">${escape(about)}<br>${escape(stop)} <a href="${escape(settings)}" style="color:#004a94">${escape(settings)}</a></p>
</body></html>`,
  };
}

/** Envía por SMTP. Fuera de este equipo, la conexión va siempre cifrada. */
export function createMailer({ url, from }: { url: string; from: string }, publicUrl: string) {
  const { protocol, hostname, port, username, password } = new URL(url);
  const secure = protocol === 'smtps:';
  const transport = nodemailer.createTransport({
    host: hostname.replace(/^\[|\]$/g, ''),
    port: Number(port) || (secure ? 465 : 587),
    secure,
    requireTLS: !secure && !LOCAL.includes(hostname),
    ...(username && { auth: { user: decodeURIComponent(username), pass: decodeURIComponent(password) } }),
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  });
  return (message: Message) => transport.sendMail({
    from,
    to: { name: '', address: message.to },
    subject: message.subject,
    ...compose(message, publicUrl),
    headers: { 'Auto-Submitted': 'auto-generated' }, // evita las respuestas automáticas
  });
}
