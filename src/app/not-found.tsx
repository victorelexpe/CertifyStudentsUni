import Link from 'next/link';
import { getTexts, titled } from '@/i18n/server';

export const generateMetadata = () => titled('Página no encontrada');

export default async function NotFound() {
  const { t } = await getTexts();
  return (
    <div className="pagina estrecha">
      <h1>{t('Página no encontrada')}</h1>
      <p className="entrada">{t('La página que buscas no existe o no tienes permiso para verla.')}</p>
      <Link className="boton" href="/">{t('Volver al inicio')}</Link>
    </div>
  );
}
