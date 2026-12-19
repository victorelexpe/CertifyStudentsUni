import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createPublicKey, verify } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { Activity, Enrollment, Invitation, Student } from '../src/models/index.ts';
import { readRoster } from '../src/services/roster.ts';
import { translate } from '../src/i18n/index.ts';
import { en } from '../src/i18n/en.ts';
import { guide, splitLabels, type Text } from '../src/guide.ts';
import { accepted, asText, courseWithStudent, denied, login, Person, refused, root, visit } from './helpers.ts';

/** Comprueba la firma como lo haría un tercero: con la clave pública que indica la credencial. */
async function readJwt(jwt: string) {
  const [header, payload, signature] = jwt.split('.');
  const decode = (part: string) => JSON.parse(Buffer.from(part, 'base64url').toString());
  const { alg, kid } = decode(header);
  assert.equal(alg, 'RS256');
  const { body: jwk } = await visit(new URL(kid).pathname).expect(200);
  assert.equal(jwk.d, undefined); // nunca se publica la parte privada
  const key = createPublicKey({ key: jwk, format: 'jwk' });
  assert.ok(verify('sha256', Buffer.from(`${header}.${payload}`), key, Buffer.from(signature, 'base64url')));
  return decode(payload);
}

async function isRevoked({ credentialStatus }: { credentialStatus: { statusListCredential: string; statusListIndex: string } }) {
  const { body } = await visit(new URL(credentialStatus.statusListCredential).pathname).buffer(true).parse(asText);
  const { credentialSubject } = await readJwt(body);
  const bits = gunzipSync(Buffer.from(credentialSubject.encodedList.slice(1), 'base64url'));
  assert.equal(bits.length, 16_384);
  const index = Number(credentialStatus.statusListIndex);
  return Boolean(bits[index >> 3] & (0x80 >> (index & 7)));
}

test('credencial digital firmada, con revocación que sobrevive al borrado de la cuenta', async () => {
  const { student, revoke, certify } = await courseWithStudent(1);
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
  assert.equal(credential.nbf, Math.floor(issuedAt.getTime() / 1000));
  await visit(new URL(credential.issuer.id).pathname).expect(200);
  assert.equal(await isRevoked(credential), false);

  await (await login('demo-luis')).get(url).expect(404);
  await visit(url).expect(307);
  accepted(await revoke(_id));
  await student.get(url).expect(409);
  assert.equal(await isRevoked(credential), true);
  accepted(await student.call('deleteAccount', { certificates: 'delete' }));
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
  const { professor, course, courseId, base } = await courseWithStudent(1);
  const load = (person: Person, csv: string, step?: string) => person.call('importStudents', { courseId, csv, step });
  await login('demo-profesor'); // un profesor no es alumno: no se le matricula
  const csv = 'Nombre;Apellidos;Correo\nAna;García;ana.garcia@example.com\nLuis;Martín Peña;LUIS.martin@example.com\nEva;Ruiz;mal';
  const preview = await professor.submit(`${base}/import`, 'Revisar la lista', { csv });
  assert.match(preview.text, /Ya está matriculado/);
  assert.match(preview.text, /Se matriculará al entrar por primera vez/);
  assert.match(preview.text, /Correo no válido/);
  assert.equal(await Invitation.countDocuments(), 0); // revisar no cambia nada
  assert.match((await load(professor, csv, 'edit')).text, /Luis;Martín Peña;LUIS/);
  refused(await load(professor, ''), /lista está vacía/);

  for (let i = 0; i < 2; i += 1) accepted(await load(professor, csv, 'confirm'));
  assert.equal(await Invitation.countDocuments(), 1);
  assert.match(await professor.page(base), /1 alumno importado aún no ha entrado/);

  await login('demo-luis');
  assert.equal(await Invitation.countDocuments(), 0);
  assert.ok(await Enrollment.exists({ studentId: 'demo-luis', courseId: course._id }));
  assert.equal((await Student.findById('demo-luis').lean())!.displayName, 'Luis Martín Peña');
  assert.equal((await Student.findById('demo-ana').lean())!.displayName, 'Ana García');

  accepted(await load(professor, 'Eva,eva@example.com', 'confirm'));
  const invitationId = String((await Invitation.findOne().lean())!._id);
  const other = await login('demo-profesor');
  denied(await load(other, csv, 'confirm'));
  denied(await other.call('removeInvitation', { courseId, invitationId }));
  accepted(await professor.submit(`${base}/import`, 'Quitar'));
  assert.equal(await Invitation.countDocuments(), 0);
});

test('el historial cuenta lo ocurrido y olvida a quien borra su cuenta', async () => {
  const { professor, student, base, progress, revoke, certify } = await courseWithStudent(2);
  await progress(1);
  await progress(0, 1);
  const { _id } = await certify();
  accepted(await revoke(_id, 'Nombre incorrecto'));
  const actions = (await Activity.find().sort('at _id').lean()).map(({ action }) => action);
  assert.deepEqual(actions, ['created', 'enrolled', 'progress', 'progress', 'progress', 'issued', 'revoked']);
  const page = await professor.page(`${base}/activity`);
  for (const text of ['Curso creado', 'El propio alumno', 'De 1 a 0 tareas', 'Certificado revocado', 'Nombre incorrecto', 'Ana García']) {
    assert.ok(page.includes(text), text);
  }
  await (await login('demo-profesor')).get(`${base}/activity`).expect(404);
  accepted(await student.call('deleteAccount', { certificates: 'delete' }));
  const after = /<tbody>.*<\/tbody>/s.exec(await professor.page(`${base}/activity`))![0]; // sin el aviso de la revocación
  assert.doesNotMatch(after, /Ana García|demo-ana/);
  assert.match(after, /Cuenta borrada/);
  assert.equal(await Activity.countDocuments({ studentId: 'demo-ana' }), 0);
});

test('elige el idioma del navegador y recuerda el que se pida', async () => {
  const { agent } = new Person();
  assert.match((await agent.get('/').set('Accept-Language', 'es-ES')).text, /que cualquiera puede comprobar/);
  const english = await agent.get('/').set('Accept-Language', 'en-GB,es;q=0.5');
  assert.match(english.text, /<html lang="en">[\s\S]*anyone can verify/);
  const changed = await agent.get('/verify/abc?x=1&lang=es').expect(307);
  assert.match(changed.headers.location, /^(?:http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?)?\/verify\/abc\?x=1$/);
  assert.match((await agent.get('/').set('Accept-Language', 'en')).text, /que cualquiera puede comprobar/);
  const { headers } = await visit('//example.com/?lang=en');
  assert.doesNotMatch(headers.location || '', /^(?:https?:)?\/\/example/); // no redirige a otro sitio
  const broken = await visit('/nada').set('Accept-Language', 'en').expect(404);
  assert.match(broken.text, /Page not found/);
});

test('certificado y avisos en inglés', async () => {
  const { professor, student, base, certify } = await courseWithStudent(1);
  const { _id } = await certify();
  await Promise.all([professor, student].map((person) => person.get('/?lang=en')));
  assert.match(await professor.page(base), /1 student/);
  refused(await professor.call('createCourse', { name: '', school: 'x' }), /do not belong|not part/i);
  refused(await student.call('saveName', { displayName: '' }), /required field\./);
  await student.get(`/certificates/${_id}/pdf`).expect(200).expect('Content-Language', 'en');
  for (const url of ['/student', '/student/certificates']) assert.match(await student.page(url), /certificate/i);
});

test('todo lo que se muestra está traducido al inglés', () => {
  const source = fs.readdirSync(path.join(root, 'src'), { recursive: true, encoding: 'utf8' })
    .filter((file) => /\.tsx?$/.test(file) && !file.endsWith('en.ts') && file !== 'guide.ts')
    .map((file) => fs.readFileSync(path.join(root, 'src', file), 'utf8')).join('\n');
  const used = new Set<string>();
  for (const pattern of [
    /\b(?:t|titled|flash)\(\s*'([^']+)'/g,
    /\bt\([^)']*(?:'[^']*'[^)']*)?\? '([^']+)' : /g, // t(condición ? 'uno' : …)
    /AppError\(\d+, '([^']+)'/g,
    /plural\(.*?, '([^']+)', '([^']+)'\)/g,
    /(?:heading|detail|label|problem|missing): '([^']+)'/g,
    /(?:heading|detail)="([^"]+)"/g,
    /text\([^\n]*?, '([^']+)', \d+\)/g,
    /^ {2}(?:created|edited|assigned|imported|enrolled|left|progress|issued|revoked|proposed|approved|rejected|program\w+|ready|invite|waiting): '([^']+)'/gm,
  ]) for (const [, ...keys] of source.matchAll(pattern)) keys.filter(Boolean).forEach((key) => used.add(key));
  used.delete('{summary}');
  const missing = [...used].filter((key) => !Object.hasOwn(en, key));
  assert.ok(used.size > 200, String(used.size));
  assert.deepEqual(missing, []);
  const marks = (text: string) => (text.match(/\{\w+\}/g) || []).sort();
  for (const [es, english] of Object.entries(en)) assert.deepEqual(marks(english), marks(es), es);
  assert.deepEqual(Object.keys(en).filter((key) => !source.includes(key)), []); // sin traducciones huérfanas
  assert.equal(translate('en', '{label}: campo obligatorio.', { label: 'Nombre' }), 'Name: required field.');
});

test('la guía nombra los botones como la interfaz y se lee en los dos idiomas', async () => {
  const texts = guide.flatMap(({ title, intro, topics }) => [title, intro, ...topics.flatMap((topic) => [
    topic.title, topic.intro, ...topic.steps ?? [], ...topic.notes ?? [], ...(topic.meanings ?? []).map(({ text }) => text),
  ])]).filter((text): text is Text => Boolean(text));
  const labelsIn = (text: string) => splitLabels(text).filter((_, index) => index % 2);
  // El test anterior asegura que cada clave de "en" se usa en alguna pantalla.
  const labels = [...texts.flatMap(({ es }) => labelsIn(es)), ...guide.flatMap(({ topics }) => topics.flatMap(({ meanings }) => (meanings ?? []).map(({ label }) => label)))];
  assert.ok(labels.length > 50, String(labels.length));
  assert.deepEqual(labels.filter((label) => !Object.hasOwn(en, label)), []);
  for (const { es, en: english } of texts) assert.deepEqual(labelsIn(english).sort(), labelsIn(es).sort(), es);

  const [spanish, translated] = await Promise.all(['es', 'en'].map(async (lang) => (await visit('/guide').set('Accept-Language', lang).expect(200)).text));
  assert.match(spanish, /<b>Revisar y emitir<\/b>/);
  assert.match(translated, /<b>Review and issue<\/b>/);
  for (const html of [spanish, translated]) assert.doesNotMatch(/<main[\s\S]*<\/main>/.exec(html)![0], /\[\[|>undefined</);
  const home = (await visit('/').expect(200)).text;
  const anchors = [...home.matchAll(/href="\/guide#(\w+)"/g)].map(([, id]) => id);
  assert.equal(anchors.length, 5);
  for (const id of anchors) assert.ok(spanish.includes(`id="${id}"`), id);
});
