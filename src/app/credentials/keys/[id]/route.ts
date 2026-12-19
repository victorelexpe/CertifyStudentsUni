import { notFound } from 'next/navigation';
import { container } from '@/container';

export async function GET(_: Request, { params }: RouteContext<'/credentials/keys/[id]'>) {
  return Response.json(container().credentials.publicKey((await params).id) ?? notFound());
}
