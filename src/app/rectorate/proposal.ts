import { notFound } from 'next/navigation';
import { requireApprover } from '@/access';
import { Certificate } from '@/models';

/** Un certificado de programa ya propuesto, solo para el rectorado. */
export async function requireProposal(id: string) {
  await requireApprover();
  return await Certificate.findOne({ _id: id, 'parts.0': { $exists: true }, status: { $ne: 'pending' } }).lean() ?? notFound();
}
