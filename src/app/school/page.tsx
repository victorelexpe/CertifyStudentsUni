import { notFound, redirect } from 'next/navigation';
import { requireProfessor } from '@/access';

/** Lleva a la primera escuela de la que es responsable. */
export default async function Schools() {
  const { memberships } = await requireProfessor();
  const managed = memberships.find(({ manager }) => manager) ?? notFound();
  redirect(`/school/${managed.school._id}`);
}
