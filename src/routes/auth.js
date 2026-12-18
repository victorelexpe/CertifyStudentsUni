'use strict';
const { randomBytes } = require('node:crypto');
const { Router } = require('express');
const Student = require('../models/student');
const { acceptInvitations } = require('../services/roster');
const { claimStaff } = require('../services/staff');
const demoUsers = require('../demoUsers');
const { roleOf } = require('../services/keyrock');
const { sameText } = require('../middleware/security');
const { AppError } = require('../errors');

const regenerate = (req) => new Promise((resolve, reject) => {
  req.session.regenerate((error) => (error ? reject(error) : resolve()));
});

/** Inicia una sesión nueva: cambiar el identificador evita la fijación de sesión. */
async function signIn(req, user) {
  if (user.role === 'student') {
    await Student.updateOne(
      { _id: user.id },
      { username: user.username, email: user.email },
      { upsert: true },
    );
    await acceptInvitations(user);
  } else {
    await claimStaff(user);
  }
  await regenerate(req);
  req.session.user = user;
}

function authRoutes({ config, keyrock }) {
  const router = Router();

  if (config.authMode === 'demo') {
    router.post('/demo', async (req, res) => {
      const user = demoUsers.find(({ id }) => id === req.body.userId);
      if (!user) throw new AppError(400, 'Cuenta de demostración desconocida.');
      await signIn(req, user);
      res.redirect('/');
    });
  } else {
    router.get('/login', (req, res) => {
      req.session.oauthState = randomBytes(24).toString('hex');
      res.redirect(keyrock.authorizeUrl(req.session.oauthState));
    });

    router.get('/callback', async (req, res) => {
      const expected = req.session.oauthState;
      delete req.session.oauthState; // de un solo uso
      if (!sameText(req.query.state, expected) || typeof req.query.code !== 'string') {
        throw new AppError(400, 'No se ha podido completar el inicio de sesión. Inténtalo de nuevo.');
      }
      let account;
      try {
        account = await keyrock.fetchUser(req.query.code);
      } catch (error) {
        console.error('Fallo al iniciar sesión con Keyrock:', error.message);
        throw new AppError(502, 'El servicio de identidad no está disponible. Inténtalo más tarde.');
      }
      const role = roleOf(account);
      if (!role) throw new AppError(403, 'Tu cuenta no tiene asignado el rol Student o Professor.');
      await signIn(req, { id: account.id, username: account.username, email: account.email, role });
      res.redirect('/');
    });
  }

  router.post('/logout', (req, res, next) => {
    req.session.destroy((error) => (error ? next(error) : res.clearCookie('certify.sid').redirect('/')));
  });

  return router;
}

module.exports = { authRoutes };
