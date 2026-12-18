'use strict';
const { Schema, model } = require('mongoose');

const schema = new Schema({
  studentId: { type: String, ref: 'Student', required: true },
  courseId: { type: Schema.Types.ObjectId, ref: 'Course', required: true, index: true },
  completedTasks: { type: Number, default: 0, min: 0 },
}, { timestamps: true });

schema.index({ studentId: 1, courseId: 1 }, { unique: true });

module.exports = model('Enrollment', schema);
