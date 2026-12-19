'use strict';
// Demostración autónoma: MongoDB en memoria, cuentas ficticias y registro local.
const { randomBytes } = require('node:crypto');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { start } = require('../src/server');
const School = require('../src/models/school');
const Staff = require('../src/models/staff');
const Approver = require('../src/models/approver');
const Student = require('../src/models/student');
const Course = require('../src/models/course');
const Program = require('../src/models/program');
const Enrollment = require('../src/models/enrollment');
const Activity = require('../src/models/activity');
const { createCertificateService } = require('../src/services/certificates');
const { createCredentialService } = require('../src/services/credentials');

async function seed({ ledger, config }) {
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
  const [computing, data] = informatics.degrees;
  const carmen = { schoolId: informatics._id, professorId: 'demo-profesora', professorName: 'Carmen Ruiz' };
  const javier = { schoolId: telecom._id, professorId: 'demo-profesor', professorName: 'Javier Soto' };
  const [security, networks, charts] = await Course.create([
    { ...carmen, degreeIds: [computing._id], name: 'Seguridad en sistemas y redes', description: 'Fundamentos para proteger redes y sistemas informáticos.', website: 'https://example.com/seguridad', tasks: 5 },
    { ...carmen, degreeIds: [computing._id, data._id], name: 'Introducción a blockchain', description: 'Redes permisionadas y contratos inteligentes.', website: 'https://example.com/blockchain', tasks: 3 },
    { ...carmen, degreeIds: [data._id], name: 'Visualización de datos', description: 'Gráficos claros para explicar resultados.', website: 'https://example.com/visualizacion', tasks: 4 },
    { ...javier, degreeIds: telecom.degrees.map(({ _id }) => _id), name: 'Señales biomédicas', description: 'Adquisición y análisis de señales del cuerpo humano.', website: 'https://example.com/senales', tasks: 4 },
  ], { ordered: true });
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
    _id, username, displayName, email: `${username}@example.com`, degreeId: computing._id,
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
  const marta = students.at(-1);
  const service = createCertificateService({
    ledger, issuerName: config.issuerName, credentials: createCredentialService({ config }),
  });
  await Activity.create([
    { courseId: networks._id, action: 'created', professorName },
    { courseId: charts._id, action: 'created', professorName },
    { courseId: program._id, action: 'programCreated', professorName: addedBy },
  ], { ordered: true });
  for (const [student, course] of [[ana, networks], [ana, charts], [marta, networks]]) {
    const key = { studentId: student._id, courseId: course._id };
    const enrollment = await Enrollment.create({ ...key, completedTasks: course.tasks });
    const certificate = await service.issue({ student, course: { ...course.toObject(), school: informatics }, enrollment });
    await Activity.create([
      { ...key, action: 'enrolled' },
      { ...key, action: 'progress', professorName, from: 0, to: course.tasks },
      { ...key, action: 'issued', professorName, certificateId: certificate._id },
    ], { ordered: true });
  }
  await Activity.create([
    { courseId: security._id, action: 'created', professorName },
    ...students.map(({ _id }) => ({ courseId: security._id, action: 'enrolled', studentId: _id })),
  ], { ordered: true });
}

async function main() {
  console.log('Preparando la demo (la primera vez descarga MongoDB)...');
  const mongo = await MongoMemoryServer.create();
  try {
    const app = await start({
      PORT: process.env.PORT,
      PUBLIC_URL: process.env.PUBLIC_URL,
      MONGODB_URI: mongo.getUri('demo'),
      SESSION_SECRET: randomBytes(32).toString('hex'),
      AUTH_MODE: 'demo',
      LEDGER_MODE: 'local',
    });
    await seed(app);
    console.log('Demo lista. Los datos se pierden al cerrarla (Ctrl+C).');
    for (const signal of ['SIGINT', 'SIGTERM']) {
      process.once(signal, async () => {
        await app.stop();
        await mongo.stop();
        process.exit(0);
      });
    }
  } catch (error) {
    await mongo.stop();
    throw error;
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
