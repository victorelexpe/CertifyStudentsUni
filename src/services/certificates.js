'use strict';
const { createHash, randomBytes, randomUUID } = require('node:crypto');
const Certificate = require('../models/certificate');
const { AppError } = require('../errors');

/**
 * Huella SHA-256 de todo lo que afirma el certificado. El orden de los campos es fijo.
 * La sal aleatoria impide averiguar los datos personales probando nombres contra la huella.
 * La versión 2 añade la escuela y la 3, los cursos de un programa con sus propias huellas.
 * Los certificados anteriores conservan la suya de siempre.
 */
function hashCertificate(c) {
  const parts = (c.parts || []).map(({ certificateId, courseName, hash }) => [certificateId, courseName, hash]);
  const version = parts.length ? 3 : c.school ? 2 : 1;
  return createHash('sha256').update(JSON.stringify([
    `certificado-v${version}`, c._id, c.studentName, c.courseName, c.courseDescription,
    c.completedTasks, c.professorName, c.issuer, new Date(c.issuedAt).toISOString(), c.salt,
    ...(version > 1 ? [c.school] : []),
    ...(version > 2 ? [parts] : []),
  ])).digest('hex');
}

function createCertificateService({ ledger, credentials, issuerName }) {
  /** Registra un certificado pendiente. Se puede repetir sin riesgo si un intento falló a medias. */
  async function register(certificate) {
    const existing = await ledger.read(certificate._id);
    if (existing && existing.hash !== certificate.hash) {
      throw new Error(`La huella registrada de ${certificate._id} no coincide`);
    }
    let tx = {};
    if (!existing) {
      try {
        tx = await ledger.issue(certificate._id, certificate.hash);
      } catch (error) {
        // Otra petición simultánea pudo registrarlo antes: si es el mismo, no hay error.
        const entry = await ledger.read(certificate._id).catch(() => null);
        if (entry?.hash !== certificate.hash) throw error;
      }
    }
    return Certificate.findOneAndUpdate(
      { _id: certificate._id, status: 'pending' },
      { status: 'issued', ...(tx.txId && { ledgerTx: tx.txId }) },
      { returnDocument: 'after' },
    );
  }

  /** Emite el certificado, o reintenta el registro si quedó pendiente. Devuelve null si ya estaba emitido. */
  async function create(student, courseId, details) {
    const current = { studentId: student._id, courseId, active: true };
    let certificate = await Certificate.findOne(current);
    if (!certificate) {
      const data = {
        ...current,
        ...details,
        _id: randomUUID(),
        studentName: student.displayName,
        issuer: issuerName,
        issuedAt: new Date(),
        salt: randomBytes(16).toString('hex'),
      };
      try {
        certificate = await Certificate.create({ ...data, hash: hashCertificate(data) });
      } catch (error) {
        if (error.code !== 11000) throw error; // otra petición simultánea lo acaba de crear
        certificate = await Certificate.findOne(current);
      }
    }
    return certificate.status === 'pending' ? register(certificate) : null;
  }

  async function issue({ student, course, enrollment }) {
    if (enrollment.completedTasks < course.tasks) {
      throw new AppError(409, 'El alumno todavía no ha completado todas las tareas.');
    }
    return create(student, course._id, {
      courseName: course.name,
      courseDescription: course.description,
      completedTasks: enrollment.completedTasks,
      professorName: course.professorName,
      ...(course.school && { school: course.school.name }),
    });
  }

  /** Certificado de un programa. "parts" son los certificados de sus cursos: se comprueban antes de darlos por buenos. */
  async function issueProgram({ student, program, school, managerName, parts }) {
    if (!parts?.length) throw new AppError(409, 'El alumno todavía no ha completado el programa.');
    const results = await Promise.all(parts.map(({ _id }) => verify(_id)));
    if (results.some(({ result }) => result === 'unavailable')) throw new Error('El registro no responde');
    if (results.some(({ result }) => result !== 'valid')) {
      throw new AppError(409, 'Alguno de sus certificados de curso no es fiable. Compruébalos antes de emitir.');
    }
    return create(student, program._id, {
      courseName: program.name,
      courseDescription: program.description,
      completedTasks: parts.length,
      professorName: managerName,
      school: school.name,
      parts: parts.map(({ _id, courseName, hash }) => ({ certificateId: _id, courseName, hash })),
    });
  }

  async function revoke(certificate, reason) {
    if (certificate.status !== 'issued') {
      throw new AppError(409, 'Solo se puede revocar un certificado ya registrado.');
    }
    // Si un intento anterior revocó en el registro pero no llegó a guardarse aquí, se completa.
    const entry = await ledger.read(certificate._id);
    if (entry?.status !== 'REVOKED') await ledger.revoke(certificate._id);
    await credentials.revoke(certificate._id);
    await Certificate.updateOne(
      { _id: certificate._id },
      { status: 'revoked', active: false, revokedAt: new Date(), revocationReason: reason },
    );
  }

  /** El registro es la fuente de verdad: lo que diga prevalece sobre MongoDB. */
  async function verify(id) {
    const certificate = await Certificate.findById(id).lean();
    if (!certificate) return { result: 'not-found' };

    let entry;
    try {
      entry = await ledger.read(id);
    } catch (error) {
      console.error('No se pudo consultar el registro:', error.message);
      return { result: 'unavailable' };
    }
    if (!entry) return { result: certificate.status === 'pending' ? 'pending' : 'altered' };
    const currentHash = hashCertificate(certificate);
    if (entry.hash !== currentHash) {
      return { result: 'altered', registeredHash: entry.hash, currentHash };
    }
    if (entry.status === 'REVOKED') return { result: 'revoked', certificate };
    if (!certificate.parts?.length) return { result: 'valid', certificate };

    // Un programa vale lo que valen sus cursos: si uno se revoca después, hay que avisarlo.
    const parts = await Promise.all(certificate.parts.map(async (part) => ({
      ...part, result: (await verify(part.certificateId)).result,
    })));
    const checked = { ...certificate, parts };
    if (parts.some((part) => part.result === 'unavailable')) return { result: 'unavailable' };
    return { result: parts.every((part) => part.result === 'valid') ? 'valid' : 'affected', certificate: checked };
  }

  return { issue, issueProgram, revoke, verify };
}

module.exports = { createCertificateService, hashCertificate };
