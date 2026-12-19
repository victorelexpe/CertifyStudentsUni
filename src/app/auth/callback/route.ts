import { timingSafeEqual } from 'node:crypto';
import { cookies } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import type { NextRequest } from 'next/server';
import { flash } from '@/actions';
import { container } from '@/container';
import { AppError, isAppError, messageOf } from '@/errors';
import { roleOf } from '@/services/keyrock';
import { signIn } from '@/session';

function sameText(a: string, b: string) {
  const [left, right] = [Buffer.from(a), Buffer.from(b)];
  return left.length === right.length && timingSafeEqual(left, right);
}

async function enter(query: URLSearchParams, expected = '') {
  const [state, code] = [query.get('state'), query.get('code')];
  if (!expected || !state || !code || !sameText(state, expected)) {
    throw new AppError(400, 'No se ha podido completar el inicio de sesión. Inténtalo de nuevo.');
  }
  const account = await container().keyrock.fetchUser(code).catch((error) => {
    console.error('Fallo al iniciar sesión con Keyrock:', messageOf(error));
    throw new AppError(502, 'El servicio de identidad no está disponible. Inténtalo más tarde.');
  });
  const role = roleOf(account);
  if (!role) throw new AppError(403, 'Tu cuenta no tiene asignado el rol Student o Professor.');
  await signIn({ id: account.id, username: account.username, email: account.email, role });
}

export async function GET(request: NextRequest) {
  if (container().config.authMode !== 'keyrock') notFound();
  const jar = await cookies();
  const expected = jar.get('oauth_state')?.value;
  jar.delete({ name: 'oauth_state', path: '/auth' }); // de un solo uso
  try {
    await enter(request.nextUrl.searchParams, expected);
  } catch (error) {
    if (!isAppError(error)) throw error;
    await flash(error.message, error.params, 'error');
  }
  redirect('/');
}
