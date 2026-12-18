'use strict';
const { createHash, randomBytes, randomUUID } = require('node:crypto');
const Certificate = require('../models/certificate');
const { AppError } = require('../errors');

/**
 * Huella SHA-256 de todo lo que afirma el certificado. El orden de los campos es fijo.
 * La sal aleatoria impide averiguar los datos personales probando nombres contra la huella.
 * La versión 2 añade la escuela; los certificados sin ella conservan su huella de siempre.
 */
function hashCertificate(c) {
  return createHash('sha256').update(JSON.stringify([
    c.school ? 'certificado-v2' : 'certificado-v1', c._id, c.studentName, c.courseName, c.courseDescription,
    c.completedTasks, c.professorName, c.issuer, new Date(c.issuedAt).toISOString(), c.salt,
    ...(c.school ? [c.school] : []),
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
  async function issue({ student, course, enrollment }) {
    if (enrollment.completedTasks < course.tasks) {
      throw new AppError(409, 'El alumno todavía no ha completado todas las tareas.');
    }
    const current = { studentId: student._id, courseId: course._id, active: true };
    let certificate = await Certificate.findOne(current);
    if (!certificate) {
      const data = {
        ...current,
        _id: randomUUID(),
        studentName: student.displayName,
        courseName: course.name,
        courseDescription: course.description,
        completedTasks: enrollment.completedTasks,
        professorName: course.professorName,
        ...(course.school && { school: course.school.name }),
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
    return { result: entry.status === 'REVOKED' ? 'revoked' : 'valid', certificate };
  }

  return { issue, revoke, verify };
}

module.exports = { createCertificateService, hashCertificate };
