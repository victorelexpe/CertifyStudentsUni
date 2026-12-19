import { Schema } from 'mongoose';
import type { Course as Doc } from '../types.ts';
import { define } from './define.ts';
import { learning } from './learning.ts';

export const Course = define<Doc>('Course', new Schema({
  name: { type: String, required: true },
  description: { type: String, required: true },
  website: String,
  tasks: { type: Number, required: true, min: 1, max: 1000 },
  learning, // opcional; lo que propone el profesor
  learningSentAt: Date, // último cambio: la escuela aprueba justo lo que ha leído
  learningReturned: String, // motivo por el que la escuela los devolvió
  approved: { type: new Schema({ learning, by: String, at: Date }, { _id: false, id: false }) }, // última versión aprobada
  schoolId: { type: Schema.Types.ObjectId, ref: 'School', index: true },
  degreeIds: [Schema.Types.ObjectId], // carreras de esa escuela
  professorId: { type: String, required: true, index: true },
  professorName: { type: String, required: true },
  moodle: { type: new Schema({ id: Number, name: String, syncedAt: Date }, { _id: false, id: false }) },
}, { timestamps: true }));
