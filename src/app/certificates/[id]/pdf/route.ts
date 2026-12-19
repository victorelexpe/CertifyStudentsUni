import { container } from '@/container';
import { attachment, download } from '@/download';
import { getTexts } from '@/i18n/server';
import { renderCertificate } from '@/services/pdf';

export async function GET(_: Request, { params }: RouteContext<'/certificates/[id]/pdf'>) {
  return download((await params).id, async (certificate) => {
    const { config, credentials } = container();
    const { lang } = await getTexts();
    const pdf = await renderCertificate(certificate, {
      verifyUrl: `${config.publicUrl}/verify/${certificate._id}`,
      demo: config.authMode === 'demo',
      lang,
    });
    return attachment(new Uint8Array(credentials.signPdf(certificate._id, pdf)), 'application/pdf', `certificado-${certificate._id}.pdf`, { 'Content-Language': lang });
  });
}
