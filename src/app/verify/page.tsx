import { redirect } from 'next/navigation';
import { VerifyForm } from '@/components/VerifyForm';
import { getTexts, titled } from '@/i18n/server';

export const generateMetadata = () => titled('Verificar certificado');

export default async function Verify({ searchParams }: PageProps<'/verify'>) {
  const { id } = await searchParams;
  if (typeof id === 'string' && id.trim()) redirect(`/verify/${encodeURIComponent(id.trim().toLowerCase())}`);
  const { t } = await getTexts();
  return (
    <div className="pagina estrecha">
      <h1>{t('Comprobar un certificado')}</h1>
      <p className="entrada">{t('El código está al final de la dirección impresa en el certificado. También puedes escanear el QR.')}</p>
      <div className="panel"><VerifyForm /></div>
    </div>
  );
}
