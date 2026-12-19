import Link from 'next/link';
import { getTexts } from '@/i18n/server';

/** Enlaces a las páginas anterior y siguiente de una lista. */
export async function Pages({ newer, older, query = {} }: {
  newer: number | null; older: number | null; query?: Record<string, string>;
}) {
  const { t } = await getTexts();
  const href = (page: number) => `?${new URLSearchParams({ ...query, page: String(page) })}`;
  if (!newer && !older) return null;
  return (
    <p className="acciones paginas">
      {newer && <Link className="boton segundo" href={href(newer)}>{t('Más recientes')}</Link>}
      {older && <Link className="boton segundo" href={href(older)}>{t('Más antiguos')}</Link>}
    </p>
  );
}
