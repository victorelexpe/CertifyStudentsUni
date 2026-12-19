import { randomBytes } from 'node:crypto';
import { cookies } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { requestIdOf } from '@/auth';
import { container } from '@/container';

/** Lleva al servidor de identidad con un valor de un solo uso que debe volver igual. */
export async function GET() {
  const { config, keyrock, saml } = container();
  if (config.authMode === 'demo') notFound();
  const state = randomBytes(24).toString('hex');
  (await cookies()).set('oauth_state', state, {
    httpOnly: true, sameSite: 'lax', secure: config.secureCookies, maxAge: 600, path: '/auth',
  });
  redirect(saml ? await saml.authorizeUrl(requestIdOf(state)) : keyrock.authorizeUrl(state));
}
