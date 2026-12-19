import { Schema } from 'mongoose';
import { define } from './define.ts';

// Accesos a medio hacer con la cuenta de la universidad. Caducan en minutos.
export const Login = define<{ _id: string; value: string; expiresAt: Date }>('Login', new Schema({
  _id: String,
  value: { type: String, required: true },
  expiresAt: { type: Date, required: true, index: { expireAfterSeconds: 0 } },
}));
