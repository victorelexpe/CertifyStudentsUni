import { Schema } from 'mongoose';
import type { Invitation as Doc } from '../types.ts';
import { define } from './define.ts';

// Alumno de una lista importada que aún no ha entrado nunca. Se borra al matricularlo.
const schema = new Schema({
  courseId: { type: Schema.Types.ObjectId, ref: 'Course', required: true },
  email: { type: String, required: true, lowercase: true, index: true },
  name: { type: String, required: true },
  completedTasks: Number, // lo que ya llevaba en Moodle
}, { timestamps: true });
schema.index({ courseId: 1, email: 1 }, { unique: true });

export const Invitation = define<Doc>('Invitation', schema);
