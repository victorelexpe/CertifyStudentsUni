import Form from 'next/form';
import { getTexts } from '@/i18n/server';

export async function VerifyForm({ id }: { id?: string }) {
  const { t } = await getTexts();
  return (
    <Form className="comprobar" action="/verify">
      <label htmlFor="credential">{t('Código del certificado')}</label>
      <div>
        <input id="credential" name="id" defaultValue={id} maxLength={100} required autoComplete="off" spellCheck={false}
          placeholder={t('Ej.: 74751a5c-9923-4d04-…')} />
        <button>{t('Comprobar')}</button>
      </div>
    </Form>
  );
}
