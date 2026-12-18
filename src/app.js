'use strict';
const path = require('node:path');
const express = require('express');
const session = require('express-session');
const { MongoStore } = require('connect-mongo');
const { engine } = require('express-handlebars');
const helmet = require('helmet');
const morgan = require('morgan');
const mongoose = require('mongoose');

const { createCertificateService } = require('./services/certificates');
const { createKeyrock } = require('./services/keyrock');
const { formatDate } = require('./services/pdf');
const { AppError } = require('./errors');
const { sol } = require('../public/sol');
const { showFlash } = require('./flash');
const { csrf, requireRole } = require('./middleware/security');
const { authRoutes } = require('./routes/auth');
const { studentRoutes } = require('./routes/student');
const { professorRoutes } = require('./routes/professor');
const { publicRoutes } = require('./routes/public');

const root = path.join(__dirname, '..');

function createApp({ config, ledger, quiet = false }) {
  const app = express();
  const certificates = createCertificateService({ ledger, issuerName: config.issuerName });
  const keyrock = createKeyrock(config.keyrock, `${config.publicUrl}/auth/callback`);

  if (config.secureCookies) app.set('trust proxy', 1);
  app.engine('handlebars', engine({
    helpers: {
      date: formatDate,
      eq: (a, b) => a === b,
      sol,
      long: (value) => (String(value || '').length > 24 ? 'largo' : ''),
      cells: (done, total) => (total > 12 ? [] : Array.from({ length: total }, (_, i) => i < done)),
      plural: (count, one, many) => `${count} ${count === 1 ? one : many}`,
    },
  }));
  app.set('view engine', 'handlebars');
  app.set('views', path.join(root, 'views'));

  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        scriptSrc: ["'self'"],
        styleSrc: ["'self'"],
        // Con http://localhost no se puede forzar https.
        upgradeInsecureRequests: config.secureCookies ? [] : null,
      },
    },
    strictTransportSecurity: config.secureCookies,
  }));
  // Solo ruta y método: las consultas pueden llevar códigos de OAuth.
  if (!quiet) {
    morgan.token('path', (req) => req.originalUrl.split('?')[0]);
    app.use(morgan(':method :path :status :response-time ms'));
  }
  app.use(express.static(path.join(root, 'public')));
  app.use(express.urlencoded({ extended: false, limit: '300kb', parameterLimit: 5000 }));
  app.use(session({
    name: 'certify.sid',
    secret: config.sessionSecret,
    resave: false,
    saveUninitialized: false,
    store: MongoStore.create({ client: mongoose.connection.getClient(), ttl: 8 * 60 * 60 }),
    cookie: { httpOnly: true, sameSite: 'lax', secure: config.secureCookies, maxAge: 8 * 60 * 60 * 1000 },
  }));
  app.use((req, res, next) => {
    res.locals.user = req.session.user;
    res.locals.section = req.path.startsWith('/verify') ? 'verify'
      : req.path.startsWith('/student/certificates') ? 'certificates' : 'courses';
    res.locals.isDemo = config.authMode === 'demo';
    res.locals.isLocalLedger = ledger.kind === 'local';
    res.locals.issuerName = config.issuerName;
    next();
  });
  app.use(showFlash);
  app.use(csrf);

  app.use('/', publicRoutes({ config, certificates }));
  app.use('/auth', authRoutes({ config, keyrock }));
  app.use('/student', requireRole('student'), studentRoutes());
  app.use('/professor', requireRole('professor'), professorRoutes({ certificates }));

  app.use((req, res) => {
    res.status(404).render('error', { title: 'Página no encontrada', message: 'La página que buscas no existe.' });
  });
  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    const status = error.name === 'CastError' ? 404 : error.status || 500;
    if (status === 500) console.error(error);
    const message = error instanceof AppError
      ? error.message
      : status === 404 ? 'No se ha encontrado lo que buscas.' : 'Ha ocurrido un error inesperado.';
    return res.status(status).render('error', { title: 'No se ha podido completar', message });
  });

  return app;
}

module.exports = { createApp };
