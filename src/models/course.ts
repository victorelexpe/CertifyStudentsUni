import { Schema } from 'mongoose';
import type { Course as Doc } from '../types.ts';
import { define } from './define.ts';
import { learning } from './learning.ts';

export const Course = define<Doc>('Course', new Schema({
  name: { type: String, required: true },
  description: { type: String, required: true },
  website: String,
  tasks: { type: Number, required: true, min: 1, max: 1000 },
  learning, // opcional
  schoolId: { type: Schema.Types.ObjectId, ref: 'School', index: true },
  degreeIds: [Schema.Types.ObjectId], // carreras de esa escuela
  professorId: { type: String, required: true, index: true },
  professorName: { type: String, required: true },
  moodle: { type: new Schema({ id: Number, name: String, syncedAt: Date }, { _id: false, id: false }) },
}, { timestamps: true }));
