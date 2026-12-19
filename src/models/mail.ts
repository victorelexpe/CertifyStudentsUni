import { Schema } from 'mongoose';
import type { Mail as Doc, Recipient as RecipientDoc } from '../types.ts';
import { define } from './define.ts';

// Avisos por enviar. Se borran al enviarse; en la demo se quedan como buzón. Ninguno dura más de dos semanas.
const schema = new Schema({
  to: { type: String, required: true, index: true },
  lang: { type: String, required: true },
  subject: { type: String, required: true },
  lines: { type: [String], required: true },
  course: String,
  reason: String,
  items: { type: [{ _id: false, count: Number, text: String, where: String, path: String }], default: undefined },
  label: { type: String, required: true },
  path: { type: String, required: true },
  attempts: { type: Number, default: 0 },
  nextAt: { type: Date, default: Date.now, index: true },
  sentAt: Date,
  createdAt: { type: Date, default: Date.now, index: { expireAfterSeconds: 14 * 86_400 } },
});
export const Mail = define<Doc>('Mail', schema);

// Cómo quiere recibir los avisos cada correo. Solo existe desde que su dueño entra o recibe un resumen.
export const Recipient = define<RecipientDoc>('Recipient', new Schema({
  _id: String, // el correo, en minúsculas
  lang: String,
  muted: Boolean,
  digestAt: Date, // último resumen de asuntos pendientes
}));
