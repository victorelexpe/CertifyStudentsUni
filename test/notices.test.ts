import { test } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import type { AddressInfo } from 'node:net';
import { Approver, Certificate, Course, Enrollment, Mail, Recipient } from '../src/models/index.ts';
import { loadConfig } from '../src/config.ts';
import { compose } from '../src/services/mailer.ts';
import { createNotices } from '../src/services/notices.ts';
import { accepted, context, courseForm, courseWithStudent, login, refused, shared, visit } from './helpers.ts';

const academic = {
  kind: 'micro', hours: 50, ects: 2, level: 6, mode: 'online', assessment: 'Proyecto', outcomes: 'Aplicar las WCAG',
};
const inbox = (to: string) => Mail.find({ to }).sort('createdAt _id').lean();
const subjects = async (to: string) => (await inbox(to)).map(({ subject }) => subject);

/** Servidor SMTP mínimo: guarda lo que recibe, o lo rechaza con el código indicado. */
async function smtp(answer: { rcpt?: string } = {}) {
  const received: { to: string; data: string }[] = [];
  const server = net.createServer((socket) => {
    let [to, data, reading] = ['', '', false];
    let rest = '';
    const say = (line: string) => socket.write(`${line}\r\n`);
    say('220 prueba');
    socket.on('error', () => {});
    socket.on('data', (chunk) => {
      const lines = (rest + chunk).split('\r\n');
      rest = lines.pop()!;
      for (const line of lines) {
        if (reading) {
          if (line === '.') { reading = false; received.push({ to, data }); say('250 ok'); } else data += `${line}\n`;
        } else if (/^EHLO|^HELO/i.test(line)) say('250 prueba');
        else if (/^RCPT/i.test(line)) { to = /<(.*)>/.exec(line)![1]; say(answer.rcpt ?? '250 ok'); }
        else if (/^DATA/i.test(line)) { reading = true; data = ''; say('354 sigue'); }
        else if (/^QUIT/i.test(line)) { say('221 adios'); socket.end(); } else say('250 ok');
      }
    });
  }).listen(0, '127.0.0.1');
  await new Promise((resolve) => { server.once('listening', resolve); });
  return { url: `smtp://127.0.0.1:${(server.address() as AddressInfo).port}`, received, close: () => server.close() };
}
const noticesWith = (url: string) => createNotices({ authMode: 'keyrock', publicUrl: 'https://certificados.example', mail: { url, from: 'Certificados <no-reply@example.com>' } });

test('avisa de cada decisión a quien le afecta, sin nombres de alumnos', async () => {
  await Approver.create({ email: 'andres.molina@example.com', name: 'Andrés Molina', commission: true });
  const [professor, manager, commission, rectorate, student] = await Promise.all(
    ['demo-profesora', 'demo-responsable', 'demo-comision', 'demo-rectorado', 'demo-ana'].map(login));
  accepted(await professor.call('createCourse', courseForm({ ...academic, name: 'Web accesible' })));
  const { _id } = (await Course.findOne().lean())!;
  const courseId = String(_id);
  const read = async () => (await Course.findById(courseId).lean())!;
  const decide = async (decision: string, reason = '') => manager.call('decideLearning', {
    schoolId: String(context.first._id), courseId, decision, reason, sentAt: (await read()).learningSentAt!.toISOString(),
  });
  accepted(await decide('return', 'Faltan horas'));
  const [returned] = await inbox('carmen.ruiz@example.com');
  assert.match(returned.subject, /ha devuelto los datos de «Web accesible»/);
  assert.match(returned.reason!, /^Faltan horas$/);
  assert.equal(returned.path, `/professor/courses/${courseId}`);

  accepted(await professor.call('editCourse', { ...courseForm({ ...academic, name: 'Web accesible' }), hours: 55, courseId }));
  accepted(await decide('approve'));
  const judge = async (decision: string, reason = '') => commission.call('decideMicro', {
    courseId, decision, reason, endorsedAt: (await read()).approved!.at.toISOString(),
  });
  accepted(await judge('approve'));
  assert.deepEqual((await subjects('carmen.ruiz@example.com')).slice(1), ['La escuela ha avalado «Web accesible»', 'La Comisión ha aprobado «Web accesible»']);
  assert.deepEqual((await inbox('elena.vega@example.com')).map(({ subject, path }) => [subject, path]), [
    ['La Comisión ha aprobado «Web accesible»', `/school/${context.first._id}/courses/${courseId}`],
  ]);

  accepted(await student.call('saveName', { displayName: 'Ana García' }));
  accepted(await student.call('enrollMe', { courseId }));
  await Enrollment.updateOne({ courseId }, { completedTasks: 2 });
  const propose = () => professor.call('issueCertificates', { courseId, student: 'demo-ana', 'name_demo-ana': 'Ana García' });
  accepted(await propose());
  assert.deepEqual(await subjects('ana.garcia@example.com'), []); // todavía no vale
  accepted(await rectorate.call('rejectProposal', { id: (await Certificate.findOne().lean())!._id, reason: 'Revisa la fecha' }));
  const rejected = (await inbox('carmen.ruiz@example.com')).at(-1)!;
  assert.match(rejected.subject, /ha rechazado un certificado de «Web accesible»/);
  accepted(await propose());
  accepted(await rectorate.call('approveProposal', { id: (await Certificate.findOne({ status: 'proposed' }).lean())!._id }));
  assert.deepEqual(await subjects('ana.garcia@example.com'), ['Tu certificado de «Web accesible» está listo']);
  assert.doesNotMatch(JSON.stringify(await Mail.find().lean()), /Ana García/);
});

test('un fallo al preparar el aviso no impide emitir', async () => {
  const { certify } = await courseWithStudent();
  const create = Mail.create;
  const { error } = console;
  let logged = 0;
  Object.assign(Mail, { create: () => Promise.reject(new Error('sin espacio')) });
  console.error = (message: unknown) => { if (String(message).includes('No se pudo preparar un aviso')) logged += 1; };
  try {
    assert.equal((await certify()).status, 'issued');
  } finally {
    Object.assign(Mail, { create });
    console.error = error;
  }
  assert.equal(logged, 1);
});

test('cada persona elige si los recibe, y borrar la cuenta borra sus avisos', async () => {
  const { student, certify } = await courseWithStudent();
  await visit('/notices').expect('Location', '/');
  assert.match(await student.page('/student'), /href="\/notices"/);
  assert.match(await student.page('/notices'), /Recibes los avisos en ana\.garcia@example\.com[\s\S]*Todavía no hay ninguno/);
  accepted(await student.submit('/notices', 'Dejar de recibirlos'), '/notices');
  assert.match(await student.page('/notices'), /No recibes avisos/);
  await certify();
  assert.equal(await Mail.countDocuments({ to: 'ana.garcia@example.com' }), 0);

  await student.get('/?lang=en');
  accepted(await student.submit('/notices', 'Start receiving them again'));
  await shared.certify.notices.certificatesReady('Redes', ['demo-ana']);
  assert.deepEqual(await subjects('ana.garcia@example.com'), ['Your certificate for “Redes” is ready']);
  assert.match(await student.page('/notices'), /Your certificate for “Redes” is ready/);
  refused(await student.call('deleteAccount', {}), /Choose|certificates/);
  accepted(await student.call('deleteAccount', { certificates: 'delete' }));
  assert.deepEqual([await Mail.countDocuments({ to: 'ana.garcia@example.com' }), await Recipient.countDocuments({ _id: 'ana.garcia@example.com' })], [0, 0]);
});

test('el resumen llega una vez al día, solo con algo nuevo o cada semana, y sin lo que no puede decidir', async () => {
  const professor = await login('demo-profesora');
  const { remind } = shared.certify.notices;
  const later = (days: number) => new Date(Date.now() + days * 86_400_000);
  const count = async () => (await subjects('elena.vega@example.com')).length;
  await remind(new Date());
  assert.equal(await Mail.countDocuments(), 0); // nada pendiente, ningún correo
  accepted(await professor.call('createCourse', courseForm(academic)));
  await Promise.all([remind(new Date()), remind(new Date())]); // dos servidores a la vez
  const [first] = await inbox('elena.vega@example.com');
  assert.deepEqual(first.items, [{ count: 1, text: 'curso con datos académicos por revisar', where: 'Escuela A', path: `/school/${context.first._id}` }]);
  assert.equal(first.path, `/school/${context.first._id}`);
  assert.equal(await count(), 1);
  await remind(later(2));
  assert.equal(await count(), 1); // lo mismo de antes
  await Course.updateMany({}, { learningSentAt: later(1) });
  await remind(later(2));
  assert.equal(await count(), 2);
  await remind(later(10));
  assert.equal(await count(), 3); // sigue pendiente una semana después
  await Course.updateMany({}, { professorId: 'demo-responsable', learningSentAt: later(11) });
  await login('demo-responsable');
  await remind(later(20));
  assert.equal(await count(), 3); // es suyo: no puede decidirlo
});

test('envía por SMTP, reintenta si el servidor falla y descarta lo que rechaza', async () => {
  const mail = { to: 'ana.garcia@example.com', lang: 'es' as const, subject: 'Curso «Años & <b>»', lines: ['Línea <script>'], label: 'Abrir', path: '/student' };
  const { error } = console;
  const logs: string[] = [];
  console.error = (message: string) => { logs.push(message); };
  const good = await smtp();
  const bad = await smtp({ rcpt: '550 ana.garcia@example.com no existe' });
  try {
    await Mail.create(mail);
    await Promise.all([noticesWith(good.url).deliver(), noticesWith(good.url).deliver()]);
    assert.equal(good.received.length, 1); // una sola vez
    assert.equal(good.received[0].to, mail.to);
    assert.match(good.received[0].data, /Content-Id: <logo@certificados>/i);
    assert.match(good.received[0].data, /Auto-Submitted: auto-generated/i);
    assert.equal(await Mail.countDocuments(), 0);

    await Mail.create(mail);
    await noticesWith('smtp://127.0.0.1:1').deliver();
    const waiting = (await Mail.findOne().lean())!;
    assert.equal(waiting.attempts, 1);
    assert.ok(waiting.nextAt > new Date());
    await noticesWith(good.url).deliver();
    assert.equal(good.received.length, 1); // aún no toca
    await Mail.updateOne({}, { nextAt: new Date(0) });
    await noticesWith(good.url).deliver();
    assert.equal(good.received.length, 2);

    await Mail.create(mail);
    await noticesWith(bad.url).deliver();
    assert.equal(await Mail.countDocuments(), 0);
    await Mail.create({ ...mail, attempts: 9 });
    await noticesWith('smtp://127.0.0.1:1').deliver();
    assert.equal(await Mail.countDocuments(), 0);
  } finally {
    console.error = error;
    good.close();
    bad.close();
  }
  assert.equal(logs.length, 3);
  assert.doesNotMatch(logs.join(), /ana\.garcia/);
  const { html, text, attachments } = compose({
    ...mail, lang: 'en', course: 'Redes <i>', reason: 'Cuesta $& <b>', items: [{ count: 2, text: 'certificados', where: 'A & B', path: '/rectorate' }],
  }, 'https://certificados.example');
  assert.match(html, /Redes &#60;i&#62;[\s\S]*Cuesta \$&#38; &#60;b&#62;[\s\S]*example\/rectorate[\s\S]*A &#38; B/);
  assert.doesNotMatch(html, /src="(?!cid:)/); // nada se descarga al abrirlo
  assert.match(text, /Reason: Cuesta \$& <b>[\s\S]*2 certificados \(A & B\): https:\/\/certificados\.example\/rectorate/);
  assert.deepEqual(attachments.map(({ cid }) => cid), ['logo@certificados', 'escudo@certificados']);
  assert.match(html, /Línea &#60;script&#62;/);
  assert.match(text, /Abrir: https:\/\/certificados\.example\/student[\s\S]*To stop receiving these notices: https:\/\/certificados\.example\/notices/);
});

test('el correo es opcional y se configura entero', () => {
  const base = { MONGODB_URI: 'x', AUTH_MODE: 'demo', LEDGER_MODE: 'local' };
  assert.equal(createNotices({ ...loadConfig(base), authMode: 'keyrock' }).enabled, false);
  assert.throws(() => loadConfig({ ...base, SMTP_URL: 'smtp://correo.example' }), /MAIL_FROM/);
  assert.throws(() => loadConfig({ ...base, SMTP_URL: 'correo.example:587', MAIL_FROM: 'a@example.com' }), /smtp:\/\//);
});
