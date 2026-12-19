import { notFound, redirect } from 'next/navigation';
import { getTexts } from './i18n/server.ts';
import { Certificate } from './models/index.ts';
import { canSeeCertificate } from './services/staff.ts';
import { getUser } from './session.ts';
import type { Certificate as CertificateDoc, User } from './types.ts';

/** Descarga de un certificado en vigor: solo su titular, el profesor del curso o el responsable de su escuela. */
export async function download(id: string, respond: (certificate: CertificateDoc, user: User) => Promise<Response>) {
  const user = await getUser();
  if (!user) redirect('/');
  const certificate = await Certificate.findById(id).lean();
  const allowed = certificate && (user.role === 'student'
    ? certificate.studentId === user.id
    : await canSeeCertificate(user.id, certificate));
  if (!allowed) notFound();
  if (certificate.status !== 'issued') {
    return new Response((await getTexts()).t('Este certificado no está en vigor.'), { status: 409 });
  }
  return respond(certificate, user);
}

export const attachment = (body: BodyInit, type: string, name: string, extra: Record<string, string> = {}) => new Response(body, {
  headers: { 'Content-Type': type, 'Content-Disposition': `attachment; filename="${name}"`, 'Cache-Control': 'private, no-store', ...extra },
});
