'use strict';

/** Error previsto, con un mensaje que se puede mostrar a la persona usuaria. */
class AppError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

module.exports = { AppError };
