import { notFound } from 'next/navigation';
import { container } from '@/container';
import { attachment, download } from '@/download';

/** Sin el sello de la universidad no es oficial: lo descarga el profesorado, no el alumno. */
export async function GET(_: Request, { params }: RouteContext<'/certificates/[id]/europass'>) {
  return download((await params).id, async (certificate, user) => {
    const { europass } = container().credentials;
    if (!europass || user.role !== 'professor') notFound();
    return attachment(JSON.stringify(europass(certificate)), 'application/json; charset=utf-8', `europass-${certificate._id}.json`);
  });
}
