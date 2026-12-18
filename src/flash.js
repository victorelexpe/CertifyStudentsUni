'use strict';

/** Mensaje que se muestra una sola vez, en la página siguiente. */
function flash(req, message, params, kind = 'ok') {
  req.session.flash = { message: req.t(message, params), kind };
}

function showFlash(req, res, next) {
  res.locals.flash = () => {
    const current = req.session.flash;
    delete req.session.flash;
    return current;
  };
  next();
}

module.exports = { flash, showFlash };
