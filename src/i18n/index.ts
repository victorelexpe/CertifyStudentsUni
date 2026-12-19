import type { Params } from '../errors.ts';
import { en } from './en.ts';

/*
 * El texto en español es la clave: las pantallas se leen sin consultar otro archivo.
 * Los tests comprueban que todo lo que se muestra tiene traducción.
 */
export type Lang = 'es' | 'en';
export const isLang = (value: unknown): value is Lang => value === 'es' || value === 'en';

export function translate(lang: Lang, text: string, params: Params = {}): string {
  const template = lang === 'en' && Object.hasOwn(en, text) ? en[text] : text;
  return template.replace(/\{(\w+)\}/g, (match, name) => {
    if (!Object.hasOwn(params, name)) return match;
    return name === 'label' ? translate(lang, String(params[name])) : String(params[name]);
  });
}

/** Funciones de texto para un idioma. */
export function textsFor(lang: Lang) {
  const format = (options: Intl.DateTimeFormatOptions) => {
    const formatter = new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'es-ES', { ...options, timeZone: 'Europe/Madrid' });
    return (value: Date) => formatter.format(value);
  };
  return {
    lang,
    t: (text: string, params?: Params) => translate(lang, text, params),
    plural: (count: number, one: string, many: string) => `${count} ${translate(lang, count === 1 ? one : many)}`,
    number: (value: number) => value.toLocaleString(lang === 'en' ? 'en-GB' : 'es-ES'),
    date: format({ dateStyle: 'long' }),
    dateTime: format({ dateStyle: 'medium', timeStyle: 'short' }),
  };
}
export type Texts = ReturnType<typeof textsFor>;

/** Idioma preferido del navegador, según Accept-Language. */
export function preferredLanguage(header: string | null): Lang {
  if (!header) return 'es';
  return header.split(',').map((item) => {
    const [tag, quality] = item.trim().split(/;\s*q=/);
    return { code: tag.slice(0, 2).toLowerCase(), quality: quality === undefined ? 1 : Number(quality) || 0 };
  }).sort((a, b) => b.quality - a.quality).map(({ code }) => code).find(isLang) ?? 'en';
}
