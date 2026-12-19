import path from 'node:path';
import nodemailer from 'nodemailer';
import { translate } from '../i18n/index.ts';
import type { Mail } from '../types.ts';

export type Message = Pick<Mail, 'to' | 'lang' | 'subject' | 'course' | 'lines' | 'reason' | 'items' | 'label' | 'path'>;

const LOCAL = ['localhost', '127.0.0.1', '[::1]'];
const escape = (text: string) => text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
const SANS = "font-family:'Libre Franklin',Arial,Helvetica,sans-serif";
const SERIF = "font-family:'EB Garamond',Georgia,'Times New Roman',serif";
const TABLE = 'role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"';

/** El logotipo viaja dentro del correo: si se descargara de la web, delataría cuándo se abre. */
const image = (name: string) => ({
  filename: `${name}.png`, path: path.join(process.cwd(), 'assets/correo', `${name}.png`), cid: `${name}@certificados`, contentDisposition: 'inline' as const,
});

/**
 * El correo, en texto y en HTML con el mismo contenido. Va maquetado con tablas y estilos en cada
 * elemento porque Outlook y Gmail no admiten otra cosa, y se entiende igual sin las imágenes.
 */
export function compose({ lang, subject, course, lines, reason, items = [], label, path: to }: Message, publicUrl: string) {
  const t = (text: string) => translate(lang, text);
  const url = publicUrl + to;
  const settings = `${publicUrl}/notices`;
  const about = t('Proyecto académico de Victor Elexpe. No es un servicio oficial de la universidad.');
  const stop = t('Para dejar de recibir estos avisos:');
  const university = 'Universidad Politécnica de Madrid';
  const row = (content: string, top: number) => `<tr><td style="padding:${top}px 32px 0;${SANS};font-size:16px;line-height:24px;color:#151515">${content}</td></tr>`;

  // La banda azul con el escudo, como en el certificado. Sin nombre: el correo no dice de quién es.
  const certificate = course && row(`<table ${TABLE} style="border:1px solid #d4d4d4"><tr>
<td width="88" align="center" bgcolor="#004a94" style="padding:22px 0;background:#004a94"><img src="cid:escudo@certificados" width="65" height="72" alt="" style="display:block;border:0"></td>
<td style="padding:18px 22px"><div style="${SANS};font-size:14px;line-height:20px;color:#555454">${escape(t('Certificado'))}</div>
<div style="${SERIF};font-size:24px;line-height:29px;color:#151515">${escape(course)}</div></td>
</tr></table>`, 22);
  const motive = reason && row(`<table ${TABLE}><tr><td bgcolor="#ededed" style="padding:16px 20px;background:#ededed;${SANS};font-size:16px;line-height:24px;color:#151515">
<strong style="color:#c01026">${escape(t('Motivo'))}</strong><br>${escape(reason).replace(/\r?\n/g, '<br>')}</td></tr></table>`, 20);
  const pending = items.length > 0 && row(`<table ${TABLE} style="border-bottom:1px solid #d4d4d4">${items.map(({ count, text, where, path: link }) => `<tr>
<td width="52" valign="top" style="padding:14px 0;border-top:1px solid #d4d4d4;${SANS};font-size:28px;line-height:30px;font-weight:bold;color:#004a94">${count}</td>
<td style="padding:16px 0 14px;border-top:1px solid #d4d4d4;${SANS};font-size:16px;line-height:24px;color:#151515"><a href="${escape(publicUrl + link)}" style="color:#004a94">${escape(text)}</a>${where ? `<br><span style="font-size:14px;line-height:20px;color:#555454">${escape(where)}</span>` : ''}</td>
</tr>`).join('')}</table>`, 18);

  return {
    text: [
      `${subject}.`, ...(reason ? [t('Motivo: {reason}').replace('{reason}', () => reason)] : []), ...lines,
      ...items.map(({ count, text, where, path: link }) => `${count} ${text}${where ? ` (${where})` : ''}: ${publicUrl}${link}`),
      `${label}: ${url}`, `--\n${about}\n${stop} ${settings}`,
    ].join('\n\n'),
    html: `<!doctype html>
<html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${escape(subject)}</title></head>
<body style="margin:0;padding:0;background:#ededed">
<div style="display:none;max-height:0;overflow:hidden">${escape(reason || lines.join(' '))}</div>
<table ${TABLE} bgcolor="#ededed" style="background:#ededed"><tr><td align="center" style="padding:24px 12px">
<!--[if mso]><table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
<table ${TABLE} bgcolor="#ffffff" style="max-width:600px;background:#ffffff">
<tr><td bgcolor="#004a94" style="padding:20px 32px;background:#004a94;${SANS};font-size:18px;font-weight:bold;color:#ffffff"><img src="cid:logo@certificados" width="162" height="64" alt="${university}" style="display:block;border:0;color:#ffffff"></td></tr>
<tr><td style="padding:32px 32px 0"><h1 style="margin:0;${SANS};font-size:25px;line-height:31px;font-weight:bold;color:#151515">${escape(subject)}</h1></td></tr>
${[certificate, motive, ...lines.map((line, index) => row(escape(line), index ? 12 : 18)), pending].filter(Boolean).join('\n')}
<tr><td style="padding:26px 32px 36px"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="#004a94" style="background:#004a94;border-radius:3px"><a href="${escape(url)}" style="display:inline-block;padding:13px 22px;${SANS};font-size:16px;line-height:20px;font-weight:bold;color:#ffffff;text-decoration:none">${escape(label)}</a></td></tr></table></td></tr>
</table>
<table ${TABLE} style="max-width:600px"><tr><td style="padding:18px 32px;${SANS};font-size:14px;line-height:21px;color:#555454">${escape(about)}<br><a href="${escape(settings)}" style="color:#004a94">${escape(t('Dejar de recibir estos avisos'))}</a></td></tr></table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table>
</body></html>`,
    attachments: [image('logo'), ...(course ? [image('escudo')] : [])],
  };
}

/** Fuera de este equipo, la conexión va siempre cifrada. */
function connectTo(url: string) {
  const { protocol, hostname, port, username, password } = new URL(url);
  const secure = protocol === 'smtps:';
  return nodemailer.createTransport({
    host: hostname.replace(/^\[|\]$/g, ''),
    port: Number(port) || (secure ? 465 : 587),
    secure,
    requireTLS: !secure && !LOCAL.includes(hostname),
    ...(username && { auth: { user: decodeURIComponent(username), pass: decodeURIComponent(password) } }),
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  });
}

/** Comprueba que el servidor acepta la conexión y la contraseña, sin enviar nada. */
export const verifyMail = (url: string) => connectTo(url).verify();

export function createMailer({ url, from }: { url: string; from: string }, publicUrl: string) {
  const transport = connectTo(url);
  return (message: Message) => transport.sendMail({
    from,
    to: { name: '', address: message.to },
    subject: message.subject,
    ...compose(message, publicUrl),
    headers: { 'Auto-Submitted': 'auto-generated' }, // evita las respuestas automáticas
  });
}
