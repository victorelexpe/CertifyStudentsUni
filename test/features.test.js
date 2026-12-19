'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createPublicKey, verify } = require('node:crypto');
const { gunzipSync } = require('node:zlib');
const request = require('supertest');
const Enrollment = require('../src/models/enrollment');
const Student = require('../src/models/student');
const Invitation = require('../src/models/invitation');
const Activity = require('../src/models/activity');
const { readRoster } = require('../src/services/roster');
const { translate } = require('../src/i18n');
const en = require('../src/i18n/en');
const { context, login, courseWithStudent } = require('./helpers');

/** Comprueba la firma como lo haría un tercero: con la clave pública que indica la credencial. */
async function readJwt(jwt) {
  const [header, payload, signature] = jwt.split('.');
  const decode = (part) => JSON.parse(Buffer.from(part, 'base64url'));
  const { alg, kid } = decode(header);
  assert.equal(alg, 'RS256');
  const { body: jwk } = await request(context.app).get(new URL(kid).pathname).expect(200);
  assert.equal(jwk.d, undefined); // nunca se publica la parte privada
  const key = createPublicKey({ key: jwk, format: 'jwk' });
  assert.ok(verify('sha256', Buffer.from(`${header}.${payload}`), key, Buffer.from(signature, 'base64url')));
  return decode(payload);
}

async function isRevoked({ credentialStatus }) {
  const { text } = await request(context.app).get(new URL(credentialStatus.statusListCredential).pathname).buffer(true)
    .parse((res, done) => { let data = ''; res.on('data', (c) => { data += c; }); res.on('end', () => { res.text = data; done(null, data); }); });
  const { credentialSubject } = await readJwt(text);
  const bits = gunzipSync(Buffer.from(credentialSubject.encodedList.slice(1), 'base64url'));
  assert.equal(bits.length, 16_384);
  const index = Number(credentialStatus.statusListIndex);
  return Boolean(bits[index >> 3] & (0x80 >> (index & 7)));
}

test('credencial digital firmada, con revocación que sobrevive al borrado de la cuenta', async () => {
  const { professor, student, base, certify } = await courseWithStudent(1);
  const { _id, issuedAt } = await certify();
  const url = `/certificates/${_id}/credential`;
  const credential = await readJwt((await student.get(url).expect(200)).text);
  assert.deepEqual(credential.type, ['VerifiableCredential', 'OpenBadgeCredential']);
  assert.equal(credential.credentialSubject.identifier[0].identityHash, 'Ana García');
  assert.equal(credential.credentialSubject.achievement.name, 'Redes');
  assert.equal(credential.jti, credential.id);
  assert.equal(credential.iss, credential.issuer.id);
  assert.equal(credential.sub, credential.credentialSubject.id);
  assert.equal(credential.nbf * 1000, Date.parse(credential.validFrom));
  assert.equal(credential.nbf, Math.floor(issuedAt / 1000));
  await request(context.app).get(new URL(credential.issuer.id).pathname).expect(200);
  assert.equal(await isRevoked(credential), false);

  await (await login('demo-luis')).get(url).expect(404);
  await request(context.app).get(url).expect(302);
  await professor.post(`${base}/certificates/${_id}/revoke`, { reason: 'Error' }).expect(302);
  await student.get(url).expect(409);
  assert.equal(await isRevoked(credential), true);
  await student.post('/student/delete').expect(302);
  assert.equal(await isRevoked(credential), true);
});

test('las descargas simultáneas no comparten posición de revocación', async () => {
  const { student, certify } = await courseWithStudent(1);
  const { _id } = await certify();
  const all = await Promise.all(Array.from({ length: 5 }, () => student.get(`/certificates/${_id}/credential`).expect(200)));
  const indexes = await Promise.all(all.map(async ({ text }) => (await readJwt(text)).credentialStatus.statusListIndex));
  assert.deepEqual([...new Set(indexes)], ['0']);
});

test('el archivo de Europass solo lo descarga el profesor', async () => {
  const { professor, student, certify } = await courseWithStudent(1);
  const { _id } = await certify();
  const { body } = await professor.get(`/certificates/${_id}/europass`).expect(200);
  assert.ok(body.credential.type.includes('EuropeanDigitalCredential'));
  assert.equal(body.credential.credentialSubject.fullName.es, 'Ana García');
  await student.get(`/certificates/${_id}/europass`).expect(404);
});

test('lee listas de Moodle, de Excel y sin títulos', () => {
  const ana = { email: 'ana@example.com', name: 'Ana García López' };
  for (const csv of [
    '\uFEFF"Nombre","Apellido(s)","Dirección de correo"\r\n"Ana","García López","Ana@Example.com"\r\n',
    'Apellidos;Nombre;DNI;Correo electrónico\nGarcía López;Ana;1;ana@example.com',
    'First name\tLast name\tEmail address\nAna\tGarcía López\tana@example.com',
    'Nombre y apellidos,Correo\nAna García López,ana@example.com',
    'Ana García López,ana@example.com',
  ]) assert.deepEqual(readRoster(csv), [ana], csv);
  const problems = readRoster('Nombre,Correo\nAna,mal\nAna,a@example.com\nEva,A@example.com\n<b>,b@example.com\n,c@example.com')
    .map(({ problem }) => problem);
  assert.deepEqual(problems, ['Correo no válido', undefined, 'Correo repetido', 'Nombre no válido', 'Nombre no válido']);
  assert.equal(readRoster('Nombre,Correo\n"O\'Neill, ""Ana""",x@example.com')[0].problem, 'Nombre no válido');
  for (const bad of ['', undefined, 'Nombre,Correo', 'Nombre,Teléfono\nAna,600', 'Correo\na@example.com']) {
    assert.throws(() => readRoster(bad), { status: 400 });
  }
  assert.throws(() => readRoster(Array.from({ length: 501 }, (_, i) => `Ana,a${i}@example.com`).join('\n')), { status: 400 });
});

test('importar alumnos: revisar, confirmar y matricular al entrar', async () => {
  const { professor, course, base } = await courseWithStudent(1);
  await login('demo-profesor'); // un profesor no es alumno: no se le matricula
  const csv = 'Nombre;Apellidos;Correo\nAna;García;ana.garcia@example.com\nLuis;Martín Peña;LUIS.martin@example.com\nEva;Ruiz;mal';
  const preview = await professor.post(`${base}/import`, { csv }).expect(200);
  assert.match(preview.text, /Ya está matriculado/);
  assert.match(preview.text, /Se matriculará al entrar por primera vez/);
  assert.match(preview.text, /Correo no válido/);
  assert.equal(await Invitation.countDocuments(), 0); // revisar no cambia nada
  assert.match((await professor.post(`${base}/import`, { csv, edit: 1 }).expect(200)).text, /Luis;Martín Peña;LUIS/);

  for (let i = 0; i < 2; i += 1) await professor.post(`${base}/import`, { csv, confirm: 1 }).expect(302);
  assert.equal(await Invitation.countDocuments(), 1);
  assert.match((await professor.get(base)).text, /1 alumno importado aún no ha entrado/);

  await login('demo-luis');
  assert.equal(await Invitation.countDocuments(), 0);
  assert.ok(await Enrollment.exists({ studentId: 'demo-luis', courseId: course._id }));
  assert.equal((await Student.findById('demo-luis')).displayName, 'Luis Martín Peña');
  assert.equal((await Student.findById('demo-ana')).displayName, 'Ana García');

  await professor.post(`${base}/import`, { csv: 'Eva,eva@example.com', confirm: 1 }).expect(302);
  const invitation = await Invitation.findOne();
  const other = await login('demo-profesor');
  await other.post(`${base}/import`, { csv, confirm: 1 }).expect(404);
  await other.post(`${base}/invitations/${invitation._id}/delete`).expect(404);
  await professor.post(`${base}/invitations/${invitation._id}/delete`).expect(302);
  assert.equal(await Invitation.countDocuments(), 0);
});

test('el historial cuenta lo ocurrido y olvida a quien borra su cuenta', async () => {
  const { professor, student, base, progress, certify } = await courseWithStudent(2);
  await progress(1);
  await progress(0, 1);
  const { _id } = await certify();
  await professor.post(`${base}/certificates/${_id}/revoke`, { reason: 'Nombre incorrecto' });
  const actions = (await Activity.find().sort('at _id').lean()).map(({ action }) => action);
  assert.deepEqual(actions, ['created', 'enrolled', 'progress', 'progress', 'progress', 'issued', 'revoked']);
  const page = (await professor.get(`${base}/activity`).expect(200)).text;
  for (const text of ['Curso creado', 'El propio alumno', 'De 1 a 0 tareas', 'Certificado revocado', 'Nombre incorrecto', 'Ana García']) {
    assert.ok(page.includes(text), text);
  }
  assert.doesNotMatch(page, />(?:false|undefined|null)</);
  await (await login('demo-profesor')).get(`${base}/activity`).expect(404);
  await student.post('/student/delete').expect(302);
  const after = (await professor.get(`${base}/activity`)).text;
  assert.doesNotMatch(after, /Ana García|demo-ana/);
  assert.match(after, /Cuenta borrada/);
  assert.equal(await Activity.countDocuments({ studentId: 'demo-ana' }), 0);
});

test('elige el idioma del navegador y recuerda el que se pida', async () => {
  const agent = request.agent(context.app);
  assert.match((await agent.get('/').set('Accept-Language', 'es-ES')).text, /Comprueba un certificado/);
  const english = await agent.get('/').set('Accept-Language', 'en-GB,es;q=0.5');
  assert.match(english.text, /<html lang="en">[\s\S]*Verify a certificate/);
  await agent.get('/verify/abc?x=1&lang=es').expect(302).expect('Location', '/verify/abc?x=1');
  assert.match((await agent.get('/').set('Accept-Language', 'en')).text, /Comprueba un certificado/);
  const { headers } = await request(context.app).get('//example.com/?lang=en');
  assert.doesNotMatch(headers.location || '', /^\/\//); // no redirige a otro sitio
  const broken = await request(context.app).get('/nada').set('Accept-Language', 'en').expect(404);
  assert.match(broken.text, /Page not found/);
});

test('certificado y avisos en inglés', async () => {
  const { professor, student, base, certify } = await courseWithStudent(1);
  const { _id } = await certify();
  const inEnglish = (agent) => agent.raw.get('/?lang=en');
  await Promise.all([inEnglish(professor), inEnglish(student)]);
  assert.match((await professor.get(base)).text, /1 student/);
  const failed = await professor.post('/professor/courses', { name: '' }).expect(400);
  assert.match(failed.text, /Name: required field\./);
  await student.get(`/certificates/${_id}/pdf`).expect(200).expect('Content-Language', 'en');
  for (const url of ['/student', '/student/certificates']) await student.get(url).expect(200);
});

test('todo lo que se muestra está traducido al inglés', () => {
  const root = path.join(__dirname, '..');
  const read = (dir, extension) => fs.readdirSync(path.join(root, dir), { recursive: true })
    .filter((file) => file.endsWith(extension)).map((file) => fs.readFileSync(path.join(root, dir, file), 'utf8')).join('\n');
  const views = read('views', '.handlebars');
  const code = read('src/routes', '.js') + read('src/services', '.js') + read('src/middleware', '.js')
    + fs.readFileSync(path.join(root, 'src/app.js')) + fs.readFileSync(path.join(root, 'src/validation.js'));
  const used = new Set();
  const collect = (text, pattern) => { for (const [, ...groups] of text.matchAll(pattern)) groups.filter(Boolean).forEach((key) => used.add(key)); };
  collect(views, /[{(]t "([^"]+)"/g);
  collect(views, /plural \S+ "([^"]+)" "([^"]+)"/g);
  collect(code, /AppError\(\d+, '([^']+)'/g);
  collect(code, /flash\(req, '([^']+)'/g);
  collect(code, /\bt\('([^']+)'/g);
  collect(code, /(?:title|heading|detail|problem|message): '([^']+)'/g);
  collect(code, /plural\(req\.lang, \w+, '([^']+)', '([^']+)'/g);
  collect(code, /text\((?:body|req\.body)\.\w+, '([^']+)'/g);
  collect(code, /^ {2}(?:created|edited|assigned|imported|enrolled|left|progress|issued|revoked|proposed|approved|rejected): '([^']+)'/gm);
  collect(code, /^ {2}program\w+: '([^']+)'/gm);
  used.delete('{summary}');
  assert.ok(used.size > 150);
  assert.deepEqual([...used].filter((key) => !Object.hasOwn(en, key)), []);
  const marks = (text) => (text.match(/\{\w+\}/g) || []).sort();
  for (const [es, english] of Object.entries(en)) assert.deepEqual(marks(english), marks(es), es);
  assert.equal(translate('en', '{label}: campo obligatorio.', { label: 'Nombre' }), 'Name: required field.');
});
