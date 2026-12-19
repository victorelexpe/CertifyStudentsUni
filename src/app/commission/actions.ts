'use server';

import { attempt, field, flash, record, type ActionState } from '@/actions';
import { container } from '@/container';
import { AppError } from '@/errors';
import { awaitsCommission, stamp, validUntil } from '@/learning';
import { Course } from '@/models';
import { text } from '@/validation';
import { requireMicro } from './course';

/** Aprueba o devuelve una microcredencial, justo con los datos que se han leído. */
export async function decideMicro(_: ActionState, form: FormData) {
  return attempt(async () => {
    const { member, course, own } = await requireMicro(field(form, 'courseId'));
    const accept = field(form, 'decision') === 'approve';
    if (own) throw new AppError(403, 'No puedes decidir sobre una microcredencial que impartes o que has avalado.');
    if (!awaitsCommission(course)) throw new AppError(409, 'Esta microcredencial ya no está pendiente de la Comisión.');
    const reason = accept ? '' : text(form.get('reason'), 'Motivo', 200);
    const changed = new AppError(409, 'La microcredencial ha cambiado mientras la revisabas. Vuelve a abrir esta página.');
    const { learning, at: endorsedAt } = course.approved!;
    if (field(form, 'endorsedAt') !== stamp(endorsedAt)) throw changed;
    const until = validUntil(course);
    const { matchedCount } = await Course.updateOne(
      {
        _id: course._id, professorId: course.professorId, 'approved.at': endorsedAt,
        learningSentAt: course.learningSentAt ?? { $exists: false }, renewalAt: course.renewalAt ?? { $exists: false },
      },
      accept
        ? { $set: { authorised: { learning, endorsedAt, by: member.name, at: new Date(), until } }, $unset: { renewalAt: 1 } }
        : { $set: { learningReturned: reason, returnedByCommission: true }, $unset: { approved: 1, renewalAt: 1 } },
    );
    if (!matchedCount) throw changed;
    await record(course._id, member.name, [{ action: accept ? 'authorised' : 'microReturned' }]);
    await container().notices.microDecided(course, accept ? { until } : { reason });
    await flash(accept ? 'Microcredencial «{name}» aprobada.' : 'Microcredencial «{name}» devuelta. La escuela y el profesor verán el motivo.', { name: course.name });
    return '/commission';
  });
}
