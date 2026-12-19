import { cache } from 'react';
import { cookies, headers } from 'next/headers';
import { isLang, preferredLanguage, textsFor } from './index.ts';

/** Textos en el idioma de la petición: el elegido antes o, si no, el del navegador. */
export const getTexts = cache(async () => {
  const remembered = (await cookies()).get('lang')?.value;
  return textsFor(isLang(remembered) ? remembered : preferredLanguage((await headers()).get('accept-language')));
});

/** Título traducido de una página. */
export const titled = async (title: string) => ({ title: (await getTexts()).t(title) });
