import { Schema } from 'mongoose';
import type { Share as Doc } from '../types.ts';
import { define } from './define.ts';

const KEEP = 30 * 24 * 60 * 60; // segundos que el alumno aún ve un enlace caducado antes de borrarse

export const Share = define<Doc>('Share', new Schema({
  _id: String, // clave aleatoria del enlace: quien la conoce puede verlo
  studentId: { type: String, required: true, index: true },
  certificateIds: { type: [String], required: true },
  audience: { type: String, required: true },
  expiresAt: { type: Date, required: true, index: { expireAfterSeconds: KEEP } },
  views: { type: Number, default: 0 },
  lastViewAt: Date,
}, { timestamps: true }));
