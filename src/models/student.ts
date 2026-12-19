import { Schema } from 'mongoose';
import type { Student as Doc } from '../types.ts';
import { define } from './define.ts';

export const Student = define<Doc>('Student', new Schema({
  _id: String, // identificador de la cuenta en Keyrock
  username: { type: String, required: true },
  email: { type: String, required: true },
  displayName: { type: String, trim: true, maxlength: 100 },
  degreeId: Schema.Types.ObjectId,
}, { timestamps: true }));
