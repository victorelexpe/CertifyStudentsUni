import { Schema } from 'mongoose';

/** Datos académicos de un curso, que cada certificado copia al emitirse. */
export const learning = new Schema({
  hours: { type: Number, required: true },
  ects: Number,
  level: Number,
  mode: String,
  assessment: String,
  outcomes: [String],
}, { _id: false });
