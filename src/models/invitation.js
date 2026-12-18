'use strict';
const { Schema, model } = require('mongoose');

// Alumno de una lista importada que aún no ha entrado nunca. Se borra al matricularlo.
const schema = new Schema({
  courseId: { type: Schema.Types.ObjectId, ref: 'Course', required: true },
  email: { type: String, required: true, lowercase: true, index: true },
  name: { type: String, required: true },
}, { timestamps: true });
schema.index({ courseId: 1, email: 1 }, { unique: true });

module.exports = model('Invitation', schema);
