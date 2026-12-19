import type { ReactNode } from 'react';
import { cookies } from 'next/headers';
import Link from 'next/link';
import { ActionForm } from '@/components/ActionForm';
import { Flash } from '@/components/Flash';
import { LanguageLink } from '@/components/LanguageLink';
import { NavLinks } from '@/components/NavLinks';
import { container } from '@/container';
import { getTexts } from '@/i18n/server';
import { Approver } from '@/models';
import { membershipsOf } from '@/services/staff';
import { getUser } from '@/session';
import type { User } from '@/types';
import { logOut } from './session-actions';
import '@/estilo.css';

export async function generateMetadata() {
  const { t } = await getTexts();
  return { title: { template: `%s | ${t('Certificados UPM')}`, default: t('Certificados UPM') }, icons: '/favicon.svg' };
}

async function linksFor(user: User | null) {
  const { t } = await getTexts();
  const common = [{ href: '/verify', label: t('Comprobar') }, { href: '/guide', label: t('Guía') }];
  if (!user) return common;
  if (user.role === 'student') {
    return [{ href: '/student', label: t('Cursos') }, { href: '/student/certificates', label: t('Certificados') }, ...common];
  }
  const [memberships, approver] = await Promise.all([membershipsOf(user.id), Approver.findOne({ userId: user.id }).lean()]);
  const manager = memberships.some((membership) => membership.manager);
  return [
    ...(manager ? [{ href: '/school', label: t('Escuela') }] : []),
    ...(approver ? [approver.commission ? { href: '/commission', label: t('Comisión') } : { href: '/rectorate', label: t('Rectorado') }] : []),
    ...(memberships.length || !approver ? [{ href: '/professor', label: manager ? t('Mis cursos') : t('Cursos') }] : []),
    ...common,
  ];
}

export default async function Layout({ children }: { children: ReactNode }) {
  const { t, lang } = await getTexts();
  const { config, ledger, notices } = container();
  const [user, jar] = await Promise.all([getUser(), cookies()]);
  const flash = readFlash(jar.get('flash')?.value);
  const demo = config.authMode === 'demo';
  return (
    <html lang={lang}>
      <body>
        <a className="saltar" href="#contenido">{t('Ir al contenido')}</a>
        {demo && (
          <aside className="aviso-demo" aria-label={t('Aviso')}>
            {t('Demostración con cuentas ficticias y certificados sin validez.')}
            {ledger.kind === 'local' && ` ${t('El registro es local, no una blockchain.')}`}
          </aside>
        )}
        <header className="cabecera">
          <Link className="marca" href="/">
            <img src="/brand/upm-blanco.svg" alt={t('Universidad Politécnica de Madrid. Certificados, inicio')} width="150" height="59" />
          </Link>
          <NavLinks aria-label={t('Principal')} links={await linksFor(user)} />
          <LanguageLink lang={lang} />
          {user
            ? <ActionForm className="sesion" action={logOut}><span>{user.username}</span><button>{t('Salir')}</button></ActionForm>
            : <a className="entrar" href={demo ? '/#entrar' : '/auth/login'}>{t('Entrar')}</a>}
        </header>
        <main id="contenido" tabIndex={-1}>
          {flash && <Flash {...flash} />}
          {children}
        </main>
        <footer className="pie">
          <p>{t('Proyecto académico de Victor Elexpe. No es un servicio oficial de la universidad.')}</p>
          {user?.email && notices.enabled && <Link href="/notices">{t('Avisos por correo')}</Link>}
          <Link href="/accessibility">{t('Accesibilidad')}</Link>
        </footer>
      </body>
    </html>
  );
}

function readFlash(value?: string) {
  try {
    const { id, text, kind } = JSON.parse(value ?? '');
    return { id: Number(id), text: String(text), kind: kind === 'error' ? 'error' : 'ok' };
  } catch {
    return null;
  }
}
