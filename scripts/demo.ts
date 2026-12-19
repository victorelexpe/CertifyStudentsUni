// Demostración autónoma: MongoDB en memoria, cuentas ficticias y registro local.
import { spawn } from 'node:child_process';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Activity, Approver, Course, Enrollment, Program, School, Staff, Student } from '../src/models/index.ts';
import type { Activity as ActivityDoc } from '../src/types.ts';
import { createCertificateService } from '../src/services/certificates.ts';
import { createLocalLedger } from '../src/services/localLedger.ts';
import { fakeMoodle } from './fakeMoodle.ts';

const record = (entries: Partial<ActivityDoc>[]) => Activity.create(entries, { ordered: true });

/** Moodle de mentira, para probar «Traer de Moodle» con Carmen Ruiz. */
const startMoodle = () => fakeMoodle([
  { id: 1, fullname: 'Seguridad en sistemas y redes (grupo de mañana)', criteria: 5, users: [
    { email: 'carmen.ruiz@example.com', firstname: 'Carmen', lastname: 'Ruiz', role: 'editingteacher' },
    { email: 'ana.garcia@example.com', firstname: 'Ana', lastname: 'García López', role: 'student', done: 5 },
    { email: 'luis.martin@example.com', firstname: 'Luis', lastname: 'Martín Peña', role: 'student', done: 5 },
    { email: 'pablo.nieto@example.com', firstname: 'Pablo', lastname: 'Nieto Sáez', role: 'student', done: 3 },
    { email: 'hugo.campos@example.com', firstname: 'Hugo', lastname: 'Campos Gil', role: 'student', done: 1 },
    { email: 'nuria.prieto@example.com', firstname: 'Nuria', lastname: 'Prieto Lago', role: 'student', done: 5 },
  ] },
]);

async function seed() {
  // Escuelas y grados reales; todas las personas son ficticias.
  const [informatics, telecom] = await School.create([
    { code: 'ETSIINF', name: 'E.T.S. de Ingenieros Informáticos', degrees: [{ name: 'Grado en Ingeniería Informática' }, { name: 'Grado en Ciencia de Datos e Inteligencia Artificial' }] },
    { code: 'ETSIT', name: 'E.T.S. de Ingenieros de Telecomunicación', degrees: [{ name: 'Grado en Ingeniería Biomédica' }, { name: 'Grado en Ingeniería y Sistemas de Datos' }] },
  ]);
  const addedBy = 'Elena Vega';
  await Staff.create([
    { schoolId: informatics._id, email: 'elena.vega@example.com', name: 'Elena Vega', manager: true, userId: 'demo-responsable' },
    { schoolId: informatics._id, email: 'carmen.ruiz@example.com', name: 'Carmen Ruiz', userId: 'demo-profesora', addedBy },
    { schoolId: informatics._id, email: 'raul.ortega@example.com', name: 'Raúl Ortega', addedBy },
    { schoolId: telecom._id, email: 'javier.soto@example.com', name: 'Javier Soto', userId: 'demo-profesor' },
  ]);
  await Approver.create({ email: 'isabel.montes@example.com', name: 'Isabel Montes', userId: 'demo-rectorado' });
  await Approver.create({ email: 'andres.molina@example.com', name: 'Andrés Molina', userId: 'demo-comision', commission: true });
  const [computing, data] = informatics.degrees;
  const carmen = { schoolId: informatics._id, professorId: 'demo-profesora', professorName: 'Carmen Ruiz' };
  const javier = { schoolId: telecom._id, professorId: 'demo-profesor', professorName: 'Javier Soto' };
  const [security, networks, charts, signals] = await Course.create([
    { ...carmen, degreeIds: [computing._id], name: 'Seguridad en sistemas y redes', description: 'Fundamentos para proteger redes y sistemas informáticos.', website: 'https://example.com/seguridad', tasks: 5,
      learning: { hours: 100, ects: 4, level: 6, mode: 'onsite', assessment: 'Prácticas de laboratorio y examen final', outcomes: ['Analizar los riesgos de una red', 'Configurar un cortafuegos', 'Responder a un incidente'] } },
    { ...carmen, degreeIds: [computing._id, data._id], name: 'Introducción a blockchain', description: 'Redes permisionadas y contratos inteligentes.', website: 'https://example.com/blockchain', tasks: 3,
      learning: { hours: 75, ects: 3, level: 6, mode: 'blended', assessment: 'Tres prácticas y un proyecto', outcomes: ['Explicar cuándo conviene una red permisionada', 'Programar y probar un contrato inteligente', 'Desplegarlo en Hyperledger Fabric'] } },
    { ...carmen, degreeIds: [data._id], name: 'Visualización de datos', description: 'Gráficos claros para explicar resultados.', website: 'https://example.com/visualizacion', tasks: 4,
      learning: { hours: 50, ects: 2, level: 6, mode: 'online', assessment: 'Cuatro entregas y una presentación', outcomes: ['Elegir el gráfico adecuado para cada dato', 'Detectar gráficos engañosos', 'Presentar conclusiones a quien no es especialista'] } },
    { ...javier, degreeIds: telecom.degrees.map(({ _id }) => _id), name: 'Señales biomédicas', description: 'Adquisición y análisis de señales del cuerpo humano.', website: 'https://example.com/senales', tasks: 4,
      learning: { hours: 80, ects: 3, level: 7, mode: 'onsite', assessment: 'Prácticas con señales reales', outcomes: ['Registrar un electrocardiograma', 'Filtrar el ruido de una señal'] } },
  ], { ordered: true });
  // Cada escuela aprobó hace un mes los datos académicos de sus cursos.
  const approvedAt = new Date(Date.now() - 30 * 86_400_000);
  for (const course of [security, networks, charts, signals]) {
    const by = course === signals ? 'Alberto Reyes' : addedBy;
    await course.set({ learningSentAt: approvedAt, approved: { learning: course.toObject().learning!, by, at: approvedAt } }).save();
  }
  // Dos microcredenciales: una ya aprobada por la Comisión y otra que espera su decisión.
  const until = new Date(approvedAt);
  until.setFullYear(until.getFullYear() + 3);
  const [ethics, pending] = await Course.create([
    { ...carmen, micro: true, degreeIds: [computing._id, data._id], name: 'Ética de la inteligencia artificial', description: 'Riesgos y obligaciones al usar sistemas automáticos.', website: 'https://example.com/etica', tasks: 3,
      learning: { hours: 50, ects: 2, level: 6, mode: 'online', assessment: 'Dos casos prácticos y un informe', outcomes: ['Detectar sesgos en un sistema automático', 'Aplicar el Reglamento europeo de IA', 'Redactar una evaluación de riesgos'] } },
    { ...carmen, micro: true, degreeIds: [computing._id], name: 'Desarrollo web accesible', description: 'Páginas que puede usar cualquier persona.', website: 'https://example.com/accesible', tasks: 4,
      learning: { hours: 100, ects: 4, level: 6, mode: 'blended', assessment: 'Proyecto y revisión con usuarios', outcomes: ['Aplicar las WCAG 2.2', 'Probar una web con lector de pantalla'] } },
  ], { ordered: true });
  for (const course of [ethics, pending]) {
    await course.set({ learningSentAt: approvedAt, approved: { learning: course.toObject().learning!, by: addedBy, byId: 'demo-responsable', at: approvedAt } }).save();
  }
  await ethics.set({ authorised: {
    learning: ethics.toObject().learning!, endorsedAt: approvedAt, by: 'Andrés Molina', at: approvedAt, until,
  } }).save();
  const people = [
    ['demo-ana', 'ana.garcia', 'Ana García López'],
    ['demo-luis', 'luis.martin', 'Luis Martín Peña'],
    ['demo-sara', 'sara.vidal', 'Sara Vidal Ochoa'],
    ['demo-pablo', 'pablo.nieto', 'Pablo Nieto Sáez'],
    ['demo-ines', 'ines.robles', 'Inés Robles Arce'],
    ['demo-hugo', 'hugo.campos', 'Hugo Campos Gil'],
    ['demo-marta', 'marta.leon', 'Marta León Duarte'],
  ];
  const students = await Student.create(people.map(([_id, username, displayName]) => ({
    _id, username, displayName, nameConfirmed: true, email: `${username}@example.com`, degreeId: computing._id,
    ...(_id === 'demo-pablo' && { nameRequest: { name: 'Pablo Nieto Sáenz' } }),
  })));
  const ana = students[0];
  const progress = [4, 5, 5, 2, 3, 0, 4];
  await Enrollment.create(students.map(({ _id }, index) => ({
    studentId: _id, courseId: security._id, completedTasks: progress[index],
  })));
  const program = await Program.create({
    schoolId: informatics._id, name: 'Blockchain y datos', description: 'Registrar información de forma fiable y saber explicarla.',
    degreeId: computing._id, required: [networks._id, charts._id], optional: [], optionalCount: 0,
  });
  // Elena ya puede proponer el certificado del programa de Ana; a Marta le falta un curso.
  const professorName = 'Carmen Ruiz';
  const marta = students[6];
  const service = createCertificateService({
    ledger: createLocalLedger(), issuerName: 'Universidad Politécnica de Madrid', credentials: { revoke: async () => {} },
  });
  await record([
    { courseId: networks._id, action: 'created', professorName },
    { courseId: charts._id, action: 'created', professorName },
    { courseId: program._id, action: 'programCreated', professorName: addedBy },
  ]);
  for (const [student, course] of [[ana, networks], [ana, charts], [marta, networks]] as const) {
    const key = { studentId: student._id, courseId: course._id };
    const enrollment = await Enrollment.create({ ...key, completedTasks: course.tasks });
    // El de Marta salió con una errata, ya corregida en su cuenta: Carmen puede sustituirlo.
    const named = student === marta ? { ...student.toObject(), displayName: 'Marta León Duarta' } : student;
    const certificate = await service.issue({ student: named, course: { ...course.toObject(), school: informatics }, enrollment });
    await record([
      { ...key, action: 'enrolled' },
      { ...key, action: 'progress', professorName, from: 0, to: course.tasks },
      { ...key, action: 'issued', professorName, certificateId: certificate?._id },
    ]);
  }
  // Cuatro alumnos han terminado la microcredencial y sus certificados esperan la firma del rectorado.
  const waiting = [];
  for (const student of [marta, students[2], students[4], students[5]]) {
    const finished = { studentId: student._id, courseId: ethics._id };
    const enrollment = await Enrollment.create({ ...finished, completedTasks: ethics.tasks });
    const proposed = await service.issue({ student, course: { ...ethics.toObject(), school: informatics }, enrollment });
    waiting.push({ ...finished, action: 'enrolled' as const }, { ...finished, action: 'proposed' as const, professorName, certificateId: proposed?._id });
  }
  await Enrollment.create({ studentId: students[1]._id, courseId: ethics._id, completedTasks: ethics.tasks });
  await record([
    { courseId: ethics._id, action: 'created', professorName },
    { courseId: ethics._id, action: 'detailsApproved', professorName: addedBy },
    { courseId: ethics._id, action: 'authorised', professorName: 'Andrés Molina' },
    { courseId: pending._id, action: 'created', professorName },
    { courseId: pending._id, action: 'detailsApproved', professorName: addedBy },
    ...waiting,
  ]);
  // Después Carmen ha ampliado uno de ellos: Elena lo tiene por revisar.
  await charts.set({ learningSentAt: new Date(), 'learning.hours': 75, 'learning.ects': 3 }).save();
  await record([{ courseId: charts._id, action: 'edited', professorName }]);
  await record([
    { courseId: security._id, action: 'created', professorName },
    ...students.map(({ _id }) => ({ courseId: security._id, action: 'enrolled' as const, studentId: _id })),
  ]);
}

async function main() {
  console.log('Preparando la demo (la primera vez descarga MongoDB)...');
  const port = process.env.PORT || '3001';
  const mongo = await MongoMemoryServer.create();
  const uri = mongo.getUri('demo');
  await mongoose.connect(uri);
  await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
  await seed();
  await mongoose.disconnect();

  const moodle = await startMoodle();
  const server = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start'], {
    stdio: 'inherit',
    // Next también lee .env, pero lo que se indica aquí manda: la demo no usa nada de la instalación real.
    env: {
      ...process.env, PORT: port, PUBLIC_URL: process.env.PUBLIC_URL || `http://localhost:${port}`,
      MONGODB_URI: uri, AUTH_MODE: 'demo', LEDGER_MODE: 'local', ISSUER_NAME: '', ISSUER_LEGAL_ID: '', CREDENTIAL_KEY_FILE: '',
      MOODLE_URL: moodle.url, MOODLE_TOKEN: 'demo', SMTP_URL: '', MAIL_FROM: '',
    },
  });
  console.log('Los datos de la demo se pierden al cerrarla (Ctrl+C).');
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => server.kill(signal));
  server.once('exit', async (code) => {
    moodle.close();
    await mongo.stop();
    process.exit(code ?? 0);
  });
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
