'use server';

import { requireApprover } from '@/access';
import { attempt, field, flash, onLedger, record, type ActionState } from '@/actions';
import { container } from '@/container';
import { text } from '@/validation';
import { requireProposal } from './proposal';

export async function approveProposal(_: ActionState, form: FormData) {
  return attempt(async () => {
    const approver = await requireApprover();
    const certificate = await requireProposal(field(form, 'id'));
    await onLedger(() => container().certificates.approve(certificate, approver));
    await record(certificate.courseId, approver.name, [{
      action: 'approved', studentId: certificate.studentId, certificateId: certificate._id,
    }]);
    await container().notices.certificatesReady(certificate.courseName, [certificate.studentId]);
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
