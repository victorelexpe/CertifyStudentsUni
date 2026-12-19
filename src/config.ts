
type Env = Record<string, string | undefined>;

function required(env: Env, names: string[]) {
  const missing = names.filter((name) => !env[name]);
  if (missing.length) {
    throw new Error(`Faltan variables de entorno: ${missing.join(', ')}. Consulta .env.example.`);
  }
}

function oneOf<T extends string>(name: string, value: string, options: T[]): T {
  if (!options.includes(value as T)) {
    throw new Error(`${name} debe ser uno de: ${options.join(', ')} (valor actual: "${value}").`);
  }
  return value as T;
}

/** Valida el entorno al arrancar: es mejor no iniciar que iniciar mal configurado. */
export function loadConfig(env: Env = process.env) {
  const authMode = oneOf('AUTH_MODE', env.AUTH_MODE || 'keyrock', ['keyrock', 'saml', 'demo']);
  const ledgerMode = oneOf('LEDGER_MODE', env.LEDGER_MODE || 'fabric', ['fabric', 'local']);

  required(env, ['MONGODB_URI']);
  if (authMode === 'keyrock') {
    required(env, ['KEYROCK_URL', 'KEYROCK_CLIENT_ID', 'KEYROCK_CLIENT_SECRET']);
  }
  if (authMode === 'saml') required(env, ['SAML_IDP_METADATA_FILE']);
  // Van por parejas: con una sola, algo se quedó a medias.
  for (const pair of [['SAML_KEY_FILE', 'SAML_CERT_FILE'], ['MOODLE_URL', 'MOODLE_TOKEN'], ['SMTP_URL', 'MAIL_FROM']]) {
    if (pair.some((name) => env[name])) required(env, pair);
  }
  if (env.SMTP_URL && !/^smtps?:\/\/[^/]/.test(env.SMTP_URL)) throw new Error('SMTP_URL debe empezar por smtp:// o smtps://.');
  if (ledgerMode === 'fabric') required(env, ['FABRIC_CRYPTO_PATH', 'FABRIC_RECTORATE_CRYPTO_PATH']);

  const port = Number(env.PORT || 3001);
  const publicUrl = (env.PUBLIC_URL || `http://localhost:${port}`).replace(/\/+$/, '');

  return {
    publicUrl,
    secureCookies: publicUrl.startsWith('https://'),
    mongoUri: String(env.MONGODB_URI),
    issuerName: env.ISSUER_NAME || 'Universidad Politécnica de Madrid',
    // Identificador legal (NIF) de la institución: Europass lo exige. La demo usa uno ficticio.
    issuerLegalId: env.ISSUER_LEGAL_ID || (authMode === 'demo' ? 'DEMO-0000' : ''),
    credentialKeyFile: env.CREDENTIAL_KEY_FILE || (authMode === 'demo' ? '' : '.keys/credenciales.pem'),
    authMode,
    ledgerMode,
    keyrock: {
      url: (env.KEYROCK_URL || '').replace(/\/+$/, ''),
      clientId: env.KEYROCK_CLIENT_ID || '',
      clientSecret: env.KEYROCK_CLIENT_SECRET || '',
    },
    // Acceso con la cuenta de la universidad.
    saml: {
      metadataFile: env.SAML_IDP_METADATA_FILE || '',
      entityId: env.SAML_ENTITY_ID || `${publicUrl}/auth/saml/metadata`,
      keyFile: env.SAML_KEY_FILE || '',
      certFile: env.SAML_CERT_FILE || '',
    },
    moodle: { url: (env.MOODLE_URL || '').replace(/\/+$/, ''), token: env.MOODLE_TOKEN || '' }, // opcional
    mail: { url: env.SMTP_URL || '', from: env.MAIL_FROM || '' }, // opcional; la demo no envía correos
    fabric: {
      cryptoPath: env.FABRIC_CRYPTO_PATH || '',
      mspId: env.FABRIC_MSP_ID || 'Org1MSP',
      user: env.FABRIC_USER || 'User1@org1.example.com',
      peer: env.FABRIC_PEER || 'peer0.org1.example.com',
      endpoint: env.FABRIC_PEER_ENDPOINT || 'localhost:7051',
      channel: env.FABRIC_CHANNEL || 'certificados',
      chaincode: env.FABRIC_CHAINCODE || 'certificados',
      // Segunda organización: aprueba los certificados de programa.
      rectorate: {
        cryptoPath: env.FABRIC_RECTORATE_CRYPTO_PATH || '',
        mspId: env.FABRIC_RECTORATE_MSP_ID || 'Org2MSP',
        user: env.FABRIC_RECTORATE_USER || 'User1@org2.example.com',
        peer: env.FABRIC_RECTORATE_PEER || 'peer0.org2.example.com',
        endpoint: env.FABRIC_RECTORATE_PEER_ENDPOINT || 'localhost:9051',
      },
    },
  };
}

export type Config = ReturnType<typeof loadConfig>;
