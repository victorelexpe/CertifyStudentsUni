'use client';

import { useSyncExternalStore } from 'react';
import Link from 'next/link';
import { translate, isLang } from '@/i18n';

/** Fallo inesperado. El detalle queda en el servidor. */
export default function ErrorPage() {
  const lang = useSyncExternalStore(() => () => {}, () => document.documentElement.lang, () => 'es');
  const t = (text: string) => translate(isLang(lang) ? lang : 'es', text);
  return (
    <div className="pagina estrecha">
      <h1>{t('No se ha podido completar')}</h1>
      <p className="entrada">{t('Ha ocurrido un error inesperado.')}</p>
      <Link className="boton" href="/">{t('Volver al inicio')}</Link>
    </div>
  );
}
