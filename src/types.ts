import type { Types } from 'mongoose';
import type { Lang } from './i18n/index.ts';
import type { Mode } from './learning.ts';

type Id = Types.ObjectId;
export type Role = 'student' | 'professor';
export interface User { id: string; username: string; email: string; role: Role }

export interface Degree { _id: Id; name: string }
export interface School { _id: Id; code: string; name: string; degrees: Degree[] }
export interface Staff {
  _id: Id; schoolId: Id; email: string; name: string; manager: boolean; userId?: string; addedBy?: string;
}
/** Rectorado, que firma certificados, o Comisión de Títulos Propios, que aprueba microcredenciales. */
export interface Approver { _id: Id; email: string; name: string; userId?: string; commission?: boolean }
export interface Student {
  _id: string; username: string; email: string; displayName?: string; degreeId?: Id;
  nameConfirmed?: boolean; nameRequest?: { name: string; rejected?: boolean };
}
/** Enlace con el que un alumno enseña algunos de sus certificados. */
export interface Share {
  _id: string; studentId: string; certificateIds: string[]; audience: string; expiresAt: Date; views: number; lastViewAt?: Date;
}
/** Carga de trabajo, resultados y evaluación. Los programas solo tienen horas y créditos. */
export interface Learning {
  hours: number; ects?: number; level?: number; mode?: Mode; assessment?: string; outcomes: string[];
}
export interface Course {
  _id: Id; name: string; description: string; website?: string; tasks: number;
  learning?: Learning; // los que propone el profesor; los certificados solo llevan los aprobados
  learningSentAt?: Date; learningReturned?: string; approved?: { learning: Learning; by: string; byId?: string; at: Date };
  micro?: boolean; // microcredencial: además de la escuela, la aprueba la Comisión, y solo por un tiempo
  authorised?: { learning: Learning; endorsedAt: Date; by: string; at: Date; until: Date };
  renewalAt?: Date; returnedByCommission?: boolean;
  schoolId?: Id; degreeIds: Id[]; professorId: string; professorName: string;
  moodle?: { id: number; name: string; syncedAt: Date }; // curso de Moodle del que salen los alumnos y su avance
}
export interface Program {
  _id: Id; schoolId: Id; name: string; description: string; degreeId?: Id | null;
  required: Id[]; optional: Id[]; optionalCount: number;
}
export interface Enrollment { _id: Id; studentId: string; courseId: Id; completedTasks: number }
export interface Invitation { _id: Id; courseId: Id; email: string; name: string; completedTasks?: number }

export interface Part { certificateId: string; courseName: string; hash: string }
export type CertificateStatus = 'pending' | 'proposed' | 'issued' | 'rejected' | 'revoked';
/** Lo que se ve en el documento. Antes de emitirlo, como vista previa, aún no hay huella ni fecha. */
export interface Diploma {
  studentName: string; courseName: string; courseDescription: string; professorName: string;
  school?: string; parts?: { courseName: string }[]; issuedAt?: Date; hash?: string; status?: CertificateStatus;
  learning?: Learning; learningApprovedAt?: Date; // sin fecha, los declaró el profesor y la escuela no los revisó
  authorisedAt?: Date; // solo en las microcredenciales: cuándo la aprobó la Comisión
}
export interface Certificate extends Diploma {
  _id: string; studentId: string; courseId: Id; completedTasks: number; parts: Part[];
  issuer: string; issuedAt: Date; salt: string; hash: string; ledgerTx?: string; status: CertificateStatus;
  proposedBy?: string; approverName?: string; decidedAt?: Date; approvalTx?: string;
  revokedAt?: Date; revocationReason?: string; active: boolean;
  corrected?: boolean; // se revocó para emitir otro con los datos corregidos
}

export type Action = 'created' | 'edited' | 'assigned' | 'imported' | 'synced' | 'enrolled' | 'left' | 'progress' | 'issued' | 'revoked' | 'renamed'
  | 'programCreated' | 'programEdited' | 'proposed' | 'approved' | 'rejected' | 'detailsApproved' | 'detailsReturned'
  | 'authorised' | 'microReturned' | 'renewalAsked' | 'corrected';
export interface Activity {
  _id: Id; courseId: Id; action: Action; professorName?: string; studentId?: string; certificateId?: string;
  from?: number; to?: number; at: Date;
}
export type ActivityEntry = Omit<Activity, '_id' | 'courseId' | 'at' | 'professorName'>;

/** Un aviso por correo: el contenido, sin dar formato, y cuándo toca enviarlo. */
export interface Mail {
  _id: Id; to: string; lang: Lang; subject: string; lines: string[]; label: string; path: string;
  course?: string; // el del certificado que anuncia
  reason?: string; items?: { count: number; text: string; where?: string; path: string }[];
  attempts: number; nextAt: Date; sentAt?: Date; createdAt: Date;
}
export interface Recipient { _id: string; lang?: Lang; muted?: boolean; digestAt?: Date }

export type LedgerStatus = 'PROPOSED' | 'ISSUED' | 'REJECTED' | 'REVOKED';
export interface LedgerRecord { hash: string; status: LedgerStatus; approvedAt?: Date }
/** Registro de huellas: Fabric o, en la demo, MongoDB. */
export interface Ledger {
  kind: 'fabric' | 'local';
  issue(id: string, hash: string): Promise<{ txId: string }>;
  propose(id: string, hash: string): Promise<{ txId: string }>;
  approve(id: string, hash: string): Promise<{ txId: string }>;
  reject(id: string): Promise<unknown>;
  revoke(id: string): Promise<unknown>;
  read(id: string): Promise<LedgerRecord | null>;
  close(): Promise<void>;
}
