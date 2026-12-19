import Form from 'next/form';
import { checkFile } from '@/app/verify/actions';
import { getTexts } from '@/i18n/server';
import { ActionForm } from './ActionForm';
import { PdfDrop } from './PdfDrop';

/** Las dos formas de comprobar: con el código o con el archivo. */
export async function VerifyForm({ id }: { id?: string }) {
  const { t } = await getTexts();
  return (
    <>
      <Form className="comprobar" action="/verify">
        <label htmlFor="credential">{t('Código del certificado')}</label>
        <div>
          <input id="credential" name="id" defaultValue={id} maxLength={100} required autoComplete="off" spellCheck={false}
            placeholder={t('Ej.: 74751a5c-9923-4d04-…')} />
          <button>{t('Comprobar')}</button>
        </div>
      </Form>
      <ActionForm className="archivo" action={checkFile}>
        <PdfDrop label={t('O comprueba el PDF')} drop={t('Suéltalo para comprobarlo')}
          hint={t('Arrástralo aquí o pulsa para elegirlo. No lo guardamos.')} tooBig={t('El archivo es demasiado grande para ser un certificado.')} />
        <noscript><button className="boton">{t('Comprobar archivo')}</button></noscript>
      </ActionForm>
    </>
  );
}
