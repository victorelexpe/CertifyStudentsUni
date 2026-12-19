import { getTexts } from '@/i18n/server';

/** Avisa a quien usa un lector de pantalla de que el enlace abre otra pestaña. */
export async function NewTab() {
  const { t } = await getTexts();
  return <span className="oculto"> {t('(se abre en otra pestaña)')}</span>;
}
