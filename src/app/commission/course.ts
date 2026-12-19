import { notFound } from 'next/navigation';
import { isValidObjectId } from 'mongoose';
import { requireCommission } from '@/access';
import { Course } from '@/models';
import { withSchools } from '@/services/staff';

/** Una microcredencial avalada por su escuela, solo para la Comisión. */
export async function requireMicro(id: string) {
  const member = await requireCommission();
  const found = isValidObjectId(id)
    ? await Course.findOne({ _id: id, micro: true, $or: [{ approved: { $exists: true } }, { authorised: { $exists: true } }] }).lean() : null;
  if (!found) notFound();
  const [course] = await withSchools([found]);
  return { member, course, own: [course.professorId, course.approved?.byId].includes(member.userId) };
}
