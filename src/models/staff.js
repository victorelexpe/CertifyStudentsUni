'use strict';
const { Schema, model } = require('mongoose');

/*
 * Quién imparte cursos en cada escuela y quién es su responsable. Se da de alta por correo;
 * al entrar por primera vez queda unido a su cuenta, y desde entonces manda la cuenta.
 */
const schema = new Schema({
  schoolId: { type: Schema.Types.ObjectId, ref: 'School', required: true },
  email: { type: String, required: true, lowercase: true },
  name: { type: String, required: true }, // aparece en los certificados
  manager: { type: Boolean, default: false },
  userId: { type: String, index: true },
  addedBy: String,
}, { timestamps: true });
schema.index({ schoolId: 1, email: 1 }, { unique: true });

module.exports = model('Staff', schema);
