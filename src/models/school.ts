import { Schema } from 'mongoose';
import type { School as Doc } from '../types.ts';
import { define } from './define.ts';

// Las escuelas las da de alta la universidad con "npm run escuela"; sus carreras, el responsable.
export const School = define<Doc>('School', new Schema({
  code: { type: String, required: true, unique: true, uppercase: true, trim: true }, // siglas: ETSIINF
  name: { type: String, required: true },
  degrees: [{ name: { type: String, required: true } }],
}, { timestamps: true }));
