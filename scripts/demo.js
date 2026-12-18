'use strict';
// Demostración autónoma: MongoDB en memoria, cuentas ficticias y registro local.
const { randomBytes } = require('node:crypto');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { start } = require('../src/server');
const Student = require('../src/models/student');
const Course = require('../src/models/course');
const Enrollment = require('../src/models/enrollment');
const { createCertificateService } = require('../src/services/certificates');

async function seed({ ledger, config }) {
  const [security, networks] = await Course.create([
    { name: 'Seguridad en sistemas y redes', description: 'Fundamentos para proteger redes y sistemas informáticos.', website: 'https://example.com/seguridad', tasks: 5, professorId: 'demo-profesora', professorName: 'Carmen Ruiz' },
    { name: 'Introducción a blockchain', description: 'Redes permisionadas y contratos inteligentes.', website: 'https://example.com/blockchain', tasks: 3, professorId: 'demo-profesora', professorName: 'Carmen Ruiz' },
    { name: 'Desarrollo web', description: 'Aplicaciones web modernas con Node.js.', website: 'https://example.com/web', tasks: 4, professorId: 'demo-profesor', professorName: 'Javier Soto' },
  ]);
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
    _id, username, displayName, email: `${username}@example.com`,
  })));
  const ana = students[0];
  const progress = [4, 5, 5, 2, 3, 0, 4];
  await Enrollment.create(students.map(({ _id }, index) => ({
    studentId: _id, courseId: security._id, completedTasks: progress[index],
  })));
  const finished = await Enrollment.create({ studentId: ana._id, courseId: networks._id, completedTasks: 3 });
  await createCertificateService({ ledger, issuerName: config.issuerName })
    .issue({ student: ana, course: networks, enrollment: finished });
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
