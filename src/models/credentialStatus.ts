import { Schema } from 'mongoose';
import { define } from './define.ts';

/*
 * Posición de cada credencial en la lista pública de revocación. Se conserva aunque el alumno
 * borre su cuenta: si no, una credencial revocada volvería a parecer válida. No tiene datos personales.
 */
export const CredentialStatus = define<{ _id: number; certificateId: string; revoked: boolean }>('CredentialStatus', new Schema({
  _id: Number,
  certificateId: { type: String, required: true, unique: true },
  revoked: { type: Boolean, default: false },
}));
