'use strict';

// Cuentas ficticias, disponibles solo con AUTH_MODE=demo.
module.exports = [
  { id: 'demo-responsable', username: 'Elena Vega', email: 'elena.vega@example.com', role: 'professor', manager: true },
  { id: 'demo-rectorado', username: 'Isabel Montes', email: 'isabel.montes@example.com', role: 'professor', approver: true },
  { id: 'demo-profesora', username: 'Carmen Ruiz', email: 'carmen.ruiz@example.com', role: 'professor' },
  { id: 'demo-profesor', username: 'Javier Soto', email: 'javier.soto@example.com', role: 'professor' },
  { id: 'demo-ana', username: 'ana.garcia', email: 'ana.garcia@example.com', role: 'student' },
  { id: 'demo-luis', username: 'luis.martin', email: 'luis.martin@example.com', role: 'student' },
];
