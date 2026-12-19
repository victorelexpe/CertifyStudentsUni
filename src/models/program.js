'use strict';
const { Schema, model } = require('mongoose');

// Conjunto de cursos de una escuela que, al completarse, da derecho a un certificado propio.
module.exports = model('Program', new Schema({
  schoolId: { type: Schema.Types.ObjectId, ref: 'School', required: true, index: true },
  name: { type: String, required: true },
  description: { type: String, required: true },
  degreeId: Schema.Types.ObjectId,
  required: [Schema.Types.ObjectId],
  optional: [Schema.Types.ObjectId],
  optionalCount: { type: Number, default: 0, min: 0 }, // cuántos optativos hay que completar
}, { timestamps: true }));
