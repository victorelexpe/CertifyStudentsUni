import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { SignedXml } from 'xml-crypto';
import { fakeMoodle, type FakeCourse } from '../scripts/fakeMoodle.ts';
import { loadConfig } from '../src/config.ts';
import { build } from '../src/container.ts';
import { Activity, Certificate, Course, Enrollment, Invitation, Login, Staff, Student } from '../src/models/index.ts';
import { tasksDone } from '../src/services/moodle.ts';
import { readMetadata } from '../src/services/saml.ts';
import { accepted, courseWithStudent, denied, login, Person, refused, shared } from './helpers.ts';

const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'certify-'));
after(() => fs.rmSync(folder, { recursive: true }));
const file = (name: string) => path.join(folder, name);

/** Clave y certificado de usar y tirar. */
function pair(name: string) {
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', `/CN=${name}`,
    '-keyout', file(`${name}.key`), '-out', file(`${name}.crt`)], { stdio: 'ignore' });
  return { key: fs.readFileSync(file(`${name}.key`), 'utf8'), certificate: fs.readFileSync(file(`${name}.crt`), 'utf8').replace(/-----.*?-----|\s/g, '') };
}
const IDP = 'https://idp.example.com/saml';
const ACS = 'http://localhost:3001/auth/saml';
const ENTITY = `${ACS}/metadata`;
const idp = pair('idp');
const stranger = pair('otro');
pair('sp');
const metadata = (certificate: string) => `<EntityDescriptor xmlns="urn:oasis:names:tc:SAML:2.0:metadata" entityID="${IDP}">
  <IDPSSODescriptor protocolSupportEnumeration="urn:oasis:names:tc:SAML:2.0:protocol">
    <KeyDescriptor use="signing"><KeyInfo xmlns="http://www.w3.org/2000/09/xmldsig#"><X509Data><X509Certificate>${certificate}</X509Certificate></X509Data></KeyInfo></KeyDescriptor>
    <SingleSignOnService Binding="urn:oasis:names:tc:SAML:2.0:bindings:HTTP-POST" Location="${IDP}/post"/>
    <SingleSignOnService Binding="urn:oasis:names:tc:SAML:2.0:bindings:HTTP-Redirect" Location="${IDP}/redirect"/>
  </IDPSSODescriptor></EntityDescriptor>`;
fs.writeFileSync(file('idp.xml'), metadata(idp.certificate));

const NAMES: Record<string, string> = {
  eppn: 'urn:oid:1.3.6.1.4.1.5923.1.1.1.6', mail: 'urn:oid:0.9.2342.19200300.100.1.3', given: 'urn:oid:2.5.4.42', sn: 'urn:oid:2.5.4.4',
  affiliation: 'urn:oid:1.3.6.1.4.1.5923.1.1.1.1',
};
type Attributes = Record<string, string | string[]>;
const ANA: Attributes = { eppn: 'ana@upm.example', mail: 'Ana@example.com', given: 'Ana', sn: 'García López', affiliation: ['member', 'student'] };

interface Options { key?: string; audience?: string; minutes?: number; issuer?: string; sign?: 'Assertion' | 'Response' | 'nada' }
/** Respuesta firmada, como la que daría el servidor de identidad. */
function respond(requestId: string, attributes: Attributes, { key = idp.key, audience = ENTITY, minutes = 5, issuer = IDP, sign = 'Assertion' }: Options = {}) {
  const at = (offset: number) => new Date(Date.now() + offset * 60_000).toISOString();
  const statements = Object.entries(attributes).map(([name, values]) => `<saml:Attribute Name="${NAMES[name]}">${
    [values].flat().map((value) => `<saml:AttributeValue>${value}</saml:AttributeValue>`).join('')}</saml:Attribute>`).join('');
  const xml = `<samlp:Response xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol" xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion" ID="_r1" Version="2.0" IssueInstant="${at(0)}" Destination="${ACS}" InResponseTo="${requestId}"><saml:Issuer>${issuer}</saml:Issuer><samlp:Status><samlp:StatusCode Value="urn:oasis:names:tc:SAML:2.0:status:Success"/></samlp:Status><saml:Assertion ID="_a1" Version="2.0" IssueInstant="${at(0)}"><saml:Issuer>${issuer}</saml:Issuer><saml:Subject><saml:NameID Format="urn:oasis:names:tc:SAML:2.0:nameid-format:transient">x</saml:NameID><saml:SubjectConfirmation Method="urn:oasis:names:tc:SAML:2.0:cm:bearer"><saml:SubjectConfirmationData InResponseTo="${requestId}" NotOnOrAfter="${at(minutes)}" Recipient="${ACS}"/></saml:SubjectConfirmation></saml:Subject><saml:Conditions NotBefore="${at(minutes - 10)}" NotOnOrAfter="${at(minutes)}"><saml:AudienceRestriction><saml:Audience>${audience}</saml:Audience></saml:AudienceRestriction></saml:Conditions><saml:AuthnStatement AuthnInstant="${at(0)}"><saml:AuthnContext><saml:AuthnContextClassRef>x</saml:AuthnContextClassRef></saml:AuthnContext></saml:AuthnStatement><saml:AttributeStatement>${statements}</saml:AttributeStatement></saml:Assertion></samlp:Response>`;
  if (sign === 'nada') return xml;
  const xpath = `//*[local-name(.)='${sign}']`;
  const signer = new SignedXml({
    privateKey: key, signatureAlgorithm: 'http://www.w3.org/2001/04/xmldsig-more#rsa-sha256', canonicalizationAlgorithm: 'http://www.w3.org/2001/10/xml-exc-c14n#',
  });
  signer.addReference({
    xpath, digestAlgorithm: 'http://www.w3.org/2001/04/xmlenc#sha256',
    transforms: ['http://www.w3.org/2000/09/xmldsig#enveloped-signature', 'http://www.w3.org/2001/10/xml-exc-c14n#'],
  });
  signer.computeSignature(xml, { location: { reference: `${xpath}/*[local-name(.)='Issuer']`, action: 'after' } });
  return signer.getSignedXml();
}

/** Cambia la configuración mientras dura una prueba. */
function configured(t: { after: (work: () => void) => void }, env: Record<string, string>) {
  const demo = shared.certify;
  t.after(() => { shared.certify = demo; });
  shared.certify = build(loadConfig({ MONGODB_URI: 'x', LEDGER_MODE: 'local', AUTH_MODE: 'demo', ...env }), demo.ledger);
}
const saml = { AUTH_MODE: 'saml', SAML_IDP_METADATA_FILE: file('idp.xml'), CREDENTIAL_KEY_FILE: '' };

async function begin() {
  const person = new Person();
  const { headers } = await person.get('/auth/login').expect(307);
  const url = new URL(headers.location);
  const request = inflateRawSync(Buffer.from(url.searchParams.get('SAMLRequest')!, 'base64')).toString();
  return { person, url, request, requestId: /ID="([^"]+)"/.exec(request)![1] };
}
const send = (person: Person, xml: string) => person.agent.post('/auth/saml').type('form').send({ SAMLResponse: Buffer.from(xml).toString('base64') });

async function enter(attributes: Attributes, options?: Options) {
  const started = await begin();
  await send(started.person, respond(started.requestId, attributes, options)).expect(303).expect('Location', '/auth/saml/complete');
  await started.person.get('/auth/saml/complete').expect(307).expect('Location', '/');
  return started;
}

test('se entra con la cuenta de la universidad y llega el nombre confirmado', async (t) => {
  configured(t, saml);
  const { person, url, request } = await enter(ANA);
  assert.equal(`${url.origin}${url.pathname}`, `${IDP}/redirect`);
  assert.doesNotMatch(request, /RequestedAuthnContext/); // la universidad puede pedir doble factor
  assert.match(await person.page('/student'), /Ana García López/);
  const student = (await Student.findOne().lean())!;
  assert.deepEqual([student.email, student.displayName, student.nameConfirmed], ['ana@example.com', 'Ana García López', true]);
  assert.match(student._id, /^[0-9a-f]{64}$/); // no revela quién es
  await enter({ ...ANA, eppn: 'ANA@upm.example', mail: 'nuevo@example.com' }, { sign: 'Response' });
  assert.deepEqual(await Student.distinct('email'), ['nuevo@example.com']); // la misma persona aunque cambie de correo
  assert.equal(await Login.countDocuments(), 0);
});

test('rechaza respuestas falsas, caducadas, ajenas o repetidas', async (t) => {
  configured(t, saml);
  t.mock.method(console, 'error', () => {});
  const refusedWith = async (build: (requestId: string) => string) => {
    const { person, requestId } = await begin();
    await send(person, build(requestId)).expect(303).expect('Location', '/');
    assert.match((await person.get('/')).text, /No se ha podido completar el inicio de sesión/);
    await person.get('/student').expect(307);
  };
  await refusedWith((id) => respond(id, ANA, { sign: 'nada' }));
  await refusedWith((id) => respond(id, ANA, { key: stranger.key }));
  await refusedWith((id) => respond(id, ANA).replace('García', 'Gómez'));
  await refusedWith((id) => respond(id, ANA, { audience: 'https://otra.example.com' }));
  await refusedWith((id) => respond(id, ANA, { issuer: 'https://otro.example.com' }));
  await refusedWith((id) => respond(id, ANA, { minutes: -2 }));
  await refusedWith(() => respond('_inventada', ANA));
  await refusedWith(() => 'esto no es XML');

  const { person, requestId } = await begin();
  const answer = respond(requestId, ANA);
  await send(person, answer).expect('Location', '/auth/saml/complete');
  await send(person, answer).expect('Location', '/');
  assert.equal(await Student.countDocuments(), 0);
});

test('nadie puede meter a otra persona en su propia cuenta', async (t) => {
  configured(t, saml);
  const attacker = await begin();
  const victim = new Person();
  await send(victim, respond(attacker.requestId, ANA)).expect('Location', '/auth/saml/complete');
  await victim.get('/auth/saml/complete').expect(307);
  await victim.get('/student').expect(307); // sigue sin sesión
  const other = await begin(); // ni aunque la víctima esté entrando a la vez
  await other.person.get('/auth/saml/complete').expect(307);
  await other.person.get('/student').expect(307);
});

test('el rol sale de la vinculación con la universidad', async (t) => {
  configured(t, saml);
  const role = async (affiliation: string | string[], mail = 'x@example.com') => {
    const { person } = await enter({ ...ANA, eppn: mail, mail, affiliation });
    const [student, professor] = [await person.get('/student'), await person.get('/professor')].map(({ status }) => status === 200);
    return student ? 'alumno' : professor ? 'profesor' : 'nadie';
  };
  assert.equal(await role('student@upm.example'), 'alumno');
  assert.equal(await role(['faculty', 'member']), 'profesor');
  assert.equal(await role('affiliate'), 'nadie');
  assert.equal(await role(['student', 'employee']), 'alumno');
  assert.equal(await role(['student', 'employee'], 'carmen.ruiz@example.com'), 'profesor');
  assert.ok((await Staff.findOne({ email: 'carmen.ruiz@example.com' }).lean())!.userId); // y queda unida a su escuela

  const { person, requestId } = await begin();
  await send(person, respond(requestId, { ...ANA, mail: [] })).expect('Location', '/');
  assert.match((await person.get('/')).text, /Avisa a su servicio informático/);
});

test('publica sus metadatos y firma las peticiones si tiene clave', async (t) => {
  configured(t, { ...saml, SAML_KEY_FILE: file('sp.key'), SAML_CERT_FILE: file('sp.crt') });
  const { text } = await new Person().get('/auth/saml/metadata').buffer(true).expect(200);
  for (const part of [`entityID="${ENTITY}"`, `Location="${ACS}"`, 'use="signing"', 'use="encryption"', 'xmlenc#rsa-oaep-mgf1p', NAMES.affiliation]) assert.ok(text.includes(part), part);
  assert.doesNotMatch(text, /PRIVATE/);
  assert.ok((await begin()).url.searchParams.get('Signature'));
  assert.throws(() => readMetadata('<a/>'), /único servidor/);
  assert.throws(() => readMetadata(metadata('').replace(/<KeyDescriptor.*<\/KeyDescriptor>/s, '')), /certificado/);
  assert.throws(() => loadConfig({ MONGODB_URI: 'x', LEDGER_MODE: 'local', AUTH_MODE: 'saml' }), /SAML_IDP_METADATA_FILE/);
  assert.throws(() => loadConfig({ MONGODB_URI: 'x', LEDGER_MODE: 'local', AUTH_MODE: 'demo', MOODLE_URL: 'x' }), /MOODLE_TOKEN/);
});

test('fuera de ese modo, las direcciones de acceso no existen', async () => {
  const person = new Person();
  for (const url of ['/auth/login', '/auth/saml/complete', '/auth/saml/metadata']) await person.get(url).expect(404);
  await person.agent.post('/auth/saml').type('form').send({ SAMLResponse: 'x' }).expect(404);
});

/* Moodle */

const CARMEN = { email: 'carmen.ruiz@example.com', firstname: 'Carmen', lastname: 'Ruiz' };
const moodleCourses = (): FakeCourse[] => [
  { id: 7, fullname: 'Redes en Moodle', criteria: 4, users: [
    { ...CARMEN, role: 'editingteacher' },
    { email: 'ANA.garcia@example.com', firstname: 'Ana', lastname: 'García López', role: 'student', done: 4 },
    { email: 'luis.martin@example.com', firstname: 'Luis', lastname: 'Martín', role: 'student', done: 3 },
  ] },
  { id: 8, fullname: 'Donde Carmen estudia', criteria: 1, users: [{ ...CARMEN, role: 'student' }] },
  { id: 9, fullname: 'Sin finalización', criteria: 0, users: [
    { ...CARMEN, role: 'editingteacher' }, { email: 'a@example.com', firstname: 'A', lastname: 'B', role: 'student' }] },
  { id: 10, fullname: 'De otra persona', criteria: 1, users: [{ email: 'z@example.com', firstname: 'Z', lastname: 'Z', role: 'editingteacher' }] },
];
async function withMoodle(t: { after: (work: () => void) => void }, courses = moodleCourses()) {
  const moodle = await fakeMoodle(courses);
  t.after(moodle.close);
  configured(t, { MOODLE_URL: moodle.url, MOODLE_TOKEN: 'demo' });
  return moodle;
}

test('trae de Moodle alumnos y avance, solo al confirmarlo', async (t) => {
  await withMoodle(t);
  const { professor, base, courseId } = await courseWithStudent(2);
  const sync = (values = {}) => professor.call('syncMoodle', { courseId, moodleId: 7, ...values });
  assert.match(await professor.page(`${base}/moodle`), /Redes en Moodle/);
  assert.match((await professor.submit(`${base}/moodle`, 'Ver qué cambiaría', { moodleId: 7 })).text, /2 cambios[\s\S]*de 0 a 2 de 2 tareas/);
  assert.equal((await Enrollment.findOne().lean())!.completedTasks, 0);
  assert.equal(await Invitation.countDocuments(), 0);

  accepted(await sync({ step: 'confirm' }), base);
  assert.match(await professor.page(base), /Pendientes de entrar por primera vez: 1\. Avances actualizados: 1/);
  assert.equal((await Enrollment.findOne().lean())!.completedTasks, 2);
  assert.equal((await Student.findById('demo-ana').lean())!.displayName, 'Ana García López');
  assert.equal((await Course.findOne().lean())!.moodle!.name, 'Redes en Moodle');
  assert.match(await professor.page(`${base}/activity`), /traídos de Moodle/);

  await login('demo-luis'); // al entrar conserva lo que llevaba hecho
  assert.equal((await Enrollment.findOne({ studentId: 'demo-luis' }).lean())!.completedTasks, 1);
  assert.ok(await Activity.exists({ action: 'progress', studentId: 'demo-luis', to: 1 }));
  assert.match((await sync()).text, /0 cambios/);
});

test('lo que llega de Moodle no baja el avance ni toca lo ya certificado', async (t) => {
  const courses = moodleCourses();
  await withMoodle(t, courses);
  const { professor, courseId, progress, issue } = await courseWithStudent(2);
  const sync = () => professor.call('syncMoodle', { courseId, moodleId: 7, step: 'confirm' });
  courses[0].users[1].done = 0;
  await progress(1);
  accepted(await sync());
  assert.equal((await Enrollment.findOne({ studentId: 'demo-ana' }).lean())!.completedTasks, 1);
  await progress(0, 1);
  await progress(2, 0);
  accepted(await issue('Ana García López'));
  courses[0].users[1].done = 4;
  accepted(await sync());
  assert.deepEqual([await Certificate.countDocuments(), (await Enrollment.findOne().lean())!.completedTasks], [1, 2]);
});

test('nadie ve en Moodle los alumnos de otros', async (t) => {
  await withMoodle(t);
  const { professor, student, base, courseId } = await courseWithStudent(2);
  const page = await professor.page(`${base}/moodle`);
  assert.doesNotMatch(page, /De otra persona/);
  for (const moodleId of [8, 10, 999]) refused(await professor.call('syncMoodle', { courseId, moodleId }), /No eres profesor de ese curso/);
  for (const moodleId of ['', 'x', -1, 1.5]) refused(await professor.call('syncMoodle', { courseId, moodleId }), /Elige un curso/);
  refused(await professor.call('syncMoodle', { courseId, moodleId: 9 }), /finalización del curso/);
  denied(await student.call('syncMoodle', { courseId, moodleId: 7 }));
  denied(await (await login('demo-profesor')).call('syncMoodle', { courseId, moodleId: 7 }));
});

test('si Moodle falla, se explica; si no está conectado, no aparece', async (t) => {
  const { professor, base, courseId } = await courseWithStudent(2);
  assert.doesNotMatch(await professor.page(base), /Traer de Moodle/);
  await professor.get(`${base}/moodle`).expect(404);
  refused(await professor.call('syncMoodle', { courseId, moodleId: 7 }), /no está conectado/);
  const moodle = await withMoodle(t);
  const log = t.mock.method(console, 'error', () => {});
  moodle.close();
  assert.match(await professor.page(`${base}/moodle`), /Moodle no responde/);
  refused(await professor.call('syncMoodle', { courseId, moodleId: 7 }), /Moodle no responde/);
  assert.doesNotMatch(JSON.stringify(log.mock.calls.map(({ arguments: parts }) => parts)), /demo/); // el token no se escribe
});

test('solo quien Moodle da por terminado llega al total de tareas', () => {
  assert.equal(tasksDone({ finished: true, share: 0.5 }, 4), 4);
  assert.equal(tasksDone({ finished: false, share: 1 }, 4), 3);
  assert.equal(tasksDone({ finished: false, share: 0.5 }, 5), 2);
  assert.equal(tasksDone({ finished: false, share: 1 }, 1), 0);
});
