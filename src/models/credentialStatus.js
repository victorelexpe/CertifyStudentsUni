'use strict';
const { Schema, model } = require('mongoose');

/*
 * Posición de cada credencial en la lista pública de revocación. Se conserva aunque el alumno
 * borre su cuenta: si no, una credencial revocada volvería a parecer válida. No tiene datos personales.
 */
module.exports = model('CredentialStatus', new Schema({
  _id: Number,
  certificateId: { type: String, required: true, unique: true },
  revoked: { type: Boolean, default: false },
}));
