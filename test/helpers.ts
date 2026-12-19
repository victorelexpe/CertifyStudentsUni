import { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { JSDOM } from 'jsdom';
import mongoose from 'mongoose';
import next from 'next';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import type { build } from '../src/container.ts';
import { Approver, Certificate, Course, Enrollment, School, Staff } from '../src/models/index.ts';
import type { Certificate as CertificateDoc, School as SchoolDoc } from '../src/types.ts';

/*
 * Las pruebas usan la aplicación compilada (npm run build) con un servidor Next en este mismo proceso:
 * así recorren las páginas y acciones reales y pueden simular que el registro falla.
 */
export const root = path.join(import.meta.dirname, '..');
type Container = ReturnType<typeof build>;
export const shared = globalThis as typeof globalThis & { certify: Container };
export const context = {} as { server: http.Server; first: SchoolDoc; second: SchoolDoc };
export const ledger = () => shared.certify.ledger;

const actions: Record<string, { id: string; url: string }> = {};
let mongo: MongoMemoryServer;
let app: ReturnType<typeof next>;

before(async () => {
  mongo = await MongoMemoryServer.create();
  Object.assign(process.env, {
    MONGODB_URI: mongo.getUri('test'), AUTH_MODE: 'demo', LEDGER_MODE: 'local', PUBLIC_URL: 'http://localhost:3001',
    ISSUER_NAME: '', ISSUER_LEGAL_ID: '', CREDENTIAL_KEY_FILE: '', MOODLE_URL: '', MOODLE_TOKEN: '', SMTP_URL: '', MAIL_FROM: '',
  });
  app = next({ dev: false, dir: root });
  await app.prepare();
  context.server = http.createServer(app.getRequestHandler()).listen(0, '127.0.0.1');
  await visit('/verify').expect(200); // con la primera petición termina de arrancar
  shared.certify.notices.stop(); // cada prueba decide cuándo se envían
  const manifest = JSON.parse(fs.readFileSync(path.join(root, '.next/server/server-reference-manifest.json'), 'utf8'));
  for (const [id, { exportedName, workers }] of Object.entries<{ exportedName: string; workers: object }>(manifest.node)) {
    // Next solo acepta una acción en las páginas que la usan. Vale cualquiera de ellas, aunque no exista el curso "x".
    const page = Object.keys(workers).find((name) => !name.includes('_not-found')) ?? '';
    actions[exportedName] = { id, url: page.replace(/^app|\/page$|\/\([^)]*\)/g, '').replace(/\[\w+\]/g, 'x') || '/' };
  }
});
after(async () => {
  context.server?.closeAllConnections();
  context.server?.close();
  if (shared.certify) await app.close();
  await mongoose.disconnect();
  await mongo?.stop();
});
beforeEach(async () => {
  await Promise.all(Object.values(mongoose.models).map((model) => model.deleteMany({})));
  // Dos escuelas: Elena dirige la primera, donde están los dos profesores de la demo.
  const [first, second] = await School.create([
    { code: 'A', name: 'Escuela A', degrees: [{ name: 'Grado A1' }, { name: 'Grado A2' }] },
    { code: 'B', name: 'Escuela B', degrees: [{ name: 'Grado B1' }] },
  ] as never[], { ordered: true });
  Object.assign(context, { first: first.toObject(), second: second.toObject() });
  await Staff.create([
    { schoolId: first._id, email: 'elena.vega@example.com', name: 'Elena Vega', manager: true },
    { schoolId: first._id, email: 'carmen.ruiz@example.com', name: 'Carmen Ruiz' },
    { schoolId: first._id, email: 'javier.soto@example.com', name: 'Javier Soto' },
  ]);
  await Approver.create({ email: 'isabel.montes@example.com', name: 'Isabel Montes' });
});

type Values = Record<string, string | number | string[] | Buffer | undefined>;
export interface Outcome { status: number; location?: string; error?: string; text: string }
/** React separa los textos contiguos con comentarios, que no se ven. */
const clean = (html = '') => html.replaceAll('<!-- -->', '');

/** Lee como texto una respuesta de tipo poco habitual, que supertest no reconoce. */
export const asText: Parameters<request.Test['parse']>[0] = (response, done) => {
  const parts: Buffer[] = [];
  response.on('data', (part) => parts.push(Buffer.from(part)));
  response.on('end', () => done(null, Buffer.concat(parts).toString()));
};

/** Páginas públicas, sin sesión. */
export const visit = (url: string) => request(context.server).get(url);
export const verifyPage = async (id: string) => clean((await visit(`/verify/${id}`)).text);

/** Navegador simulado: conserva las cookies. */
export class Person {
  readonly agent = request.agent(context.server);

  get(url: string) { return this.agent.get(url); }

  /** Contenido de una página, que debe existir y no mostrar valores sin definir. */
  async page(url: string) {
    const { text } = await this.agent.get(url).expect(200);
    const html = clean(text);
    assert.doesNotMatch(html, />(?:false|undefined|null|NaN|\[object Object\])</, url);
    return html;
  }

  /** Envía una acción con el mismo formato que el navegador, se vea o no su formulario. */
  async call(action: string, values: Values = {}): Promise<Outcome> {
    assert.ok(actions[action], `No existe la acción ${action}`);
    const { id, url } = actions[action];
    const call = this.agent.post(url).set('Next-Action', id).set('Accept', 'text/x-component').buffer(true)
      .parse(asText);
    for (const [name, value] of Object.entries(values)) {
      for (const item of [value ?? []].flat()) {
        if (item instanceof Buffer) call.attach(`_1_${name}`, item, 'certificado.pdf');
        else call.field(`_1_${name}`, String(item));
      }
    }
    const { status, headers, body } = await call.field('0', '[{},"$K1"]');
    const error = /"error":("(?!\$)(?:[^"\\]|\\.)*")/.exec(body)?.[1];
    return { status, location: headers['x-action-redirect']?.split(';')[0], error: error && JSON.parse(error), text: body };
  }

  /** Rellena y envía un formulario que está en la página, como haría un navegador sin JavaScript. */
  async submit(url: string, button: string, values: Values = {}): Promise<Outcome> {
    const { window } = new JSDOM((await this.agent.get(url).expect(200)).text);
    const trigger = [...window.document.querySelectorAll('button')].find((item) => item.textContent.includes(button));
    assert.equal(trigger?.form?.method, 'post', `No hay un formulario con el botón "${button}" en ${url}`);
    const form = new window.FormData(trigger!.form!, trigger);
    const data: Values = Object.fromEntries([...form.keys()].map((name) => [name, form.getAll(name).map(String)]));
    const post = this.agent.post(url);
    for (const [name, value] of Object.entries({ ...data, ...values })) for (const item of [value ?? []].flat()) post.field(name, String(item));
    const { status, headers, text } = await post;
    return { status, location: headers.location, error: new JSDOM(text).window.document.querySelector('.fallo')?.textContent || undefined, text: clean(text) };
  }
}

export function accepted({ location, error, status }: Outcome, expected?: string) {
  assert.ok(location, `No se aceptó: ${status} ${error}`);
  if (expected) assert.equal(location, expected);
}
export function refused({ location, error }: Outcome, reason: RegExp) {
  assert.equal(location, undefined);
  assert.match(error ?? '', reason);
}
/** Sin permiso: la respuesta es la misma que si no existiera. */
export function denied({ status, location, error }: Outcome) {
  assert.deepEqual([status, location, error], [404, undefined, undefined]);
}

export async function login(userId: string) {
  const person = new Person();
  accepted(await person.call('enterDemo', { userId }), '/');
  return person;
}

export const courseForm = (extra: Values = {}) => ({
  name: 'Redes', description: 'Curso de redes', website: 'https://example.com', tasks: 2, school: String(context.first._id), ...extra,
});

export async function courseWithStudent(tasks = 2) {
  const professor = await login('demo-profesora');
  const student = await login('demo-ana');
  accepted(await professor.submit('/professor/courses/new', 'Crear curso', courseForm({ tasks })));
  const course = (await Course.findOne().lean())!;
  const courseId = String(course._id);
  accepted(await student.submit('/student', 'Guardar', { displayName: 'Ana García' }));
  accepted(await student.submit('/student', 'Matricularme'));
  const base = `/professor/courses/${courseId}`;
  const enrollment = (await Enrollment.findOne().lean())!;
  const progress = (done: number | string, was = 0) => professor.call('saveProgress', {
    courseId, [`done_${enrollment._id}`]: done, [`was_${enrollment._id}`]: was,
  });
  const issue = (name = 'Ana García') => professor.call('issueCertificates', { courseId, student: 'demo-ana', 'name_demo-ana': name });
  const revoke = (certificateId: string, reason = 'Error') => professor.call('revokeCertificate', { courseId, certificateId, reason });
  const certify = async (): Promise<CertificateDoc> => {
    accepted(await progress(tasks));
    accepted(await issue());
    return (await Certificate.findOne().lean())!;
  };
  return { professor, student, course, courseId, base, progress, issue, revoke, certify };
}
