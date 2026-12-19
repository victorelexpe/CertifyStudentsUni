import { notFound } from 'next/navigation';
import { incomplete, step } from '@/auth';
import { container } from '@/container';
import { isAppError, messageOf } from '@/errors';

const MAX_BYTES = 500_000;

/**
 * La universidad devuelve aquí los datos firmados. Como la petición viene de otra web, el navegador no
 * manda nuestras cookies: la sesión se abre en el paso siguiente, cuando sí se sabe quién la empezó.
 */
export async function POST(request: Request) {
  const { saml } = container();
  if (!saml) notFound();
  const received = await step(async () => {
    if (!(Number(request.headers.get('content-length')) <= MAX_BYTES)) throw incomplete();
    const response = (await request.formData().catch(() => null))?.get('SAMLResponse');
    if (typeof response !== 'string') throw incomplete();
    await saml.receive(response).catch((error) => {
      if (isAppError(error)) throw error;
      console.error('Respuesta SAML rechazada:', messageOf(error));
      throw incomplete();
    });
  });
  return new Response(null, { status: 303, headers: { Location: received ? '/auth/saml/complete' : '/' } });
}
