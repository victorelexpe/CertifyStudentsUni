'use server';

import { attempt, flash, type ActionState } from '@/actions';
import { container } from '@/container';
import { AppError } from '@/errors';

/** Comprueba un PDF. El archivo no se guarda: solo se calcula su huella. */
export async function checkFile(_: ActionState, form: FormData) {
  return attempt(async () => {
    const file = form.get('file');
    if (!(file instanceof File) || !file.size) throw new AppError(400, 'Elige el PDF del certificado.');
    const bytes = Buffer.from(await file.arrayBuffer());
    const found = bytes.subarray(0, 5).toString() === '%PDF-' ? container().credentials.readPdf(bytes) : null;
    if (!found) throw new AppError(400, 'No parece un certificado de esta plataforma. Prueba a escanear el QR o a escribir el código.');
    if (found.original) await flash('El archivo es el original: no se ha cambiado nada desde que se descargó.');
    else {
      await flash('No podemos confirmar que este archivo sea el original: puede haberse modificado o guardado con otro programa. Fíate solo de los datos de esta página.', {}, 'error');
    }
    return `/verify/${found.id}`;
  });
}
