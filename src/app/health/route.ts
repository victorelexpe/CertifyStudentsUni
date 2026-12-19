import { container } from '@/container';
import { health } from '@/health';

export const dynamic = 'force-dynamic';

/** Para el sistema de vigilancia: dice si funciona, sin dar detalles. */
export async function GET() {
  const result = await health(container().ledger);
  return Response.json(result, { status: result.status === 'down' ? 503 : 200, headers: { 'Cache-Control': 'no-store' } });
}
