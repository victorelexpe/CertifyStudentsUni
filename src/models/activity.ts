import { Schema } from 'mongoose';
import type { Activity as Doc } from '../types.ts';
import { define } from './define.ts';

/*
 * Historial de un curso o de un programa (courseId es su identificador). No copia el nombre ni el
 * correo del alumno: se buscan al mostrarlo, de modo que borrar la cuenta también los borra de aquí.
 */
const schema = new Schema({
  courseId: { type: Schema.Types.ObjectId, required: true },
  action: {
    type: String,
    required: true,
    enum: [
      'created', 'edited', 'assigned', 'imported', 'synced', 'enrolled', 'left', 'progress', 'issued', 'revoked', 'renamed',
      'programCreated', 'programEdited', 'proposed', 'approved', 'rejected',
      'detailsApproved', 'detailsReturned', 'authorised', 'microReturned', 'renewalAsked', 'corrected',
    ],
  },
  professorName: String, // vacío si lo hizo el propio alumno
  studentId: String,
  certificateId: String,
  from: Number,
  to: Number,
  at: { type: Date, default: Date.now },
});
schema.index({ courseId: 1, at: -1, _id: -1 });

export const Activity = define<Doc>('Activity', schema);
