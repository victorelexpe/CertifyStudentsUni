import { container } from '@/container';
import { attachment, download } from '@/download';

export async function GET(_: Request, { params }: RouteContext<'/certificates/[id]/credential'>) {
  return download((await params).id, async (certificate) => (
    attachment(await container().credentials.openBadge(certificate), 'text/plain; charset=utf-8', `credencial-${certificate._id}.jwt`)
  ));
}
