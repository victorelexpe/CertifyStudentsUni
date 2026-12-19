import { Schema } from 'mongoose';
import type { User } from '../types.ts';
import { define } from './define.ts';

// _id es el SHA-256 de la clave de la cookie: leer la base de datos no permite suplantar a nadie.
export const Session = define<{ _id: string; user: User; expiresAt: Date }>('Session', new Schema({
  _id: String,
  user: { type: Schema.Types.Mixed, required: true },
  expiresAt: { type: Date, required: true, index: { expireAfterSeconds: 0 } },
}));
