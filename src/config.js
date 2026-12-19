'use strict';

function required(env, names) {
  const missing = names.filter((name) => !env[name]);
  if (missing.length) {
    throw new Error(`Faltan variables de entorno: ${missing.join(', ')}. Consulta .env.example.`);
  }
}

function oneOf(name, value, options) {
  if (!options.includes(value)) {
    throw new Error(`${name} debe ser uno de: ${options.join(', ')} (valor actual: "${value}").`);
  }
  return value;
}

/** Valida el entorno al arrancar: es mejor no iniciar que iniciar mal configurado. */
function loadConfig(env = process.env) {
  const authMode = oneOf('AUTH_MODE', env.AUTH_MODE || 'keyrock', ['keyrock', 'demo']);
  const ledgerMode = oneOf('LEDGER_MODE', env.LEDGER_MODE || 'fabric', ['fabric', 'local']);

  required(env, ['MONGODB_URI', 'SESSION_SECRET']);
  if (env.SESSION_SECRET.length < 32) {
    throw new Error('SESSION_SECRET debe tener al menos 32 caracteres.');
  }
  if (authMode === 'keyrock') {
    required(env, ['KEYROCK_URL', 'KEYROCK_CLIENT_ID', 'KEYROCK_CLIENT_SECRET']);
  }
  if (ledgerMode === 'fabric') required(env, ['FABRIC_CRYPTO_PATH', 'FABRIC_RECTORATE_CRYPTO_PATH']);

  const port = Number(env.PORT || 3001);
  const publicUrl = (env.PUBLIC_URL || `http://localhost:${port}`).replace(/\/+$/, '');

  return {
    port,
    publicUrl,
    secureCookies: publicUrl.startsWith('https://'),
    mongoUri: env.MONGODB_URI,
    sessionSecret: env.SESSION_SECRET,
    issuerName: env.ISSUER_NAME || 'Universidad Politécnica de Madrid',
    // Identificador legal (NIF) de la institución: Europass lo exige. La demo usa uno ficticio.
    issuerLegalId: env.ISSUER_LEGAL_ID || (authMode === 'demo' ? 'DEMO-0000' : ''),
    credentialKeyFile: env.CREDENTIAL_KEY_FILE || (authMode === 'demo' ? '' : '.keys/credenciales.pem'),
    authMode,
    ledgerMode,
    keyrock: {
      url: (env.KEYROCK_URL || '').replace(/\/+$/, ''),
      clientId: env.KEYROCK_CLIENT_ID,
      clientSecret: env.KEYROCK_CLIENT_SECRET,
    },
    fabric: {
      cryptoPath: env.FABRIC_CRYPTO_PATH,
      mspId: env.FABRIC_MSP_ID || 'Org1MSP',
      user: env.FABRIC_USER || 'User1@org1.example.com',
      peer: env.FABRIC_PEER || 'peer0.org1.example.com',
      endpoint: env.FABRIC_PEER_ENDPOINT || 'localhost:7051',
      channel: env.FABRIC_CHANNEL || 'certificados',
      chaincode: env.FABRIC_CHAINCODE || 'certificados',
      // Segunda organización: aprueba los certificados de programa.
      rectorate: {
        cryptoPath: env.FABRIC_RECTORATE_CRYPTO_PATH,
        mspId: env.FABRIC_RECTORATE_MSP_ID || 'Org2MSP',
        user: env.FABRIC_RECTORATE_USER || 'User1@org2.example.com',
        peer: env.FABRIC_RECTORATE_PEER || 'peer0.org2.example.com',
        endpoint: env.FABRIC_RECTORATE_PEER_ENDPOINT || 'localhost:9051',
      },
    },
  };
}

module.exports = { loadConfig };
