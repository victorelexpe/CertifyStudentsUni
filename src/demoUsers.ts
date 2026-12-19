
// Cuentas ficticias, disponibles solo con AUTH_MODE=demo.
import type { User } from './types.ts';

export const demoUsers: (User & { manager?: boolean; approver?: boolean; commission?: boolean })[] = [
  { id: 'demo-responsable', username: 'Elena Vega', email: 'elena.vega@example.com', role: 'professor', manager: true },
  { id: 'demo-rectorado', username: 'Isabel Montes', email: 'isabel.montes@example.com', role: 'professor', approver: true },
  { id: 'demo-comision', username: 'Andrés Molina', email: 'andres.molina@example.com', role: 'professor', commission: true },
  { id: 'demo-profesora', username: 'Carmen Ruiz', email: 'carmen.ruiz@example.com', role: 'professor' },
  { id: 'demo-profesor', username: 'Javier Soto', email: 'javier.soto@example.com', role: 'professor' },
  { id: 'demo-ana', username: 'ana.garcia', email: 'ana.garcia@example.com', role: 'student' },
  { id: 'demo-luis', username: 'luis.martin', email: 'luis.martin@example.com', role: 'student' },
  { id: 'demo-marta', username: 'marta.leon', email: 'marta.leon@example.com', role: 'student' },
];
