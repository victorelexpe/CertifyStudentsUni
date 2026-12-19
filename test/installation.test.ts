import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseEnv } from 'node:util';
import { loadConfig } from '../src/config.ts';
import { check } from '../src/health.ts';
import { ledger, root, visit } from './helpers.ts';

/** Ejecuta el asistente con esas respuestas, una por línea. */
async function install(folder: string, answers: string[]) {
  const child = spawn(process.execPath, ['scripts/instalar.ts', folder, 'registro.example.com/certificados:2.0.0'], { cwd: root });
  let output = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk) => { output += chunk; });
  child.stdin.on('error', () => {}); // puede terminar antes de leerlas todas
  child.stdin.end(`${answers.join('\n')}\n`);
  const code = await new Promise((resolve) => { child.on('close', resolve); });
  const read = (name: string) => parseEnv(fs.readFileSync(path.join(folder, name), 'utf8')) as Record<string, string>;
  return { code, output, read };
}
const temporary = () => fs.mkdtempSync(path.join(os.tmpdir(), 'instalar-'));

test('la dirección de vigilancia dice si funciona, sin dar detalles', async () => {
  const { body, headers } = await visit('/health').expect(200);
  assert.deepEqual(body, { status: 'ok', database: true, ledger: true });
  assert.equal(headers['cache-control'], 'no-store');
  const broken = { ...ledger(), read: async () => { throw new Error('sin red'); } };
  assert.deepEqual(await check(broken), { status: 'degraded', database: true, ledger: false });
});

test('el asistente escribe una configuración que la aplicación acepta', async () => {
  const folder = temporary();
  const { code, output, read } = await install(folder, [
    'https://mal', 'certificados.example.com', '1', '1', '', 'B12345678',
    '2', 'https://keyrock.example.com', 'cliente', "con'comilla", 'se$creta#1', '1',
    'smtp://usuario:clave@correo.example.com:587', '', '',
    'ETSIINF', 'E.T.S. de Ingenieros Informáticos', 'Elena Vega', 'mal', 'elena@example.com', 'Isabel Montes', 'isabel@example.com',
  ]);
  assert.equal(code, 0, output);
  assert.match(output, /Escribe solo el dominio/);
  assert.match(output, /comillas simples/);
  assert.match(output, /El correo no es válido/);

  const [app, stack] = [read('app.env'), read('.env')];
  const config = loadConfig(app);
  assert.equal(config.publicUrl, 'https://certificados.example.com');
  assert.equal(config.ledgerMode, 'local');
  assert.equal(config.keyrock.clientSecret, 'se$creta#1');
  assert.match(config.mail.from, /no-reply@certificados\.example\.com/);
  assert.equal(stack.COMPOSE_PROFILES, 'mongo,https');
  assert.match(stack.MONGO_APP_PASSWORD, /^[0-9a-f]{48}$/);
  assert.notEqual(stack.MONGO_APP_PASSWORD, stack.MONGO_ADMIN_PASSWORD);
  assert.ok(app.MONGODB_URI.includes(stack.MONGO_APP_PASSWORD) && !app.MONGODB_URI.includes(stack.MONGO_ADMIN_PASSWORD));
  assert.ok(!output.includes(stack.MONGO_APP_PASSWORD)); // no se enseñan
  for (const name of ['.env', 'app.env', '.altas']) assert.equal(fs.statSync(path.join(folder, name)).mode & 0o777, 0o600);
  assert.equal(fs.readFileSync(path.join(folder, '.altas'), 'utf8').trim().split('\n').length, 6);

  const before = fs.readFileSync(path.join(folder, 'app.env'), 'utf8');
  const again = await install(folder, ['otra.example.com']);
  assert.equal(again.code, 1);
  assert.match(again.output, /Ya hay una instalación/);
  assert.equal(fs.readFileSync(path.join(folder, 'app.env'), 'utf8'), before);
  fs.rmSync(folder, { recursive: true });
});

test('el asistente se adapta a un servidor web, una base de datos y una red Fabric propios', async () => {
  const folder = temporary();
  const { code, output, read } = await install(folder, [
    'certificados.example.com', '3', '2', 'mongodb://bd.example.com/certify', '', '', '1', '', '2', '', '',
    'EscuelaMSP', 'peer0.escuela', 'peer0.escuela.example.com:7051', 'firma', 'RectoradoMSP', 'peer0.rectorado', 'sin-puerto',
    'peer0.rectorado.example.com:7051', 'firma', '', '', '',
  ]);
  assert.equal(code, 0, output);
  assert.equal(read('.env').COMPOSE_PROFILES, '');
  const config = loadConfig(read('app.env'));
  assert.equal(config.mongoUri, 'mongodb://bd.example.com/certify');
  assert.equal(config.saml.metadataFile, '/config/idp-metadata.xml');
  assert.equal(config.ledgerMode, 'fabric');
  assert.ok(JSON.stringify(config.fabric).includes('peer0.rectorado.example.com:7051'));
  assert.ok(!fs.existsSync(path.join(folder, '.altas')));
  fs.rmSync(folder, { recursive: true });
});

test('si el asistente se interrumpe, no deja nada a medias', async () => {
  const folder = temporary();
  const { code, output } = await install(folder, ['certificados.example.com', '1']);
  assert.equal(code, 1);
  assert.match(output, /interrumpido/);
  assert.ok(!fs.existsSync(path.join(folder, '.env')) && !fs.existsSync(path.join(folder, 'app.env')));
  fs.rmSync(folder, { recursive: true });
});
