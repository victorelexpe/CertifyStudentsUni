import { randomBytes } from 'node:crypto';
import { Certificate, Share } from '../models/index.ts';
import { AppError } from '../errors.ts';

export const PERIODS = [7, 30, 90]; // días
const MAX_LINKS = 20;
const MAX_CERTIFICATES = 30; // cada uno se comprueba en el registro al abrir el enlace
const DAY = 24 * 60 * 60 * 1000;

export async function createShare({ studentId, certificateIds, audience, days }: {
  studentId: string; certificateIds: string[]; audience: string; days: number;
}) {
  if (!PERIODS.includes(days)) throw new AppError(400, 'Elige cuánto tiempo valdrá el enlace.');
  if (!certificateIds.length) throw new AppError(400, 'Marca al menos un certificado.');
  if (certificateIds.length > MAX_CERTIFICATES) throw new AppError(400, 'Puedes compartir hasta {max} certificados en cada enlace.', { max: MAX_CERTIFICATES });
  const own = await Certificate.countDocuments({ _id: { $in: certificateIds }, studentId, status: 'issued' });
  if (own !== certificateIds.length) throw new AppError(409, 'Alguno de los certificados ya no está en vigor.');
  if (await Share.countDocuments({ studentId }) >= MAX_LINKS) throw new AppError(409, 'Tienes demasiados enlaces. Anula alguno antes.');
  return Share.create({
    _id: randomBytes(18).toString('base64url'), studentId, certificateIds, audience, expiresAt: new Date(Date.now() + days * DAY),
  });
}

export const openShare = (id: string) => Share.findOne({ _id: id, expiresAt: { $gt: new Date() } }).lean();

export const countView = (id: string) => Share.updateOne({ _id: id }, { $inc: { views: 1 }, lastViewAt: new Date() });
