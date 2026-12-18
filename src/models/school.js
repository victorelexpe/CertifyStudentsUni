'use strict';
const { Schema, model } = require('mongoose');

// Las escuelas las da de alta la universidad con "npm run escuela"; sus carreras, el responsable.
module.exports = model('School', new Schema({
  code: { type: String, required: true, unique: true, uppercase: true, trim: true }, // siglas: ETSIINF
  name: { type: String, required: true },
  degrees: [{ name: { type: String, required: true } }],
}, { timestamps: true }));
