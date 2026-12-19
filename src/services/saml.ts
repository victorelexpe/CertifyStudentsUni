import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { SAML, ValidateInResponseTo, type CacheProvider, type Profile } from '@node-saml/node-saml';
import { DOMParser } from '@xmldom/xmldom';
import type { Config } from '../config.ts';
import { AppError } from '../errors.ts';
import { Login, Staff, Approver } from '../models/index.ts';
import type { Role } from '../types.ts';

/** Datos de una persona que su universidad nos envía firmados. */
export interface Account { id: string; email: string; name: string; affiliations: string[] }

const METADATA = 'urn:oasis:names:tc:SAML:2.0:metadata';
const REDIRECT = 'urn:oasis:names:tc:SAML:2.0:bindings:HTTP-Redirect';
const KEY_ENCRYPTION = 'http://www.w3.org/2001/04/xmlenc#rsa-oaep-mgf1p';
const MINUTES = 10;
const inMinutes = (minutes: number) => new Date(Date.now() + minutes * 60_000);

/** Atributos que usan las universidades (eduPerson), por su identificador y por su nombre corto. */
const ATTRIBUTES = {
  id: ['urn:oid:1.3.6.1.4.1.5923.1.1.1.6', 'eduPersonPrincipalName'],
  email: ['urn:oid:0.9.2342.19200300.100.1.3', 'mail'],
  givenName: ['urn:oid:2.5.4.42', 'givenName'],
  surname: ['urn:oid:2.5.4.4', 'sn'],
  displayName: ['urn:oid:2.16.840.1.113730.3.1.241', 'displayName'],
  affiliation: ['urn:oid:1.3.6.1.4.1.5923.1.1.1.1', 'eduPersonAffiliation', 'urn:oid:1.3.6.1.4.1.5923.1.1.1.9', 'eduPersonScopedAffiliation'],
};
const REQUESTED = [['id', true], ['email', true], ['affiliation', true], ['givenName', false], ['surname', false], ['displayName', false]] as const;

/** Lee los metadatos que publica el servidor de identidad: quién es, dónde se entra y con qué certificados firma. */
export function readMetadata(xml: string) {
  const document = new DOMParser({ errorHandler: () => {} }).parseFromString(xml, 'text/xml');
  const found = Array.from(document?.getElementsByTagNameNS(METADATA, 'IDPSSODescriptor') ?? []);
  if (found.length !== 1) throw new Error('Los metadatos SAML deben describir un único servidor de identidad.');
  const [provider] = found;
  const entityId = (provider.parentNode as Element).getAttribute('entityID');
  const entryPoint = Array.from(provider.getElementsByTagNameNS(METADATA, 'SingleSignOnService'))
    .find((service) => service.getAttribute('Binding') === REDIRECT)?.getAttribute('Location');
  const certificates = Array.from(provider.getElementsByTagNameNS(METADATA, 'KeyDescriptor'))
    .filter((key) => key.getAttribute('use') !== 'encryption')
    .flatMap((key) => Array.from(key.getElementsByTagNameNS('http://www.w3.org/2000/09/xmldsig#', 'X509Certificate')))
    .map((certificate) => (certificate.textContent ?? '').replace(/\s+/g, ''));
  if (!entityId || !entryPoint || !/^https?:/.test(entryPoint) || !certificates.length) {
    throw new Error('A los metadatos SAML les falta el identificador, la dirección de acceso o el certificado.');
  }
  return { entityId, entryPoint, certificates };
}

/** Peticiones de acceso en curso. Cada una se gasta al usarla: una respuesta no se puede enviar dos veces. */
const requests: CacheProvider = {
  async saveAsync(key, value) {
    await Login.create({ _id: key, value, expiresAt: inMinutes(MINUTES) });
    return { value, createdAt: Date.now() };
  },
  getAsync: async (key) => (await Login.findOne({ _id: key, expiresAt: { $gt: new Date() } }).lean())?.value ?? null,
  removeAsync: async (key) => (key ? (await Login.findOneAndDelete({ _id: key }).lean())?.value ?? null : null),
  consumeAsync: async (key) => (await Login.findOneAndDelete({ _id: key, expiresAt: { $gt: new Date() } }).lean())?.value ?? null,
};

function accountOf(profile: Profile): Account {
  const attributes = (profile.attributes ?? {}) as Record<string, unknown>;
  const all = (names: string[]) => names.flatMap((name) => attributes[name] ?? [])
    .filter((value): value is string => typeof value === 'string').map((value) => value.trim()).filter(Boolean);
  const [id] = all(ATTRIBUTES.id);
  const [email] = all(ATTRIBUTES.email);
  const affiliations = all(ATTRIBUTES.affiliation).map((value) => value.toLowerCase().split('@')[0]);
  if (!id || !email || !affiliations.length) {
    throw new AppError(403, 'Tu universidad no nos ha enviado tu identificador, tu correo o si eres alumno o profesor. Avisa a su servicio informático.');
  }
  const [given, surname, display] = [all(ATTRIBUTES.givenName)[0], all(ATTRIBUTES.surname)[0], all(ATTRIBUTES.displayName)[0]];
  return {
    // Es lo que queda en los certificados si alguien borra su cuenta: no debe decir quién es.
    id: createHash('sha256').update(JSON.stringify([profile.issuer, id.toLowerCase()])).digest('hex'),
    email: email.toLowerCase(),
    name: (given && surname ? `${given} ${surname}` : display) ?? '',
    affiliations,
  };
}

/** Acceso con la cuenta de la universidad. La contraseña solo la ve ella. */
export function createSaml({ metadataFile, entityId, keyFile, certFile }: Config['saml'], publicUrl: string) {
  const provider = readMetadata(fs.readFileSync(metadataFile, 'utf8'));
  const [key, certificate] = [keyFile, certFile].map((file) => (file ? fs.readFileSync(file, 'utf8') : undefined));

  const client = (requestId = '') => new SAML({
    issuer: entityId,
    audience: entityId,
    callbackUrl: `${publicUrl}/auth/saml`,
    entryPoint: provider.entryPoint,
    idpIssuer: provider.entityId,
    idpCert: provider.certificates,
    // Con clave propia se firman las peticiones y se admiten respuestas cifradas.
    ...(key && { privateKey: key, decryptionPvk: key }),
    signatureAlgorithm: 'sha256',
    digestAlgorithm: 'sha256',
    identifierFormat: null,
    disableRequestedAuthnContext: true, // la universidad decide cómo identifica: contraseña, doble factor...
    // Siempre hace falta una firma válida, de la respuesta entera o de los datos de la persona.
    wantAuthnResponseSigned: false,
    wantAssertionsSigned: false,
    validateInResponseTo: ValidateInResponseTo.always,
    requestIdExpirationPeriodMs: MINUTES * 60_000,
    acceptedClockSkewMs: 30_000,
    cacheProvider: requests,
    generateUniqueId: () => requestId,
    metadataAttributeConsumingServices: [{
      '@index': '0',
      '@isDefault': true,
      ServiceName: [{ '@xml:lang': 'es', '#text': 'upmCertificados' }],
      RequestedAttribute: REQUESTED.map(([name, isRequired]) => ({
        '@Name': ATTRIBUTES[name][0], '@NameFormat': 'urn:oasis:names:tc:SAML:2.0:attrname-format:uri' as const,
        '@FriendlyName': ATTRIBUTES[name][1], '@isRequired': isRequired,
      })),
    }],
  });

  return {
    /** Dirección a la que hay que ir. "requestId" identifica este intento. */
    authorizeUrl: (requestId: string) => client(requestId).getAuthorizeUrlAsync('', undefined, {}),
    /** Comprueba la respuesta firmada y la guarda hasta que el mismo navegador la recoja. */
    async receive(response: string) {
      const { profile } = await client().validatePostResponseAsync({ SAMLResponse: response });
      if (!profile || typeof profile.inResponseTo !== 'string') throw new Error('Respuesta SAML sin datos de la persona');
      const value = JSON.stringify(accountOf(profile));
      await Login.create({ _id: `lista:${profile.inResponseTo}`, value, expiresAt: inMinutes(2) });
    },
    async collect(requestId: string): Promise<Account | null> {
      const value = await requests.consumeAsync!(`lista:${requestId}`);
      return value ? JSON.parse(value) : null;
    },
    /** Anuncia también cómo cifrar la clave: la librería no admite la variante más nueva, que algunos servidores usan por defecto. */
    metadata: () => client('_metadatos').generateServiceProviderMetadata(certificate ?? null, certificate ?? null)
      .replace('<EncryptionMethod', `<EncryptionMethod Algorithm="${KEY_ENCRYPTION}"/><EncryptionMethod`),
  };
}

/** Quien estudia y además trabaja en la universidad entra como profesor solo si una escuela o el rectorado lo dio de alta. */
export async function affiliatedRole({ id, email, affiliations }: Account): Promise<Role | null> {
  const studies = affiliations.includes('student');
  const works = ['faculty', 'staff', 'employee'].some((kind) => affiliations.includes(kind));
  if (!works) return studies ? 'student' : null;
  if (!studies) return 'professor';
  const registered = { $or: [{ userId: id }, { email }] };
  return await Staff.exists(registered) || await Approver.exists(registered) ? 'professor' : 'student';
}
