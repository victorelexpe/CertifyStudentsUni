/* Revisa la instalación pieza por pieza y explica cómo arreglar lo que falle. No cambia nada. */
import { X509Certificate } from 'node:crypto';
import fs from 'node:fs';
import mongoose from 'mongoose';
import { loadConfig, type Config } from '../src/config.ts';
import { messageOf } from '../src/errors.ts';
import { Approver, School, Staff } from '../src/models/index.ts';
import { createFabricLedger } from '../src/services/fabricLedger.ts';
import { verifyMail } from '../src/services/mailer.ts';
import { createMoodle } from '../src/services/moodle.ts';
import { readMetadata } from '../src/services/saml.ts';

let failures = 0;
type Outcome = string | { warning: string };
/** Ejecuta una comprobación. Devuelve lo que se muestra; si falla, añade el consejo. */
async function step(name: string, work: () => Promise<Outcome> | Outcome, advice: string) {
  try {
    const result = await work();
    console.log(typeof result === 'string' ? `  bien   ${name}: ${result}` : `  aviso  ${name}: ${result.warning}`);
  } catch (error) {
    failures += 1;
    console.log(`  FALLA  ${name}: ${messageOf(error)}\n         ${advice}`);
  }
}
const days = (date: Date) => Math.floor((date.getTime() - Date.now()) / 86_400_000);
const reach = async (url: string) => {
  const response = await fetch(url, { signal: AbortSignal.timeout(10_000), redirect: 'manual' }).catch((error) => {
    throw new Error(`no se llega a ${url} (${error.cause?.code ?? messageOf(error)})`);
  });
  if (response.status >= 500) throw new Error(`${url} responde ${response.status}`);
  return response;
};

async function database({ mongoUri }: Config) {
  await step('Base de datos', async () => {
    await mongoose.connect(mongoUri, { serverSelectionTimeoutMS: 5_000 });
    const { version } = await mongoose.connection.db!.admin().serverInfo();
    return `MongoDB ${version}`;
  }, 'Revisa MONGODB_URI en app.env y que MongoDB esté en marcha.');
  if (mongoose.connection.readyState !== 1) return;
  await step('Escuelas', async () => {
    const [schools, managers] = await Promise.all([School.countDocuments(), Staff.countDocuments({ manager: true })]);
    return schools ? `${schools}. Responsables: ${managers}` : { warning: 'ninguna todavía. Añade la primera con ./certificados escuela' };
  }, 'No se han podido leer.');
  await step('Rectorado', async () => {
    const people = await Approver.countDocuments({ commission: { $ne: true } });
    return people ? `personas que firman: ${people}` : { warning: 'nadie puede firmar programas ni microcredenciales. Añade a alguien con ./certificados rectorado' };
  }, 'No se ha podido leer.');
}

async function access(config: Config) {
  if (config.authMode === 'demo') {
    await step('Acceso', () => { throw new Error('el modo demo deja entrar sin contraseña'); }, 'Cambia AUTH_MODE en app.env a saml o keyrock.');
  } else if (config.authMode === 'saml') {
    await step('Acceso con la cuenta de la universidad', () => {
      const { entityId, certificates } = readMetadata(fs.readFileSync(config.saml.metadataFile, 'utf8'));
      const left = Math.max(...certificates.map((value) => days(new Date(new X509Certificate(Buffer.from(value, 'base64')).validTo))));
      if (left < 30) return { warning: left < 0 ? 'el certificado de los metadatos ha caducado. Pide unos nuevos' : `el certificado de los metadatos caduca en ${left} días` };
      return `${entityId}. Nuestros metadatos están en ${config.publicUrl}/auth/saml/metadata`;
    }, 'Pide los metadatos SAML al servicio informático y guárdalos en config/idp-metadata.xml.');
  } else {
    await step('Acceso con Keyrock', async () => { await reach(config.keyrock.url); return config.keyrock.url; }, 'Revisa KEYROCK_URL en app.env.');
  }
}

async function registry(config: Config) {
  if (config.ledgerMode === 'local') {
    console.log('  aviso  Registro: en la base de datos, sin blockchain. Vale para un piloto: quien controle este servidor podría alterarlo');
    return;
  }
  await step('Registro en Fabric', async () => {
    const ledger = await createFabricLedger(config.fabric);
    try {
      await ledger.read('revision');
    } finally {
      ledger.close();
    }
    return `canal ${config.fabric.channel}, contrato ${config.fabric.chaincode}`;
  }, 'Revisa las variables FABRIC_ de app.env, las credenciales de config/fabric y que se llegue a los nodos.');
}

async function main() {
  console.log('Revisión de la instalación\n');
  let config: Config | undefined;
  await step('Configuración', () => { config = loadConfig(); return config.publicUrl; }, 'Corrige app.env.');
  if (!config) return;
  const { publicUrl, secureCookies, credentialKeyFile, issuerLegalId, moodle, mail } = config;
  await Promise.all([database(config), access(config), registry(config),
    step('Dirección pública', async () => {
      if (!secureCookies) throw new Error('no usa https');
      try {
        return (await reach(`${publicUrl}/health`)).ok ? 'responde por HTTPS' : { warning: 'responde, pero no es esta aplicación' };
      } catch (error) {
        return { warning: `${messageOf(error)} desde el propio servidor. Compruébala desde un navegador` };
      }
    }, 'Cambia PUBLIC_URL en app.env: sin HTTPS, la sesión no está protegida.'),
    step('Clave de las credenciales digitales', () => (fs.existsSync(credentialKeyFile) ? 'guardada, y se incluye en las copias'
      : { warning: 'todavía no existe. Se crea la primera vez que hace falta' }), 'No se ha podido leer.'),
    step('Europass', () => (issuerLegalId ? `NIF ${issuerLegalId}` : { warning: 'apagado. Necesita ISSUER_LEGAL_ID' }), ''),
    step('Correo', async () => {
      if (!mail.url) return { warning: 'apagado. Necesita SMTP_URL y MAIL_FROM' };
      await verifyMail(mail.url);
      return 'el servidor acepta la conexión. No se ha enviado nada';
    }, 'Revisa SMTP_URL en app.env: usuario, contraseña, puerto y cifrado.'),
    step('Moodle', async () => {
      if (!moodle.url) return { warning: 'apagado. Necesita MOODLE_URL y MOODLE_TOKEN' };
      await createMoodle(moodle).check();
      return moodle.url;
    }, 'Revisa MOODLE_URL y MOODLE_TOKEN, y que el servicio web tenga las funciones del README.'),
  ]);
}

main().catch((error) => { failures += 1; console.error(messageOf(error)); }).finally(async () => {
  await mongoose.disconnect();
  console.log(failures ? `\nHay ${failures} ${failures === 1 ? 'fallo' : 'fallos'} por arreglar.` : '\nNo hay fallos.');
  process.exit(failures ? 1 : 0);
});
