'use server';

import { requireNotices } from '@/access';
import { attempt, field, flash, type ActionState } from '@/actions';
import { getTexts } from '@/i18n/server';
import { Mail, Recipient } from '@/models';

export async function saveNotices(_: ActionState, form: FormData) {
  return attempt(async () => {
    const email = await requireNotices();
    const muted = field(form, 'receive') !== 'yes';
    await Recipient.updateOne({ _id: email }, { $set: { muted, lang: (await getTexts()).lang } }, { upsert: true });
    if (muted) await Mail.deleteMany({ to: email, sentAt: { $exists: false } });
    await flash(muted ? 'Ya no recibirás avisos por correo.' : 'Volverás a recibir los avisos por correo.');
    return '/notices';
  });
}
