import { notFound } from 'next/navigation';
import { requireApprover } from '@/access';
import { valuesOf } from '@/learning';
import { Certificate } from '@/models';
import type { Certificate as CertificateDoc } from '@/types';

/** Un certificado de programa o de microcredencial ya propuesto, solo para el rectorado. */
export async function requireProposal(id: string) {
  await requireApprover();
  return await Certificate.findOne({
    _id: id, $or: [{ 'parts.0': { $exists: true } }, { authorisedAt: { $exists: true } }], status: { $ne: 'pending' },
  }).lean() ?? notFound();
}

/** Agrupa las propuestas que dicen lo mismo salvo el alumno: se pueden revisar juntas. */
export function groupsOf(certificates: CertificateDoc[]) {
  const groups = new Map<string, CertificateDoc[]>();
  for (const certificate of certificates) {
    const { courseId, courseName, courseDescription, completedTasks, professorName, proposedBy, school, issuer, learning, learningApprovedAt, authorisedAt, parts } = certificate;
    const key = JSON.stringify([
      courseId, courseName, courseDescription, completedTasks, professorName, proposedBy, school, issuer, learning && valuesOf(learning),
      learningApprovedAt, authorisedAt, parts.map((part) => part.courseName),
    ]);
    groups.set(key, [...groups.get(key) ?? [], certificate]);
  }
  return [...groups.values()];
}

/** Alumnos cuya propuesta sustituye a un certificado que se está corrigiendo. Todas, del mismo curso o programa. */
export async function correctedAmong(certificates: CertificateDoc[]) {
  return new Set(await Certificate.distinct('studentId', {
    courseId: certificates[0]?.courseId, studentId: { $in: certificates.map(({ studentId }) => studentId) }, corrected: true,
  }));
}
