import { Schema } from 'mongoose';
import type { Approver as Doc } from '../types.ts';
import { define } from './define.ts';

// Personas del rectorado que firman certificados, o de la Comisión que aprueba microcredenciales. Se dan de alta con "npm run rectorado".
export const Approver = define<Doc>('Approver', new Schema({
  email: { type: String, required: true, unique: true, lowercase: true },
  name: { type: String, required: true },
  commission: Boolean,
  userId: { type: String, index: true }, // su cuenta, desde que entra por primera vez
}, { timestamps: true }));
