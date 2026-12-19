import { notFound } from 'next/navigation';
import { container } from '@/container';

export async function GET(_: Request, { params }: RouteContext<'/credentials/status/[list]'>) {
  const { list } = await params;
  const signed = /^\d{1,6}$/.test(list) ? await container().credentials.statusList(Number(list)) : null;
  return new Response(signed ?? notFound(), { headers: { 'Content-Type': 'application/vc+jwt' } });
}
