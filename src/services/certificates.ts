import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { Types } from 'mongoose';
import { Certificate } from '../models/index.ts';
import type {
  Approver, Certificate as CertificateDoc, Course, Enrollment, Ledger, Part, Program, School, Student,
} from '../types.ts';
import { AppError, isDuplicate, messageOf } from '../errors.ts';
import { inUse, totalOf, valuesOf } from '../learning.ts';

export type Result = 'valid' | 'affected' | 'proposed' | 'rejected' | 'unapproved' | 'revoked' | 'altered' | 'pending'
  | 'not-found' | 'unavailable';
export type CheckedPart = Part & { result: Result };
export interface Verification {
  result: Result;
  certificate?: Omit<CertificateDoc, 'parts'> & { parts: (Part & { result?: Result })[]; approvedAt?: Date };
  replacement?: string; // el que está en vigor, si este se corrigió
  registeredHash?: string;
  currentHash?: string;
}
type Hashed = Pick<CertificateDoc, '_id' | 'studentName' | 'courseName' | 'courseDescription' | 'completedTasks'
  | 'professorName' | 'issuer' | 'salt' | 'school' | 'learning' | 'learningApprovedAt' | 'authorisedAt'> & { issuedAt: Date | string; parts?: Part[] };
type Details = Omit<Hashed, '_id' | 'issuer' | 'issuedAt' | 'salt'> & { proposedBy?: string };
interface ForCourse {
  student: Student; course: Course & { school?: Pick<School, 'name'> }; enrollment: Pick<Enrollment, 'completedTasks'>;
}
interface ForProgram {
  student: Student; program: Program; school: School; managerId: string; managerName: string; parts: CertificateDoc[] | null;
}

/**
 * Huella SHA-256 de todo lo que afirma el certificado. El orden de los campos es fijo.
 * La sal aleatoria impide averiguar los datos personales probando nombres contra la huella.
 * La versión 2 añade la escuela y la 3, los cursos de un programa con sus propias huellas.
 * La 4 añade los datos académicos a un certificado de curso o de programa.
 * La 5 añade cuándo aprobó la escuela esos datos y la 6, cuándo aprobó la Comisión una microcredencial.
 * Los certificados anteriores conservan la suya de siempre.
 */
export function hashCertificate(c: Hashed) {
  const parts = (c.parts || []).map(({ certificateId, courseName, hash }) => [certificateId, courseName, hash]);
  const { learning, learningApprovedAt, authorisedAt } = c;
  const version = authorisedAt ? 6 : learning ? (learningApprovedAt ? 5 : 4) : parts.length ? 3 : c.school ? 2 : 1;
  return createHash('sha256').update(JSON.stringify([
    `certificado-v${version}`, c._id, c.studentName, c.courseName, c.courseDescription,
    c.completedTasks, c.professorName, c.issuer, new Date(c.issuedAt).toISOString(), c.salt,
    ...(version > 1 ? [c.school ?? null] : []),
    ...(version > 2 ? [parts] : []),
    ...(learning ? [valuesOf(learning)] : []),
    ...(version > 4 ? [learningApprovedAt ? new Date(learningApprovedAt).toISOString() : null] : []),
    ...(version > 5 ? [new Date(authorisedAt!).toISOString()] : []),
  ])).digest('hex');
}

/** Los de programa y los de microcredencial solo valen con la firma del rectorado. */
const needsApproval = ({ parts, authorisedAt }: Pick<CertificateDoc, 'authorisedAt'> & { parts?: Part[] }) => Boolean(parts?.length || authorisedAt);

export function createCertificateService({ ledger, credentials, issuerName }: {
  ledger: Ledger; credentials: { revoke(id: string): PromiseLike<unknown> }; issuerName: string;
}) {
  /** Registra un certificado pendiente, o su propuesta si necesita otra firma. Se puede repetir sin riesgo si un intento falló a medias. */
  async function register(certificate: CertificateDoc) {
    const existing = await ledger.read(certificate._id);
    if (existing && existing.hash !== certificate.hash) {
      throw new Error(`La huella registrada de ${certificate._id} no coincide`);
    }
    const proposal = needsApproval(certificate);
    let tx: { txId?: string } = {};
    if (!existing) {
      try {
        tx = await ledger[proposal ? 'propose' : 'issue'](certificate._id, certificate.hash);
      } catch (error) {
        // Otra petición simultánea pudo registrarlo antes: si es el mismo, no hay error.
        const entry = await ledger.read(certificate._id).catch(() => null);
        if (entry?.hash !== certificate.hash) throw error;
      }
    }
    return Certificate.findOneAndUpdate(
      { _id: certificate._id, status: 'pending' },
      { status: proposal ? 'proposed' : 'issued', ...(tx.txId && { ledgerTx: tx.txId }) },
      { returnDocument: 'after' },
    ).lean();
  }

  /** Emite el certificado, o reintenta el registro si quedó pendiente. Devuelve null si ya estaba emitido. */
  async function create(student: Student, courseId: Types.ObjectId, details: Details) {
    const current = { studentId: student._id, courseId, active: true };
    let certificate = await Certificate.findOne(current).lean();
    if (!certificate) {
      const data = {
        ...current,
        ...details,
        _id: randomUUID(),
        issuer: issuerName,
        issuedAt: new Date(),
        salt: randomBytes(16).toString('hex'),
      };
      try {
        certificate = (await Certificate.create({ ...data, hash: hashCertificate(data) })).toObject();
      } catch (error) {
        if (!isDuplicate(error)) throw error; // otra petición simultánea lo acaba de crear
        certificate = await Certificate.findOne(current).lean();
      }
    }
    if (!certificate) throw new Error('El certificado ha cambiado mientras se emitía');
    return certificate.status === 'pending' ? register(certificate) : null;
  }

  /** Lo que diría ahora el certificado de un curso. Falla si todavía no se puede emitir. */
  function forCourse({ student, course, enrollment }: ForCourse) {
    if (enrollment.completedTasks < course.tasks) {
      throw new AppError(409, 'El alumno todavía no ha completado todas las tareas.');
    }
    if (course.micro && !course.authorised) throw new AppError(409, 'La Comisión todavía no ha aprobado esta microcredencial.');
    return {
      studentName: student.displayName ?? '',
      courseName: course.name,
      courseDescription: course.description,
      completedTasks: enrollment.completedTasks,
      professorName: course.professorName,
      ...(course.school && { school: course.school.name }),
      ...inUse(course),
      ...(course.micro && { proposedBy: course.professorId }),
    };
  }

  /** Emite el certificado de un curso. El de una microcredencial queda propuesto al rectorado. */
  const issue = async (request: ForCourse) => create(request.student, request.course._id, forCourse(request));

  /** Comprueba en el registro los certificados de curso que forman un programa. */
  const checkParts = (parts: Part[]): Promise<CheckedPart[]> => Promise.all(parts.map(async (part) => ({
    ...part, result: (await verify(part.certificateId)).result,
  })));

  async function requireValid(parts: Part[]) {
    const checked = await checkParts(parts);
    if (checked.some(({ result }) => result === 'unavailable')) throw new Error('El registro no responde');
    if (checked.some(({ result }) => result !== 'valid')) {
      throw new AppError(409, 'Alguno de sus certificados de curso no es fiable o no está en vigor.');
    }
  }

  /** Lo que diría ahora el certificado de un programa. "parts" son los certificados de sus cursos. */
  async function forProgram({ student, program, school, managerId, managerName, parts }: ForProgram) {
    if (!parts?.length) throw new AppError(409, 'El alumno todavía no ha completado el programa.');
    if (parts.some(({ studentName }) => studentName !== student.displayName)) {
      throw new AppError(409, 'Alguno de sus certificados de curso está a otro nombre. Hay que revocarlo y emitir otro antes.');
    }
    const included = parts.map(({ _id, courseName, hash }) => ({ certificateId: _id, courseName, hash }));
    await requireValid(included);
    const learning = totalOf(parts);
    return {
      studentName: student.displayName ?? '',
      courseName: program.name,
      courseDescription: program.description,
      completedTasks: parts.length,
      professorName: managerName,
      school: school.name,
      proposedBy: managerId,
      parts: included,
      ...(learning && { learning }),
    };
  }

  /** Propone al rectorado el certificado de un programa. */
  const proposeProgram = async (request: ForProgram) => create(request.student, request.program._id, await forProgram(request));

  /** Lo que ve el rectorado antes de decidir: si los datos son los propuestos y cómo está cada curso. */
  async function review(certificate: CertificateDoc) {
    const [entry, parts] = await Promise.all([ledger.read(certificate._id), checkParts(certificate.parts)]);
    return { intact: entry?.hash === hashCertificate(certificate), parts };
  }

  async function decide(certificate: CertificateDoc, approver: Approver, details: Partial<CertificateDoc>) {
    await Certificate.updateOne(
      { _id: certificate._id, status: 'proposed' },
      { ...details, approverName: approver.name, decidedAt: new Date() },
    );
  }

  /** Segunda firma. Si un intento anterior llegó al registro pero no se guardó aquí, se completa. */
  async function approve(certificate: CertificateDoc, approver: Approver) {
    if (certificate.status !== 'proposed') throw new AppError(409, 'Esta propuesta ya está resuelta.');
    if (certificate.proposedBy === approver.userId) {
      throw new AppError(409, 'No puedes aprobar una propuesta tuya: debe hacerlo otra persona del rectorado.');
    }
    const entry = await ledger.read(certificate._id);
    if (!entry || entry.hash !== hashCertificate(certificate)) {
      throw new AppError(409, 'Los datos no coinciden con los que propuso la escuela. No se puede aprobar.');
    }
    if (entry.status === 'REJECTED') throw new AppError(409, 'En el registro consta como rechazada. Recházala para terminar.');
    let tx: { txId?: string } = {};
    if (entry.status === 'PROPOSED') {
      await requireValid(certificate.parts);
      tx = await ledger.approve(certificate._id, entry.hash);
    }
    await decide(certificate, approver, { status: 'issued', ...(tx.txId && { approvalTx: tx.txId }) });
  }

  async function reject(certificate: CertificateDoc, approver: Approver, reason: string) {
    if (certificate.status !== 'proposed') throw new AppError(409, 'Esta propuesta ya está resuelta.');
    const entry = await ledger.read(certificate._id);
    if (entry?.status === 'ISSUED') throw new AppError(409, 'En el registro consta como aprobada. Apruébala para terminar.');
    if (entry?.status === 'PROPOSED') await ledger.reject(certificate._id);
    await decide(certificate, approver, { status: 'rejected', active: false, revocationReason: reason });
  }

  /** Con "corrected", se revoca para emitir otro: quien compruebe este verá el que esté en vigor. */
  async function revoke(certificate: CertificateDoc, reason: string, corrected = false) {
    if (certificate.status !== 'issued') {
      throw new AppError(409, 'Solo se puede revocar un certificado ya registrado.');
    }
    // Si un intento anterior revocó en el registro pero no llegó a guardarse aquí, se completa.
    const entry = await ledger.read(certificate._id);
    if (entry?.status !== 'REVOKED') await ledger.revoke(certificate._id);
    await credentials.revoke(certificate._id);
    await Certificate.updateOne(
      { _id: certificate._id },
      { status: 'revoked', active: false, revokedAt: new Date(), revocationReason: reason, ...(corrected && { corrected }) },
    );
  }

  /** El certificado en vigor que sustituye a uno corregido. También se comprueba en el registro. */
  async function replacementOf({ corrected, studentId, courseId }: CertificateDoc) {
    const next = corrected && await Certificate.findOne({ studentId, courseId, status: 'issued', active: true }).lean();
    return next && (await verify(next._id)).result === 'valid' ? { replacement: next._id } : {};
  }

  /** El registro es la fuente de verdad: lo que diga prevalece sobre MongoDB. */
  async function verify(id: string): Promise<Verification> {
    const certificate = await Certificate.findById(id).lean();
    if (!certificate) return { result: 'not-found' };

    let entry;
    try {
      entry = await ledger.read(id);
    } catch (error) {
      console.error('No se pudo consultar el registro:', messageOf(error));
      return { result: 'unavailable' };
    }
    if (!entry) return { result: certificate.status === 'pending' ? 'pending' : 'altered' };
    const currentHash = hashCertificate(certificate);
    if (entry.hash !== currentHash) {
      return { result: 'altered', registeredHash: entry.hash, currentHash };
    }
    // Sin la aprobación no es un certificado: no se muestran sus datos.
    if (entry.status === 'PROPOSED') return { result: 'proposed' };
    if (entry.status === 'REJECTED') return { result: 'rejected' };
    if (entry.status === 'REVOKED') return { result: 'revoked', certificate, ...await replacementOf(certificate) };
    if (!needsApproval(certificate)) return { result: 'valid', certificate };
    // Si se registró sin la firma del rectorado, no vale, aunque la huella coincida.
    if (!entry.approvedAt) return { result: 'unapproved' };

    // Un programa vale lo que valen sus cursos: si uno se revoca después, hay que avisarlo.
    const parts = await checkParts(certificate.parts);
    const checked = { ...certificate, parts, approvedAt: entry.approvedAt };
    if (parts.some((part) => part.result === 'unavailable')) return { result: 'unavailable' };
    return { result: parts.every((part) => part.result === 'valid') ? 'valid' : 'affected', certificate: checked };
  }

  return { create, forCourse, forProgram, issue, proposeProgram, review, approve, reject, revoke, verify };
}

export type CertificateService = ReturnType<typeof createCertificateService>;
