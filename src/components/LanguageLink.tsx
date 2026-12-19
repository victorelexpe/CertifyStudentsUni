'use client';

import { usePathname, useSearchParams } from 'next/navigation';
import type { Lang } from '@/i18n';

/** La misma página en el otro idioma. */
export function LanguageLink({ lang }: { lang: Lang }) {
  const pathname = usePathname();
  const query = new URLSearchParams(useSearchParams());
  const other = lang === 'es' ? 'en' : 'es';
  query.set('lang', other);
  return <a className="idioma" href={`${pathname}?${query}`} lang={other} hrefLang={other}>{other === 'en' ? 'English' : 'Español'}</a>;
}
