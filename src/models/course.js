'use strict';
const { Schema, model } = require('mongoose');

module.exports = model('Course', new Schema({
  name: { type: String, required: true },
  description: { type: String, required: true },
  website: String,
  tasks: { type: Number, required: true, min: 1, max: 1000 },
  professorId: { type: String, required: true, index: true },
  professorName: { type: String, required: true },
}, { timestamps: true }));
