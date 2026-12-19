'use server';

import { attempt, field, type ActionState } from '@/actions';
import { container } from '@/container';
import { demoUsers } from '@/demoUsers';
import { AppError } from '@/errors';
import { signIn, signOut } from '@/session';

/** Entrada sin contraseña, solo en la demostración. */
export async function enterDemo(_: ActionState, form: FormData) {
  return attempt(async () => {
    const user = container().config.authMode === 'demo' && demoUsers.find(({ id }) => id === field(form, 'userId'));
    if (!user) throw new AppError(400, 'Cuenta de demostración desconocida.');
    const { id, username, email, role } = user;
    await signIn({ id, username, email, role });
    return '/';
  });
}

export async function logOut() {
  return attempt(async () => {
    await signOut();
    return '/';
  });
}
