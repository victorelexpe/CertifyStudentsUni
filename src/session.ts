import { createHash, randomBytes } from 'node:crypto';
import { cache } from 'react';
import { cookies } from 'next/headers';
import { container } from './container.ts';
import { getTexts } from './i18n/server.ts';
import { Recipient, Session, Student } from './models/index.ts';
import { confirmFromUniversity, recoverName } from './services/names.ts';
import { acceptInvitations } from './services/roster.ts';
import { claimStaff } from './services/staff.ts';
import type { User } from './types.ts';

const COOKIE = 'certify_session';
const HOURS = 8;
const idOf = (token: string) => createHash('sha256').update(token).digest('hex');

export const getUser = cache(async (): Promise<User | null> => {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  const session = await Session.findOne({ _id: idOf(token), expiresAt: { $gt: new Date() } }).lean();
  return session?.user ?? null;
});

/** Cada inicio de sesión crea una clave nueva, que evita la fijación de sesión. */
export async function signIn(user: User, universityName = '') {
  if (user.role === 'student') {
    await Student.updateOne({ _id: user.id }, { username: user.username, email: user.email }, { upsert: true });
    await recoverName(user.id);
    await confirmFromUniversity(user.id, universityName);
    await acceptInvitations(user);
  } else {
    await claimStaff(user);
  }
  // Los avisos por correo van en el idioma que usa al entrar.
  if (user.email && container().notices.enabled) {
    await Recipient.updateOne({ _id: user.email.toLowerCase() }, { $set: { lang: (await getTexts()).lang } }, { upsert: true });
  }
  await signOut();
  const token = randomBytes(32).toString('base64url');
  await Session.create({ _id: idOf(token), user, expiresAt: new Date(Date.now() + HOURS * 3_600_000) });
  (await cookies()).set(COOKIE, token, {
    httpOnly: true, sameSite: 'lax', secure: container().config.secureCookies, maxAge: HOURS * 3_600, path: '/',
  });
}

export async function signOut() {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) await Session.deleteOne({ _id: idOf(token) });
  jar.delete(COOKIE);
}
