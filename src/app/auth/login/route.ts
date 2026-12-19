import { randomBytes } from 'node:crypto';
import { cookies } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { container } from '@/container';

/** Lleva a Keyrock con un valor de un solo uso que debe volver igual. */
export async function GET() {
  const { config, keyrock } = container();
  if (config.authMode !== 'keyrock') notFound();
  const state = randomBytes(24).toString('hex');
  (await cookies()).set('oauth_state', state, {
    httpOnly: true, sameSite: 'lax', secure: config.secureCookies, maxAge: 600, path: '/auth',
  });
  redirect(keyrock.authorizeUrl(state));
}
