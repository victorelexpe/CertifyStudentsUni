import { notFound } from 'next/navigation';
import { container } from '@/container';

/** Lo que el servicio informático de la universidad necesita para dar de alta la aplicación. */
export async function GET() {
  const { saml } = container();
  if (!saml) notFound();
  return new Response(saml.metadata(), { headers: { 'Content-Type': 'application/samlmetadata+xml' } });
}
