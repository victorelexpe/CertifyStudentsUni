'use strict';
const en = require('./en');

/*
 * El texto en español es la clave: las vistas se leen sin consultar otro archivo.
 * Los tests comprueban que todo lo que se muestra tiene traducción.
 */
const LANGUAGES = ['es', 'en'];

function translate(lang, text, params = {}) {
  const template = (lang === 'en' && Object.hasOwn(en, text)) ? en[text] : text;
  return String(template).replace(/\{(\w+)\}/g, (match, name) => {
    if (!Object.hasOwn(params, name)) return match;
    return name === 'label' ? translate(lang, params[name]) : String(params[name]);
  });
}

const plural = (lang, count, one, many) => `${count} ${translate(lang, count === 1 ? one : many)}`;

const formatDate = (date, lang = 'es') => new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'es-ES', {
  dateStyle: 'long', timeZone: 'Europe/Madrid',
}).format(date);

const formatDateTime = (date, lang = 'es') => new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'es-ES', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Madrid',
}).format(date);

/** Idioma: el elegido con ?lang=, después el recordado y, si no, el del navegador. */
function language({ secure }) {
  return (req, res, next) => {
    const url = new URL(req.originalUrl, 'http://local');
    const asked = url.searchParams.get('lang');
    if (req.method === 'GET' && LANGUAGES.includes(asked)) {
      url.searchParams.delete('lang');
      res.cookie('lang', asked, { maxAge: 365 * 24 * 60 * 60 * 1000, sameSite: 'lax', httpOnly: true, secure });
      // Una sola barra inicial: "//sitio" llevaría a otro dominio.
      return res.redirect(url.pathname.replace(/^\/+/, '/') + url.search);
    }
    const remembered = req.headers.cookie?.match(/(?:^|;\s*)lang=(es|en)(?:;|$)/)?.[1];
    req.lang = remembered || req.acceptsLanguages(...LANGUAGES) || 'en';
    req.t = (text, params) => translate(req.lang, text, params);
    res.vary('Accept-Language').vary('Cookie').set('Content-Language', req.lang);
    res.locals.lang = req.lang;
    const other = req.lang === 'en' ? 'es' : 'en';
    if (req.method !== 'GET') { url.pathname = '/'; url.search = ''; }
    url.searchParams.set('lang', other);
    res.locals.otherLanguage = { code: other, name: other === 'en' ? 'English' : 'Español', url: url.pathname.replace(/^\/+/, '/') + url.search };
    return next();
  };
}

module.exports = { translate, plural, formatDate, formatDateTime, language };
