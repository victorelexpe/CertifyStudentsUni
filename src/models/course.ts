import { Schema } from 'mongoose';
import type { Course as Doc } from '../types.ts';
import { define } from './define.ts';

export const Course = define<Doc>('Course', new Schema({
  name: { type: String, required: true },
  description: { type: String, required: true },
  website: String,
  tasks: { type: Number, required: true, min: 1, max: 1000 },
  schoolId: { type: Schema.Types.ObjectId, ref: 'School', index: true },
  degreeIds: [Schema.Types.ObjectId], // carreras de esa escuela
  professorId: { type: String, required: true, index: true },
  professorName: { type: String, required: true },
}, { timestamps: true }));
