'use server';

import { requireStudent } from '@/access';
import { attempt, field, fields, flash, type ActionState } from '@/actions';
import { Share } from '@/models';
import { createShare } from '@/services/shares';
import { text } from '@/validation';

const PAGE = '/student/certificates/share';

export async function shareCertificates(_: ActionState, form: FormData) {
  return attempt(async () => {
    const { _id: studentId } = await requireStudent();
    await createShare({
      studentId,
      certificateIds: [...new Set(fields(form, 'certificate'))],
      audience: text(form.get('audience'), 'Para quién es', 80),
      days: Number(field(form, 'days')),
    });
    await flash('Enlace creado. Cópialo o descarga su QR.');
    return PAGE;
  });
}

export async function removeShare(_: ActionState, form: FormData) {
  return attempt(async () => {
    const { _id: studentId } = await requireStudent();
    await Share.deleteOne({ _id: field(form, 'shareId'), studentId });
    await flash('Enlace anulado. Ya no lo puede abrir nadie.');
    return PAGE;
  });
}
