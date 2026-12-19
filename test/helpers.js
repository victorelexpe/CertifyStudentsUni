'use strict';
const { before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const request = require('supertest');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { createApp } = require('../src/app');
const { loadConfig } = require('../src/config');
const { createLocalLedger } = require('../src/services/localLedger');
const School = require('../src/models/school');
const Staff = require('../src/models/staff');
const Approver = require('../src/models/approver');
const Course = require('../src/models/course');
const Certificate = require('../src/models/certificate');
const Enrollment = require('../src/models/enrollment');

let mongo;
const context = {};
const env = { SESSION_SECRET: 'x'.repeat(32), LEDGER_MODE: 'local' };

before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri('test'));
  const config = loadConfig({ ...env, MONGODB_URI: mongo.getUri('test'), AUTH_MODE: 'demo' });
  context.ledger = createLocalLedger();
  context.app = createApp({ config, ledger: context.ledger, quiet: true });
  await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
});
after(async () => {
  await mongoose.disconnect();
  await mongo.stop();
});
beforeEach(async () => {
  await Promise.all(Object.values(mongoose.models).map((model) => model.deleteMany({})));
  // Dos escuelas: Elena dirige la primera, donde están los dos profesores de la demo.
  const [first, second] = await School.create([
    { code: 'A', name: 'Escuela A', degrees: [{ name: 'Grado A1' }, { name: 'Grado A2' }] },
    { code: 'B', name: 'Escuela B', degrees: [{ name: 'Grado B1' }] },
  ], { ordered: true });
  Object.assign(context, { first: first.toObject(), second: second.toObject() });
  await Staff.create([
    { schoolId: first._id, email: 'elena.vega@example.com', name: 'Elena Vega', manager: true },
    { schoolId: first._id, email: 'carmen.ruiz@example.com', name: 'Carmen Ruiz' },
    { schoolId: first._id, email: 'javier.soto@example.com', name: 'Javier Soto' },
  ]);
  await Approver.create({ email: 'isabel.montes@example.com', name: 'Isabel Montes' });
});

const tokenIn = (html) => html.match(/name="_csrf" value="([0-9a-f]{64})"/)?.[1];

/** Navegador simulado: conserva la cookie y envía el token CSRF. */
async function login(userId, target = context.app) {
  const agent = request.agent(target);
  const first = tokenIn((await agent.get('/')).text);
  await agent.post('/auth/demo').type('form').send({ userId, _csrf: first }).expect(302);
  const csrf = tokenIn((await agent.get('/').redirects(2)).text);
  assert.ok(csrf);
  return {
    get: (url) => agent.get(url),
    post: (url, body = {}) => agent.post(url).type('form').send({ ...body, _csrf: csrf }),
    raw: agent,
  };
}

async function courseWithStudent(tasks = 2) {
  const professor = await login('demo-profesora');
  const student = await login('demo-ana');
  await professor.post('/professor/courses', {
    name: 'Redes', description: 'Curso de redes', website: 'https://example.com', tasks,
  }).expect(302);
  const course = await Course.findOne();
  await student.post('/student/name', { displayName: 'Ana García' }).expect(302);
  await student.post(`/student/courses/${course._id}/enroll`).expect(302);
  const base = `/professor/courses/${course._id}`;
  const enrollment = await Enrollment.findOne();
  const progress = (done, was = 0) => professor.post(`${base}/progress`, {
    [`done_${enrollment._id}`]: done, [`was_${enrollment._id}`]: was,
  });
  const issue = (name = 'Ana García') => professor.post(`${base}/issue`, { student: 'demo-ana', 'name_demo-ana': name });
  const certify = async () => {
    await progress(tasks);
    await issue().expect(302);
    return Certificate.findOne().lean();
  };
  return { professor, student, course, base, progress, issue, certify };
}

module.exports = { context, env, login, courseWithStudent };
