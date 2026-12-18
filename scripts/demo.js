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
  const [ana, luis] = await Student.create([
    { _id: 'demo-ana', username: 'ana.garcia', email: 'ana.garcia@example.com', displayName: 'Ana García López' },
    { _id: 'demo-luis', username: 'luis.martin', email: 'luis.martin@example.com', displayName: 'Luis Martín Peña' },
  ]);
  const [, finished] = await Enrollment.create([
    { studentId: ana._id, courseId: security._id, completedTasks: 4 },
    { studentId: ana._id, courseId: networks._id, completedTasks: 3 },
    { studentId: luis._id, courseId: security._id, completedTasks: 1 },
  ]);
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
