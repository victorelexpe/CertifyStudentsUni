/*
 * Asistente de instalación: pregunta lo necesario y escribe la configuración. Lo lanza ./certificados instalar,
 * dentro de la imagen y con la carpeta de la instalación en el directorio que recibe.
 */
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { loadConfig } from '../src/config.ts';
import { isAppError, messageOf } from '../src/errors.ts';
import { translate } from '../src/i18n/index.ts';
import { readMetadata } from '../src/services/saml.ts';
import { email, personName, text } from '../src/validation.ts';

const [folder, image] = process.argv.slice(2);
const lines = createInterface({ input: process.stdin, output: process.stdout, terminal: process.stdin.isTTY });
const input = lines[Symbol.asyncIterator]();

/** Pregunta hasta que la respuesta vale. "check" devuelve el valor o lanza un error que se muestra. */
async function ask(question: string, { initial = '', check = (value: string) => value }: { initial?: string; check?: (value: string) => string | Promise<string> } = {}) {
  for (;;) {
    process.stdout.write(`${question}${initial && ` [${initial}]`}: `);
    const { value, done } = await input.next();
    if (done) throw new Error('La instalación se ha interrumpido. No se ha guardado nada.');
    try {
      const answer = value.trim() || initial;
      if (/['\r\n]/.test(answer)) throw new Error('No puede llevar comillas simples.');
      return await check(answer);
    } catch (error) {
      console.log(`  ${isAppError(error) ? translate('es', error.message, error.params) : messageOf(error)}`);
    }
  }
}
async function choose(question: string, options: string[]) {
  console.log(`\n${question}`);
  options.forEach((option, index) => console.log(`  ${index + 1}. ${option}`));
  return Number(await ask('Elige un número', {
    initial: '1', check: (value) => { if (!options[Number(value) - 1]) throw new Error(`Escribe un número del 1 al ${options.length}.`); return value; },
  }));
}
const filled = (value: string) => { if (!value) throw new Error('Hace falta una respuesta.'); return value; };
const matching = (pattern: RegExp, problem: string, optional = false) => (value: string) => {
  if (!(optional && !value) && !pattern.test(value)) throw new Error(problem);
  return value;
};
const webAddress = (optional = false) => matching(/^https?:\/\/[^\s/]+\S*$/, 'Debe empezar por https://', optional);

/** Entre comillas simples, Docker no cambia nada: ni $ ni #. */
const serialize = (heading: string, values: Record<string, string>) => (
  `${heading}\n${Object.entries(values).map(([name, value]) => `${name}='${value}'`).join('\n')}\n`);

async function saveMetadata(target: string) {
  const address = await ask('Dirección de sus metadatos SAML (vacío si los copiarás tú)', { check: async (value) => {
    if (!value) return value;
    webAddress()(value);
    const response = await fetch(value, { signal: AbortSignal.timeout(15_000) });
    if (!response.ok) throw new Error(`Esa dirección responde ${response.status}.`);
    const xml = await response.text();
    readMetadata(xml);
    fs.writeFileSync(target, xml);
    return value;
  } });
  if (!address) console.log('  Guarda el archivo como config/idp-metadata.xml antes de arrancar.');
}

async function main() {
  if (!folder || !image) throw new Error('Este asistente se ejecuta con ./certificados instalar');
  const files = ['.env', 'app.env'].map((name) => path.join(folder, name));
  if (files.some((file) => fs.existsSync(file))) throw new Error('Ya hay una instalación en esta carpeta. Edita app.env para cambiarla.');
  fs.mkdirSync(path.join(folder, 'config'), { recursive: true });

  console.log('Instalación de certificados. Pulsa Intro para aceptar el valor entre corchetes.\n');
  const domain = await ask('Dominio de la web, sin https:// (localhost para probar)', {
    initial: 'localhost', check: matching(/^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/i, 'Escribe solo el dominio, por ejemplo certificados.ejemplo.es'),
  });
  const proxy = await choose('¿Quién pone el HTTPS?', ['Esta instalación, con un certificado automático', 'Esta instalación, con un certificado que nos dan', 'Un servidor web que ya tenemos, que reenvía al puerto 3001']);
  if (proxy === 2) console.log('  Guárdalo en config/https.crt, con los intermedios, y su clave en config/https.key.');
  const own = await choose('¿Qué base de datos se usa?', ['Una MongoDB incluida en la instalación', 'Una MongoDB que ya tenemos']) === 2;
  const [admin, password] = [randomBytes(24).toString('hex'), randomBytes(24).toString('hex')];
  const port = proxy !== 3 && process.env.PUERTO_HTTPS && process.env.PUERTO_HTTPS !== '443' ? `:${process.env.PUERTO_HTTPS}` : '';
  const app: Record<string, string> = {
    PUBLIC_URL: `https://${domain}${port}`,
    MONGODB_URI: own ? await ask('Dirección de MongoDB', { check: matching(/^mongodb(\+srv)?:\/\/\S+$/, 'Debe empezar por mongodb:// o mongodb+srv://') })
      : `mongodb://certificados:${password}@mongo:27017/certify`,
    ISSUER_NAME: '', ISSUER_LEGAL_ID: '',
  };
  console.log('');
  app.ISSUER_NAME = await ask('Institución que emite los certificados', { initial: 'Universidad Politécnica de Madrid', check: filled });
  app.ISSUER_LEGAL_ID = await ask('Su NIF, para Europass (vacío para dejarlo)');

  const access = await choose('¿Cómo se entra?', ['Con la cuenta de la universidad (SAML)', 'Con Keyrock']);
  if (access === 1) {
    Object.assign(app, { AUTH_MODE: 'saml', SAML_IDP_METADATA_FILE: '/config/idp-metadata.xml' });
    await saveMetadata(path.join(folder, 'config/idp-metadata.xml'));
  } else {
    app.AUTH_MODE = 'keyrock';
    app.KEYROCK_URL = await ask('Dirección de Keyrock', { check: webAddress() });
    app.KEYROCK_CLIENT_ID = await ask('Identificador de la aplicación en Keyrock', { check: filled });
    app.KEYROCK_CLIENT_SECRET = await ask('Su clave secreta', { check: filled });
  }

  const ledger = await choose('¿Dónde se registran las huellas?', [
    'En la base de datos, sin blockchain (para un piloto)', 'En una red Hyperledger Fabric que ya existe',
  ]);
  app.LEDGER_MODE = ledger === 1 ? 'local' : 'fabric';
  if (ledger === 2) {
    app.FABRIC_CHANNEL = await ask('Canal', { initial: 'certificados' });
    app.FABRIC_CHAINCODE = await ask('Contrato', { initial: 'certificados' });
    for (const [prefix, who, dir] of [['FABRIC', 'la escuela', 'escuela'], ['FABRIC_RECTORATE', 'el rectorado', 'rectorado']]) {
      console.log(`\nOrganización de ${who} en Fabric. Copia sus credenciales en config/fabric/${dir}`);
      app[`${prefix}_CRYPTO_PATH`] = `/config/fabric/${dir}`;
      app[`${prefix}_MSP_ID`] = await ask('MSP', { check: filled });
      app[`${prefix}_PEER`] = await ask('Nombre de su nodo', { check: filled });
      app[`${prefix}_PEER_ENDPOINT`] = await ask('Dirección del nodo (equipo:puerto)', { check: matching(/^[^\s:]+:\d+$/, 'Por ejemplo, peer0.ejemplo.es:7051') });
      app[`${prefix}_USER`] = await ask('Usuario que firma', { check: filled });
    }
  }

  console.log('\nOpcional. Deja vacío lo que no vayas a usar: se puede añadir después en app.env.');
  app.SMTP_URL = await ask('Servidor de correo (smtp://usuario:contraseña@servidor:587)', { check: matching(/^smtps?:\/\/[^/\s]\S*$/, 'Debe empezar por smtp:// o smtps://', true) });
  app.MAIL_FROM = app.SMTP_URL && await ask('Remitente', { initial: `Certificados <no-reply@${domain}>`, check: filled });
  app.MOODLE_URL = await ask('Dirección de Moodle', { check: webAddress(true) });
  app.MOODLE_TOKEN = app.MOODLE_URL && await ask('Su token de servicios web', { check: filled });

  console.log('\nPrimera escuela. Deja vacías las siglas para darla de alta más tarde.');
  const people: string[] = [];
  const code = await ask('Siglas', { check: (value) => value && text(value, 'Siglas', 20) });
  if (code) {
    people.push(code, await ask('Nombre de la escuela', { check: (value) => text(value, 'Nombre', 120) }),
      await ask('Responsable (nombre y apellidos)', { check: personName }), await ask('Su correo de la universidad', { check: email }));
    console.log('\nPersona del rectorado que firma los certificados de programa y de microcredencial. No puede firmar lo que ella misma proponga.');
    people.push(await ask('Nombre y apellidos', { check: personName }), await ask('Su correo de la universidad', { check: email }));
  }

  loadConfig(app); // la misma comprobación que hace la aplicación al arrancar
  const stack = {
    IMAGEN: image, DOMINIO: domain, TLS: proxy === 2 ? 'tls /config/https.crt /config/https.key' : '', COMPOSE_PROFILES: [!own && 'mongo', proxy !== 3 && 'https'].filter(Boolean).join(),
    MONGO_ADMIN_PASSWORD: own ? '' : admin, MONGO_APP_PASSWORD: own ? '' : password,
    ...Object.fromEntries(['PUERTO_APP', 'PUERTO_HTTP', 'PUERTO_HTTPS'].flatMap((name) => (process.env[name] ? [[name, process.env[name]!]] : []))),
  };
  const options = { mode: 0o600, flag: 'wx' };
  fs.writeFileSync(files[0], serialize('# Lo que necesita Docker. Las contraseñas de MongoDB solo se aplican la primera vez que arranca.', stack), options);
  fs.writeFileSync(files[1], serialize('# Configuración de la aplicación. Después de cambiarla: ./certificados arrancar', app), options);
  if (people.length) fs.writeFileSync(path.join(folder, '.altas'), `${people.join('\n')}\n`, options); // se dan de alta al arrancar
  console.log('\nConfiguración guardada en .env y app.env. Contienen contraseñas: solo puede leerlas tu usuario.');
}

main().catch((error) => {
  console.error(`\n${messageOf(error)}`);
  process.exitCode = 1;
}).finally(() => lines.close());
