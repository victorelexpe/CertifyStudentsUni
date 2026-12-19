import { notFound, redirect } from 'next/navigation';
import { incomplete, requestIdOf, step, takeState } from '@/auth';
import { container } from '@/container';
import { AppError } from '@/errors';
import { affiliatedRole } from '@/services/saml';
import { signIn } from '@/session';

/** Abre la sesión solo en el navegador que empezó a entrar: nadie puede colar a otra persona en su cuenta. */
export async function GET() {
  const { saml } = container();
  if (!saml) notFound();
  const state = await takeState();
  await step(async () => {
    const account = state ? await saml.collect(requestIdOf(state)) : null;
    if (!account) throw incomplete();
    const role = await affiliatedRole(account);
    if (!role) throw new AppError(403, 'Solo puede entrar el alumnado y el personal de la universidad.');
    const { id, email, name } = account;
    await signIn({ id, email, username: name || email, role }, name);
  });
  redirect('/');
}
