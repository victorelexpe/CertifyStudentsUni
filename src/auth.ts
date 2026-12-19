import { createHash } from 'node:crypto';
import { cookies } from 'next/headers';
import { flash } from './actions.ts';
import { AppError, isAppError } from './errors.ts';

/** El identificador de la petición es público; el valor del que sale solo lo tiene el navegador que la empezó. */
export const requestIdOf = (state: string) => `_${createHash('sha256').update(state).digest('hex')}`;

/** Valor guardado al empezar a entrar. Solo sirve una vez. */
export async function takeState() {
  const jar = await cookies();
  const state = jar.get('oauth_state')?.value;
  jar.delete({ name: 'oauth_state', path: '/auth' });
  return state;
}

export const incomplete = () => new AppError(400, 'No se ha podido completar el inicio de sesión. Inténtalo de nuevo.');

/** Ejecuta un paso del acceso. Si falla, deja el aviso para la página siguiente. */
export async function step(work: () => Promise<void>) {
  try {
    await work();
    return true;
  } catch (error) {
    if (!isAppError(error)) throw error;
    await flash(error.message, error.params, 'error');
    return false;
  }
}
