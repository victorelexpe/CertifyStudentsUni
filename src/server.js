'use strict';
const mongoose = require('mongoose');
const { loadConfig } = require('./config');
const { createApp } = require('./app');

async function start(env = process.env) {
  const config = loadConfig(env);
  await mongoose.connect(config.mongoUri, { serverSelectionTimeoutMS: 5_000 });
  await Promise.all(Object.values(mongoose.models).map((model) => model.init())); // índices únicos

  const ledger = config.ledgerMode === 'fabric'
    ? await require('./services/fabricLedger').createFabricLedger(config.fabric)
    : require('./services/localLedger').createLocalLedger();

  const server = createApp({ config, ledger }).listen(config.port, (error) => {
    if (error) {
      console.error(`No se pudo abrir el puerto ${config.port}: ${error.message}`);
      process.exit(1);
    }
    console.log(`upmCertificados en ${config.publicUrl} (acceso: ${config.authMode}, registro: ${config.ledgerMode})`);
  });

  async function stop() {
    server.close();
    server.closeAllConnections();
    await ledger.close();
    await mongoose.disconnect();
  }
  return { config, ledger, stop };
}

if (require.main === module) {
  start().then(({ stop }) => {
    for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => stop().then(() => process.exit(0)));
  }).catch((error) => {
    console.error(`No se pudo iniciar: ${error.message}`);
    process.exit(1);
  });
}

module.exports = { start };
