'use server';

import { requireApprover } from '@/access';
import { attempt, field, fields, flash, onLedger, record, type ActionState } from '@/actions';
import { container } from '@/container';
import { AppError, isAppError } from '@/errors';
import { getTexts } from '@/i18n/server';
import { Certificate } from '@/models';
import { inParallel } from '@/parallel';
import type { Certificate as CertificateDoc } from '@/types';
import { text } from '@/validation';
import { correctedAmong, requireProposal } from './proposal';

/** Avisa a los alumnos. Todos los certificados son del mismo curso o programa. */
async function announce(certificates: CertificateDoc[]) {
  if (!certificates.length) return;
  const { notices } = container();
  const corrected = await correctedAmong(certificates);
  const ids = certificates.map(({ studentId }) => studentId);
  const [{ courseName }] = certificates;
  await Promise.all([
    notices.certificatesReady(courseName, ids.filter((id) => !corrected.has(id))),
    ...ids.filter((id) => corrected.has(id)).map((id) => notices.certificateCorrected(courseName, id)),
  ]);
}

/** Firma de una vez las propuestas marcadas de un curso. Cada una va por separado: si una falla, las demás siguen. */
export async function approveProposals(_: ActionState, form: FormData) {
  return attempt(async () => {
    const approver = await requireApprover();
    const ids = fields(form, 'certificate');
    if (!ids.length) throw new AppError(400, 'Marca al menos un certificado.');
    const proposals = await Certificate.find({ _id: { $in: ids }, status: 'proposed' }).sort('studentName').lean();
    const [first] = proposals;
    if (!first) throw new AppError(409, 'Estas propuestas ya están resueltas.');
    if (proposals.some(({ courseId }) => !courseId.equals(first.courseId))) throw new AppError(400, 'Las propuestas deben ser del mismo curso.');
    const { t, plural } = await getTexts();
    const results = await inParallel(proposals, async (certificate) => {
      const name = certificate.studentName;
      try {
        await container().certificates.approve(certificate, approver);
        return '';
      } catch (error) {
        if (!isAppError(error)) console.error('No se pudo aprobar una propuesta:', error);
        return isAppError(error) ? `${name}: ${t(error.message, error.params)}`
          : t('{name}: el registro no responde. Vuelve a intentarlo más tarde.', { name });
      }
    });
    const approved = proposals.filter((_certificate, index) => !results[index]);
    const problems = results.filter(Boolean);
    await record(first.courseId, approver.name, approved.map(({ studentId, _id }) => ({ action: 'approved', studentId, certificateId: _id })));
    await announce(approved);
    await flash('{summary}', {
      summary: [`${plural(approved.length, 'certificado aprobado', 'certificados aprobados')}.`, ...problems].join(' '),
    }, problems.length ? 'error' : 'ok');
    return '/rectorate';
  });
}

export async function approveProposal(_: ActionState, form: FormData) {
  return attempt(async () => {
    const approver = await requireApprover();
    const certificate = await requireProposal(field(form, 'id'));
    await onLedger(() => container().certificates.approve(certificate, approver));
    await record(certificate.courseId, approver.name, [{
      action: 'approved', studentId: certificate.studentId, certificateId: certificate._id,
    }]);
    await announce([certificate]);
    await flash('Certificado de {name} aprobado.', { name: certificate.studentName });
    return '/rectorate';
  });
}

export async function rejectProposal(_: ActionState, form: FormData) {
  return attempt(async () => {
    const approver = await requireApprover();
    const certificate = await requireProposal(field(form, 'id'));
    const reason = text(form.get('reason'), 'Motivo', 200);
    await onLedger(() => container().certificates.reject(certificate, approver, reason));
    await record(certificate.courseId, approver.name, [{
      action: 'rejected', studentId: certificate.studentId, certificateId: certificate._id,
    }]);
    await container().notices.proposalRejected(certificate, reason);
    await flash('Propuesta de {name} rechazada. Quien la propuso verá el motivo.', { name: certificate.studentName });
    return '/rectorate';
  });
}
