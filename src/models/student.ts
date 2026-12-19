import { Schema } from 'mongoose';
import type { Student as Doc } from '../types.ts';
import { define } from './define.ts';

export const Student = define<Doc>('Student', new Schema({
  _id: String, // identificador de la cuenta en Keyrock
  username: { type: String, required: true },
  email: { type: String, required: true },
  displayName: { type: String, trim: true, maxlength: 100 },
  nameConfirmed: Boolean, // viene de una lista del profesorado o lo ha revisado un profesor
  nameRequest: new Schema({ name: { type: String, required: true }, rejected: Boolean }, { _id: false }),
  degreeId: Schema.Types.ObjectId,
}, { timestamps: true }));
