'use strict';
const { Schema, model } = require('mongoose');

const schema = new Schema({
  _id: String, // UUID público de la credencial
  studentId: { type: String, required: true, index: true },
  courseId: { type: Schema.Types.ObjectId, required: true },

  // Copia de los datos al emitir: los cambios posteriores no alteran el certificado.
  studentName: { type: String, required: true },
  courseName: { type: String, required: true },
  courseDescription: { type: String, required: true },
  completedTasks: { type: Number, required: true },
  professorName: { type: String, required: true },
  school: String, // los anteriores a las escuelas no la tienen
  issuer: { type: String, required: true },
  issuedAt: { type: Date, required: true },
  salt: { type: String, required: true },

  hash: { type: String, required: true },
  ledgerTx: String,
  // pending: guardado aquí, aún sin confirmar en el registro
  status: { type: String, enum: ['pending', 'issued', 'revoked'], default: 'pending' },
  revokedAt: Date,
  revocationReason: String,
  // true salvo si está revocado; permite reemitir después de revocar
  active: { type: Boolean, default: true },
});

schema.index(
  { studentId: 1, courseId: 1 },
  { unique: true, partialFilterExpression: { active: true } },
);

module.exports = model('Certificate', schema);
