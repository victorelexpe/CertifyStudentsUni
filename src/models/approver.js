'use strict';
const { Schema, model } = require('mongoose');

// Personas del rectorado que aprueban los certificados de programa. Se dan de alta con "npm run rectorado".
module.exports = model('Approver', new Schema({
  email: { type: String, required: true, unique: true, lowercase: true },
  name: { type: String, required: true },
  userId: { type: String, index: true }, // su cuenta, desde que entra por primera vez
}, { timestamps: true }));
