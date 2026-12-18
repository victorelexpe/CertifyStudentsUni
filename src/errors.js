'use strict';

/** Error previsto, con un mensaje que se puede mostrar a la persona usuaria. */
class AppError extends Error {
  constructor(status, message, params) {
    super(message);
    this.status = status;
    this.params = params; // datos que se insertan en el mensaje, una vez traducido
  }
}

module.exports = { AppError };
