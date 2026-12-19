import { Schema } from 'mongoose';
import type { Certificate as Doc } from '../types.ts';
import { define } from './define.ts';
import { learning } from './learning.ts';

const schema = new Schema({
  _id: String, // UUID público de la credencial
  studentId: { type: String, required: true, index: true },
  courseId: { type: Schema.Types.ObjectId, required: true }, // curso o programa que acredita

  // Copia de los datos al emitir: los cambios posteriores no alteran el certificado.
  studentName: { type: String, required: true },
  courseName: { type: String, required: true },
  courseDescription: { type: String, required: true },
  completedTasks: { type: Number, required: true }, // en un programa, cursos completados
  professorName: { type: String, required: true },
  school: String, // los anteriores a las escuelas no la tienen
  // Solo en los programas: los certificados de curso que lo componen.
  parts: [{ _id: false, certificateId: String, courseName: String, hash: String }],
  learning, // en un programa, la suma de horas y créditos de sus cursos
  learningApprovedAt: Date, // cuándo los aprobó la escuela
  issuer: { type: String, required: true },
  issuedAt: { type: Date, required: true },
  salt: { type: String, required: true },

  hash: { type: String, required: true },
  ledgerTx: String,
  // pending: guardado aquí, aún sin confirmar en el registro. Los de programa pasan antes por el
  // rectorado: proposed y, después, issued o rejected.
  status: { type: String, enum: ['pending', 'proposed', 'issued', 'rejected', 'revoked'], default: 'pending' },
  proposedBy: String, // cuenta del responsable: nadie aprueba lo que ha propuesto
  approverName: String,
  decidedAt: Date,
  approvalTx: String,
  revokedAt: Date,
  revocationReason: String, // también el motivo de un rechazo
  // true salvo si está revocado o rechazado; permite emitir otro
  active: { type: Boolean, default: true },
});

schema.index(
  { studentId: 1, courseId: 1 },
  { unique: true, partialFilterExpression: { active: true } },
);

export const Certificate = define<Doc>('Certificate', schema);
