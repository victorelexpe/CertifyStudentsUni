import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { loadConfig } from '../src/config.ts';
import { build } from '../src/container.ts';
import { Certificate, Course, Enrollment, Session, Student } from '../src/models/index.ts';
import { sol } from '../src/sol.ts';
import {
  accepted, context, courseForm, courseWithStudent, denied, ledger, login, Person, refused, shared, verifyPage, visit,
} from './helpers.ts';

test('sin sesión no se entra en ninguna zona privada', async () => {
  for (const url of ['/student', '/professor', '/school', '/rectorate', '/certificates/x/pdf']) {
    await visit(url).expect(307).expect('Location', '/');
  }
  assert.equal((await new Person().call('createCourse', courseForm())).location, '/');
  assert.equal(await Course.countDocuments(), 0);
});

test('cada rol solo entra en su zona', async () => {
  await (await login('demo-ana')).get('/professor').expect(404);
  await (await login('demo-profesora')).get('/student').expect(404);
});

test('rechaza formularios enviados desde otra web', async (t) => {
  t.mock.method(console, 'error', () => {});
  const student = await login('demo-ana');
  const { text } = await student.get('/student');
  const fields = [...text.matchAll(/name="(\$ACTION[^"]*)"(?: value="([^"]*)")?/g)].slice(0, 4);
  const post = student.agent.post('/student').set('Origin', 'https://evil.example');
  for (const [, name, value = ''] of fields) post.field(name, value.replaceAll('&quot;', '"'));
  await post.field('displayName', 'Otra Persona').expect(500);
  assert.doesNotMatch((await student.get('/student')).text, /Otra Persona/);
});

test('la sesión se guarda cifrada, caduca y se cierra', async () => {
  const student = await login('demo-ana');
  const { _id } = (await Session.findOne().lean())!;
  assert.match(_id, /^[0-9a-f]{64}$/);
  // Quien lea la base de datos no puede usar lo que encuentra como cookie.
  await visit('/student').set('Cookie', `certify_session=${_id}`).expect(307);
  await Session.updateOne({}, { expiresAt: new Date(0) });
  await student.get('/student').expect(307);
  const again = await login('demo-ana');
  accepted(await again.submit('/student', 'Salir'), '/');
  await again.get('/student').expect(307);
});

test('cabeceras de seguridad en todas las páginas', async () => {
  for (const url of ['/', '/verify', '/nada']) {
    const { headers } = await visit(url);
    assert.match(headers['content-security-policy'], /script-src 'self' 'nonce-[^']+' 'strict-dynamic';.*frame-ancestors 'none'/);
    assert.doesNotMatch(headers['content-security-policy'], /unsafe/);
    assert.equal(headers['x-content-type-options'], 'nosniff');
    assert.equal(headers['x-powered-by'], undefined);
  }
});

test('limita las comprobaciones seguidas desde una misma dirección', async () => {
  const from = (address: string) => visit('/verify/nada').set('X-Forwarded-For', address).set('Accept-Language', 'en');
  for (let i = 0; i < 60; i += 1) await from('203.0.113.9').expect(404);
  assert.match((await from('203.0.113.9').expect(429)).text, /Too many checks/);
  await from('203.0.113.10').expect(404);
});

test('un profesor no puede tocar los cursos de otro', async () => {
  const { base, courseId } = await courseWithStudent();
  const other = await login('demo-profesor');
  for (const url of [base, `${base}/edit`, `${base}/issue`, `${base}/import`]) await other.get(url).expect(404);
  for (const action of ['saveProgress', 'issueCertificates', 'editCourse', 'revokeCertificate', 'importStudents', 'removeInvitation']) {
    denied(await other.call(action, { courseId }));
  }
});

test('valida los datos del curso', async () => {
  const professor = await login('demo-profesora');
  for (const [bad, reason] of [
    [{ name: ' ' }, /Nombre: campo obligatorio/], [{ tasks: 0 }, /entre 1 y 1000/], [{ tasks: 'abc' }, /entre 1 y 1000/],
    [{ tasks: 1.5 }, /entre 1 y 1000/], [{ website: 'javascript:alert(1)' }, /http o https/], [{ name: 'a'.repeat(121) }, /máximo 120/],
  ] as const) refused(await professor.call('createCourse', courseForm(bad)), reason);
  // También sin JavaScript, la página vuelve con el error.
  refused(await professor.submit('/professor/courses/new', 'Crear curso', courseForm({ tasks: 0 })), /entre 1 y 1000/);
  assert.equal(await Course.countDocuments(), 0);
});

test('ciclo completo: completar, revisar, emitir, descargar y verificar', async () => {
  const { professor, student, base, issue } = await courseWithStudent();
  const { _id } = (await Enrollment.findOne().lean())!;
  const save = (done: number) => professor.submit(base, 'Guardar progreso', { [`done_${_id}`]: done });
  accepted(await save(1), base);
  accepted(await issue());
  assert.equal(await Certificate.countDocuments(), 0); // aún no ha terminado
  accepted(await save(2));
  assert.equal(await Certificate.countDocuments(), 0); // nada se emite sin revisarlo
  assert.match(await professor.page(`${base}/issue`), /Marca al menos un alumno/);
  const review = `${base}/issue?student=demo-ana`;
  assert.match(await professor.page(review), /Ana García/);
  assert.equal(await Certificate.countDocuments(), 0); // la vista previa no emite
  accepted(await professor.submit(review, 'Emitir 1 certificado'), base);
  assert.match(await professor.page(base), /1 certificado emitido\./);
  const certificate = (await Certificate.findOne().lean())!;
  assert.deepEqual([certificate.status, certificate.studentName], ['issued', 'Ana García']);

  const pdf = await student.get(`/certificates/${certificate._id}/pdf`).expect(200).expect('Content-Type', /pdf/);
  assert.equal(pdf.body.subarray(0, 5).toString(), '%PDF-');
  for (const url of ['/student', '/student/certificates']) assert.match(await student.page(url), /Redes/);

  const page = await verifyPage(certificate._id);
  assert.match(page, /Certificado auténtico/);
  assert.match(page, /Ana García/);
  assert.ok(page.includes(sol(certificate.hash)));
  await visit(`/verify?id=${certificate._id.toUpperCase()}`).expect(307).expect('Location', `/verify/${certificate._id}`);
});

test('el progreso se corrige, se valida y no pisa cambios de otra ventana', async () => {
  const { professor, base, progress } = await courseWithStudent(3);
  const done = async () => (await Enrollment.findOne().lean())!.completedTasks;
  await progress(3);
  await progress(1, 3); // deshacer
  assert.equal(await done(), 1);
  accepted(await progress(2, 0)); // formulario antiguo
  assert.match(await professor.page(base), /habían cambiado en otra ventana/);
  assert.equal(await done(), 1);
  for (const bad of [-1, 4, 1.5, 'x']) refused(await progress(bad, 1), /entre 0 y 3/);
  assert.equal(await done(), 1);
});

test('con muchas tareas, el progreso se escribe con un número', async () => {
  const { professor, base } = await courseWithStudent(40);
  const { _id } = (await Enrollment.findOne().lean())!;
  accepted(await professor.submit(base, 'Guardar progreso', { [`done_${_id}`]: 25 }));
  assert.match(await professor.page(base), /value="25"[\s\S]*de 40/);
});

test('con el certificado emitido, el progreso queda bloqueado', async () => {
  const { progress, certify } = await courseWithStudent(2);
  await certify();
  await progress(0, 2);
  assert.equal((await Enrollment.findOne().lean())!.completedTasks, 2);
});

test('peticiones simultáneas no duplican el certificado', async () => {
  const { progress, issue } = await courseWithStudent(3);
  await progress(3);
  await Promise.all(Array.from({ length: 6 }, () => issue()));
  assert.equal(await Certificate.countDocuments(), 1);
});

test('no emite si el nombre cambió después de revisarlo', async () => {
  const { professor, student, base, progress, issue } = await courseWithStudent(1);
  await progress(1);
  accepted(await student.submit('/student', 'Guardar', { displayName: 'Nombre Falso' }));
  accepted(await issue('Ana García'));
  assert.match(await professor.page(base), /ha cambiado su nombre/);
  assert.equal(await Certificate.countDocuments(), 0);
});

test('rechaza nombres que el certificado no puede imprimir', async () => {
  const { student } = await courseWithStudent();
  for (const displayName of ['Ana 😀', '山田太郎', '<b>Ana</b>']) refused(await student.call('saveName', { displayName }), /usa solo letras/);
  accepted(await student.call('saveName', { displayName: "Łukasz O'Neill-Иванов" }));
});

test('el sol representa la huella completa', () => {
  const hash = 'a'.repeat(64);
  for (let i = 0; i < 64; i += 1) assert.notEqual(sol(`${hash.slice(0, i)}b${hash.slice(i + 1)}`), sol(hash));
});

test('nadie más puede descargar el certificado', async () => {
  const { certify } = await courseWithStudent(1);
  const { _id } = await certify();
  for (const user of ['demo-luis', 'demo-profesor']) {
    await (await login(user)).get(`/certificates/${_id}/pdf`).expect(404);
  }
});

test('detecta un certificado manipulado en la base de datos', async () => {
  const { certify } = await courseWithStudent(1);
  const { _id } = await certify();
  await Certificate.updateOne({ _id }, { studentName: 'Otra Persona' });
  const page = await verifyPage(_id);
  assert.match(page, /Certificado no fiable/);
  assert.doesNotMatch(page, /Otra Persona/);
});

test('revocar, corregir el nombre y reemitir', async () => {
  const { professor, student, base, issue, certify } = await courseWithStudent(1);
  const { _id } = await certify();
  accepted(await professor.submit(base, 'Revocar certificado', { reason: 'Nombre incorrecto' }));
  assert.match(await verifyPage(_id), /Certificado revocado/);
  await student.get(`/certificates/${_id}/pdf`).expect(409);
  assert.match(await student.page('/student/certificates'), /Nombre incorrecto/);

  // El nombre ya está confirmado: el alumno pide el cambio y lo acepta el profesor.
  accepted(await student.submit('/student', 'Enviar petición', { displayName: 'Ana García López' }));
  assert.equal((await Student.findById('demo-ana').lean())!.displayName, 'Ana García');
  accepted(await professor.submit(base, 'Aceptar cambio'), base);
  accepted(await issue('Ana García López'));
  const reissued = (await Certificate.findOne({ active: true }).lean())!;
  assert.notEqual(reissued._id, _id);
  assert.equal(reissued.studentName, 'Ana García López');
});

test('si el registro falla, queda pendiente y se puede reintentar', async (t) => {
  const { professor, base, progress, issue } = await courseWithStudent(1);
  await progress(1);
  t.mock.method(console, 'error', () => {});
  const broken = t.mock.method(ledger(), 'issue', async () => { throw new Error('caído'); });
  accepted(await issue());
  assert.match(await professor.page(base), /el registro no responde[\s\S]*Falta registrarlo/);
  const pending = (await Certificate.findOne().lean())!;
  assert.equal(pending.status, 'pending');
  assert.match(await verifyPage(pending._id), /sin registrar todavía/);
  broken.mock.restore();
  accepted(await professor.submit(`${base}/issue?student=demo-ana`, 'Emitir'));
  assert.equal((await Certificate.findById(pending._id).lean())!.status, 'issued');
  assert.equal(await Certificate.countDocuments(), 1);
});

test('si el registro no responde, no afirma que el certificado sea falso', async (t) => {
  const { revoke, certify } = await courseWithStudent(1);
  const { _id } = await certify();
  t.mock.method(console, 'error', () => {});
  t.mock.method(ledger(), 'read', async () => { throw new Error('caído'); });
  assert.match(await verifyPage(_id), /No se puede comprobar ahora/);
  refused(await revoke(_id), /no responde/);
});

test('editar un curso respeta el progreso de los alumnos', async () => {
  const { professor, courseId, base, progress } = await courseWithStudent(3);
  const edit = (tasks?: number) => professor.call('editCourse', {
    courseId, name: 'Redes II', description: 'Nueva', website: 'https://example.com/2', tasks,
  });
  await progress(1);
  refused(await edit(1), /más de 1 tareas/);
  accepted(await professor.submit(`${base}/edit`, 'Guardar cambios', { tasks: 2 }), base);
  await progress(2, 1);
  refused(await edit(5), /ya hay alumnos que han terminado/);
  assert.match(await professor.page(`${base}/edit`), /No se puede cambiar porque/);
  accepted(await edit()); // terminado: se edita todo menos las tareas
  const course = (await Course.findOne().lean())!;
  assert.deepEqual([course.name, course.tasks], ['Redes II', 2]);
});

test('darse de baja y borrar la cuenta', async () => {
  const { student, courseId } = await courseWithStudent(1);
  accepted(await student.submit('/student', 'Darme de baja'));
  assert.equal(await Enrollment.countDocuments(), 0);
  accepted(await student.submit('/student', 'Matricularme'));
  await Enrollment.updateOne({}, { completedTasks: 1 });
  refused(await student.call('leaveCourse', { courseId }), /curso terminado/);
  for (const id of ['x', String(context.first._id)]) refused(await student.call('enrollMe', { courseId: id }), /no existe/);
  const professor = await login('demo-profesora');
  accepted(await professor.call('issueCertificates', { courseId, student: 'demo-ana', 'name_demo-ana': 'Ana García' }));
  const { _id } = (await Certificate.findOne().lean())!;
  const elsewhere = await login('demo-ana');
  accepted(await student.submit('/student', 'Borrar mi cuenta', { certificates: 'delete' }), '/');
  for (const session of [student, elsewhere]) await session.get('/student').expect(307);
  await visit(`/verify/${_id}`).expect(404);
});

test('escapa el contenido escrito por usuarios', async () => {
  const professor = await login('demo-profesora');
  accepted(await professor.call('createCourse', courseForm({ name: '<script>alert(1)</script>' })));
  const page = await professor.page('/professor');
  assert.match(page, /&lt;script&gt;alert\(1\)/);
  assert.doesNotMatch(page, /<script>alert/);
});

test('identificadores inexistentes dan 404', async () => {
  assert.match((await visit('/verify/no-existe').expect(404)).text, /Certificado no encontrado/);
  await (await login('demo-profesora')).get('/professor/courses/no-existe').expect(404);
});

test('la configuración incompleta impide arrancar', () => {
  assert.throws(() => loadConfig({}), /KEYROCK_URL|MONGODB_URI/);
  assert.throws(() => loadConfig({ MONGODB_URI: 'x', LEDGER_MODE: 'local' }), /KEYROCK_URL/);
  assert.throws(() => loadConfig({ MONGODB_URI: 'x', AUTH_MODE: 'demo' }), /FABRIC_CRYPTO_PATH/);
  assert.throws(() => loadConfig({ MONGODB_URI: 'x', AUTH_MODE: 'otro' }), /AUTH_MODE/);
});

test('inicio de sesión con Keyrock (servidor simulado)', async (t) => {
  let roles = [{ name: 'Student' }];
  const idm = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(req.url?.startsWith('/oauth2/token')
      ? { access_token: 'abc' }
      : { id: 'u1', username: 'ana', email: 'ana@example.com', roles }));
  }).listen(0);
  const demo = shared.certify;
  t.after(() => { idm.close(); shared.certify = demo; });
  shared.certify = build(loadConfig({
    MONGODB_URI: 'x', LEDGER_MODE: 'local', AUTH_MODE: 'keyrock', KEYROCK_URL: `http://127.0.0.1:${(idm.address() as AddressInfo).port}`,
    KEYROCK_CLIENT_ID: 'id', KEYROCK_CLIENT_SECRET: 'secreto', CREDENTIAL_KEY_FILE: '',
  }), demo.ledger);
  const begin = async () => {
    const agent = request.agent(context.server);
    const { headers } = await agent.get('/auth/login').expect(307);
    return { agent, state: new URL(headers.location).searchParams.get('state') };
  };
  const rejected = async (agent: ReturnType<typeof request.agent>, state: string | null, reason: RegExp) => {
    await agent.get(`/auth/callback?code=c&state=${state}`).expect(307).expect('Location', '/');
    assert.match((await agent.get('/')).text, reason);
  };

  const { agent, state } = await begin();
  await agent.get(`/auth/callback?code=c&state=${state}`).expect(307).expect('Location', '/');
  await agent.get('/student').expect(200);
  await agent.get(`/auth/callback?code=c&state=${state}`);
  assert.match((await agent.get('/student')).text, /No se ha podido completar el inicio de sesión/); // no reutilizable

  const forged = await begin();
  await rejected(forged.agent, 'xyz', /No se ha podido completar/);
  await forged.agent.get('/student').expect(307);

  roles = [];
  const noRole = await begin();
  await rejected(noRole.agent, noRole.state, /no tiene asignado el rol/);
  await noRole.agent.get('/student').expect(307);
  refused(await new Person().call('enterDemo', { userId: 'demo-ana' }), /desconocida/);
});
