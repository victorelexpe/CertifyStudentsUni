'use strict';
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const mongoose = require('mongoose');
const request = require('supertest');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { createApp } = require('../src/app');
const { loadConfig } = require('../src/config');
const { createLocalLedger } = require('../src/services/localLedger');
const Course = require('../src/models/course');
const Certificate = require('../src/models/certificate');
const Enrollment = require('../src/models/enrollment');

let mongo;
let app;
let ledger;
const env = { SESSION_SECRET: 'x'.repeat(32), LEDGER_MODE: 'local' };

before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri('test'));
  const config = loadConfig({ ...env, MONGODB_URI: mongo.getUri('test'), AUTH_MODE: 'demo' });
  ledger = createLocalLedger();
  app = createApp({ config, ledger, quiet: true });
  await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
});
after(async () => {
  await mongoose.disconnect();
  await mongo.stop();
});
beforeEach(async () => {
  await Promise.all(Object.values(mongoose.models).map((model) => model.deleteMany({})));
});

const tokenIn = (html) => html.match(/name="_csrf" value="([0-9a-f]{64})"/)?.[1];

/** Navegador simulado: conserva la cookie y envía el token CSRF. */
async function login(userId, target = app) {
  const agent = request.agent(target);
  const first = tokenIn((await agent.get('/')).text);
  await agent.post('/auth/demo').type('form').send({ userId, _csrf: first }).expect(302);
  const csrf = tokenIn((await agent.get('/').redirects(1)).text);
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
  return { professor, student, course, base, complete: () => professor.post(`${base}/students/demo-ana/complete-task`) };
}

test('sin sesión no se entra en ninguna zona privada', async () => {
  for (const url of ['/student', '/professor', '/certificates/x/pdf']) {
    await request(app).get(url).expect(302).expect('Location', '/');
  }
  await request(app).post('/professor/courses').type('form').send({ name: 'x' }).expect(403);
  assert.equal(await Course.countDocuments(), 0);
});

test('cada rol solo entra en su zona', async () => {
  await (await login('demo-ana')).get('/professor').expect(403);
  await (await login('demo-profesora')).get('/student').expect(403);
});

test('rechaza formularios sin token CSRF', async () => {
  const professor = await login('demo-profesora');
  await professor.raw.post('/professor/courses').type('form')
    .send({ name: 'x', description: 'x', website: 'https://example.com', tasks: 1 }).expect(403);
});

test('un profesor no puede tocar los cursos de otro', async () => {
  const { base } = await courseWithStudent();
  const other = await login('demo-profesor');
  await other.get(base).expect(404);
  await other.post(`${base}/students/demo-ana/complete-task`).expect(404);
});

test('valida los datos del curso', async () => {
  const professor = await login('demo-profesora');
  const good = { name: 'a', description: 'b', website: 'https://example.com', tasks: 3 };
  for (const bad of [{ name: ' ' }, { tasks: 0 }, { tasks: 'abc' }, { tasks: 1.5 }, { website: 'javascript:alert(1)' }]) {
    await professor.post('/professor/courses', { ...good, ...bad }).expect(400);
  }
});

test('ciclo completo: completar, emitir, descargar y verificar', async () => {
  const { student, complete } = await courseWithStudent();
  await complete().expect(302);
  assert.equal(await Certificate.countDocuments(), 0);
  await complete().expect(302);
  const certificate = await Certificate.findOne().lean();
  assert.equal(certificate.status, 'issued');
  assert.equal(certificate.studentName, 'Ana García');

  const pdf = await student.get(`/certificates/${certificate._id}/pdf`).expect(200).expect('Content-Type', /pdf/);
  assert.equal(pdf.body.subarray(0, 5).toString(), '%PDF-');
  await student.get('/student').expect(200); // el servidor sigue en pie

  const page = await request(app).get(`/verify/${certificate._id}`).expect(200);
  assert.match(page.text, /Certificado válido/);
  assert.match(page.text, /Ana García/);
  await request(app).get(`/verify?id=${certificate._id}`).expect('Location', `/verify/${certificate._id}`);
  await complete().expect(409);
});

test('peticiones simultáneas no superan el total ni duplican el certificado', async () => {
  const { complete } = await courseWithStudent(3);
  await Promise.all(Array.from({ length: 8 }, () => complete()));
  assert.equal((await Enrollment.findOne()).completedTasks, 3);
  assert.equal(await Certificate.countDocuments(), 1);
});

test('nadie más puede descargar el certificado', async () => {
  const { complete } = await courseWithStudent(1);
  await complete();
  const { _id } = await Certificate.findOne();
  for (const user of ['demo-luis', 'demo-profesor']) {
    await (await login(user)).get(`/certificates/${_id}/pdf`).expect(404);
  }
});

test('detecta un certificado manipulado en la base de datos', async () => {
  const { complete } = await courseWithStudent(1);
  await complete();
  const certificate = await Certificate.findOneAndUpdate({}, { studentName: 'Otra Persona' });
  const page = await request(app).get(`/verify/${certificate._id}`).expect(200);
  assert.match(page.text, /no fiable/);
  assert.doesNotMatch(page.text, /Otra Persona/);
});

test('revocar, corregir el nombre y reemitir', async () => {
  const { professor, student, base, complete } = await courseWithStudent(1);
  await complete();
  const { _id } = await Certificate.findOne();
  await student.post('/student/name', { displayName: 'Otro Nombre' }).expect(409);
  await professor.post(`${base}/certificates/${_id}/revoke`, { reason: 'Nombre incorrecto' }).expect(302);
  assert.match((await request(app).get(`/verify/${_id}`)).text, /Certificado revocado/);
  await student.get(`/certificates/${_id}/pdf`).expect(409);

  await student.post('/student/name', { displayName: 'Ana García López' }).expect(302);
  await professor.post(`${base}/students/demo-ana/issue`).expect(302);
  const reissued = await Certificate.findOne({ active: true });
  assert.notEqual(reissued._id, _id);
  assert.equal(reissued.studentName, 'Ana García López');
});

test('si el registro falla, queda pendiente y se puede reintentar', async (t) => {
  const { professor, base, complete } = await courseWithStudent(1);
  t.mock.method(console, 'error', () => {});
  const broken = t.mock.method(ledger, 'issue', async () => { throw new Error('caído'); });
  await complete().expect(503);
  const pending = await Certificate.findOne();
  assert.equal(pending.status, 'pending');
  assert.match((await request(app).get(`/verify/${pending._id}`)).text, /pendiente/);
  broken.mock.restore();
  await professor.post(`${base}/students/demo-ana/issue`).expect(302);
  assert.equal((await Certificate.findById(pending._id)).status, 'issued');
  assert.equal(await Certificate.countDocuments(), 1);
});

test('si el registro no responde, no afirma que el certificado sea falso', async (t) => {
  const { complete } = await courseWithStudent(1);
  await complete();
  const { _id } = await Certificate.findOne();
  t.mock.method(console, 'error', () => {});
  t.mock.method(ledger, 'read', async () => { throw new Error('caído'); });
  assert.match((await request(app).get(`/verify/${_id}`).expect(503)).text, /No se puede comprobar ahora/);
});

test('no se cambian las tareas cuando afectaría a alumnos', async () => {
  const { professor, base, complete } = await courseWithStudent(3);
  await complete();
  await professor.post(`${base}/tasks`, { tasks: 1 }).expect(409);
  await professor.post(`${base}/tasks`, { tasks: 2 }).expect(302);
  await complete();
  await professor.post(`${base}/tasks`, { tasks: 5 }).expect(409);
});

test('darse de baja y borrar la cuenta', async () => {
  const { student, course, complete } = await courseWithStudent(1);
  await student.post(`/student/courses/${course._id}/leave`).expect(302);
  assert.equal(await Enrollment.countDocuments(), 0);
  await student.post(`/student/courses/${course._id}/enroll`).expect(302);
  await complete();
  await student.post(`/student/courses/${course._id}/leave`).expect(409);
  const { _id } = await Certificate.findOne();
  await student.post('/student/delete').expect(302);
  await student.get('/student').expect('Location', '/');
  await request(app).get(`/verify/${_id}`).expect(404);
});

test('escapa el contenido escrito por usuarios', async () => {
  const professor = await login('demo-profesora');
  await professor.post('/professor/courses', {
    name: '<script>alert(1)</script>', description: 'x', website: 'https://example.com', tasks: 1,
  });
  assert.doesNotMatch((await professor.get('/professor')).text, /<script>/);
});

test('identificadores inexistentes dan 404', async () => {
  await request(app).get('/verify/no-existe').expect(404);
  await (await login('demo-profesora')).get('/professor/courses/no-existe').expect(404);
});

test('la configuración incompleta impide arrancar', () => {
  assert.throws(() => loadConfig({}), /MONGODB_URI/);
  assert.throws(() => loadConfig({ ...env, MONGODB_URI: 'x' }), /KEYROCK_URL/);
  assert.throws(() => loadConfig({ ...env, MONGODB_URI: 'x', SESSION_SECRET: 'corto' }), /32/);
});

test('inicio de sesión con Keyrock (servidor simulado)', async (t) => {
  let roles = [{ name: 'Student' }];
  const idm = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(req.url.startsWith('/oauth2/token')
      ? { access_token: 'abc' }
      : { id: 'u1', username: 'ana', email: 'ana@example.com', roles }));
  }).listen(0);
  t.after(() => idm.close());
  const config = loadConfig({
    ...env, MONGODB_URI: 'x', AUTH_MODE: 'keyrock', KEYROCK_URL: `http://127.0.0.1:${idm.address().port}`,
    KEYROCK_CLIENT_ID: 'id', KEYROCK_CLIENT_SECRET: 'secreto',
  });
  const target = createApp({ config, ledger, quiet: true });
  const begin = async () => {
    const agent = request.agent(target);
    const { headers } = await agent.get('/auth/login').expect(302);
    return { agent, state: new URL(headers.location).searchParams.get('state') };
  };

  const { agent, state } = await begin();
  await agent.get(`/auth/callback?code=c&state=${state}`).expect(302).expect('Location', '/');
  await agent.get('/student').expect(200);
  await agent.get(`/auth/callback?code=c&state=${state}`).expect(400); // no reutilizable

  const forged = await begin();
  await forged.agent.get('/auth/callback?code=c&state=xyz').expect(400);

  roles = [];
  const noRole = await begin();
  await noRole.agent.get(`/auth/callback?code=c&state=${noRole.state}`).expect(403);
  await request(target).post('/auth/demo').type('form').send({ userId: 'demo-ana' }).expect(403);
});
