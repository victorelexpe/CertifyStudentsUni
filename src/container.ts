import mongoose from 'mongoose';
import { loadConfig, type Config } from './config.ts';
import { messageOf } from './errors.ts';
import type { Ledger } from './types.ts';
import { createCertificateService } from './services/certificates.ts';
import { createCredentialService } from './services/credentials.ts';
import { createKeyrock } from './services/keyrock.ts';
import { createMoodle } from './services/moodle.ts';
import { createNotices } from './services/notices.ts';
import { createSaml } from './services/saml.ts';

/** Servicios de la aplicación, creados una sola vez al arrancar. */
export function build(config: Config, ledger: Ledger) {
  const credentials = createCredentialService({ config });
  return {
    config,
    ledger,
    credentials,
    certificates: createCertificateService({ ledger, credentials, issuerName: config.issuerName }),
    keyrock: createKeyrock(config.keyrock, `${config.publicUrl}/auth/callback`),
    saml: config.authMode === 'saml' ? createSaml(config.saml, config.publicUrl) : null,
    moodle: config.moodle.url ? createMoodle(config.moodle) : null,
    notices: createNotices(config),
  };
}

// Next compila las páginas por separado: lo que comparten tiene que estar en el ámbito global.
const shared = globalThis as typeof globalThis & { certify?: ReturnType<typeof build> };

export function container() {
  if (!shared.certify) throw new Error('La aplicación no ha terminado de arrancar');
  return shared.certify;
}

/** Valida la configuración y abre las conexiones. */
async function connect() {
  const config = loadConfig();
  await mongoose.connect(config.mongoUri, { serverSelectionTimeoutMS: 5_000 });
  await import('./models/index.ts');
  await Promise.all(Object.values(mongoose.models).map((model) => model.init())); // índices únicos
  const ledger = config.ledgerMode === 'fabric'
    ? await (await import('./services/fabricLedger.ts')).createFabricLedger(config.fabric)
    : (await import('./services/localLedger.ts')).createLocalLedger();
  return build(config, ledger);
}

/** Arranca una sola vez. Es mejor no atender a nadie que atender mal configurado. */
export async function start() {
  if (shared.certify) return;
  try {
    shared.certify = await connect();
  } catch (error) {
    console.error(`No se pudo iniciar: ${messageOf(error)}`);
    process.exit(1);
  }
  shared.certify.notices.start();
  const { publicUrl, authMode, ledgerMode } = shared.certify.config;
  console.log(`upmCertificados en ${publicUrl} (acceso: ${authMode}, registro: ${ledgerMode})`);
}
