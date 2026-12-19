'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign } = require('node:crypto');
const { gzipSync } = require('node:zlib');
const CredentialStatus = require('../models/credentialStatus');

const LIST_SIZE = 131_072; // mínimo que exige Bitstring Status List, para no señalar a nadie
const base64url = (value) => Buffer.from(value).toString('base64url');
const seconds = (date) => Math.floor(new Date(date).getTime() / 1000);
/** Identificador estable de una escuela a partir de su nombre, que es lo que queda en el certificado. */
const schoolId = (name) => `urn:certificados:escuela:${createHash('sha256').update(name).digest('hex').slice(0, 32)}`;
const criteria = ({ parts, completedTasks, professorName }) => (parts?.length
  ? `Completar los cursos: ${parts.map(({ courseName }) => courseName).join('; ')}.`
  : `Completar las ${completedTasks} tareas del curso, impartido por ${professorName}.`);
/** Sin milésimas: la fecha debe coincidir con la del JWT, que va en segundos. */
const instant = (date) => new Date(seconds(date) * 1000).toISOString().replace('.000Z', 'Z');

/** Lee la clave de firma o la crea la primera vez. Sin archivo, dura lo que el proceso (demo y tests). */
function loadKey(file) {
  if (file && fs.existsSync(file)) return createPrivateKey(fs.readFileSync(file));
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  if (file) {
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    // "wx": nunca sustituye una clave existente, que dejaría sin validez lo ya firmado.
    fs.writeFileSync(file, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600, flag: 'wx' });
  }
  return privateKey;
}

function createCredentialService({ config }) {
  const base = `${config.publicUrl}/credentials`;
  const demo = config.authMode === 'demo';
  const privateKey = loadKey(config.credentialKeyFile);
  const { kty, n, e } = createPublicKey(privateKey).export({ format: 'jwk' });
  const keyId = createHash('sha256').update(JSON.stringify({ e, kty, n })).digest('base64url'); // RFC 7638
  const publicKey = { kty, n, e, alg: 'RS256', use: 'sig', kid: `${base}/keys/${keyId}` };

  /** Firma una credencial como JWT (RS256), el formato que todo lector de Open Badges 3.0 debe admitir. */
  function signCredential(credential) {
    const header = { alg: 'RS256', kid: publicKey.kid, typ: 'JWT' };
    const payload = {
      ...credential,
      iss: credential.issuer.id,
      jti: credential.id,
      sub: credential.credentialSubject.id,
      nbf: seconds(credential.validFrom),
    };
    const content = `${base64url(JSON.stringify(header))}.${base64url(JSON.stringify(payload))}`;
    return `${content}.${sign('sha256', Buffer.from(content), privateKey).toString('base64url')}`;
  }

  const issuer = (name) => ({
    id: `${base}/issuer`,
    type: ['Profile'],
    name: demo ? `${name} (demostración, sin validez)` : name,
  });

  /** Reserva una posición en la lista de revocación la primera vez que se descarga la credencial. */
  async function statusIndex(certificateId) {
    for (;;) {
      const existing = await CredentialStatus.findOne({ certificateId }).lean();
      if (existing) return existing._id;
      const last = await CredentialStatus.findOne().sort('-_id').lean();
      try {
        await CredentialStatus.create({ _id: last ? last._id + 1 : 0, certificateId });
      } catch (error) {
        if (error.code !== 11000) throw error; // otra petición ocupó la posición: se prueba la siguiente
      }
    }
  }

  async function openBadge(certificate) {
    const index = await statusIndex(certificate._id);
    const list = `${base}/status/${Math.floor(index / LIST_SIZE)}`;
    const position = String(index % LIST_SIZE);
    return signCredential({
      '@context': [
        'https://www.w3.org/ns/credentials/v2',
        'https://purl.imsglobal.org/spec/ob/v3p0/context-3.0.3.json',
      ],
      id: `urn:uuid:${certificate._id}`,
      type: ['VerifiableCredential', 'OpenBadgeCredential'],
      name: certificate.courseName,
      issuer: issuer(certificate.issuer),
      validFrom: instant(certificate.issuedAt),
      credentialSubject: {
        id: `${config.publicUrl}/verify/${certificate._id}#titular`,
        type: ['AchievementSubject'],
        identifier: [{
          type: 'IdentityObject', hashed: false, identityType: 'name', identityHash: certificate.studentName,
        }],
        achievement: {
          id: `urn:certificados:${certificate.parts?.length ? 'programa' : 'curso'}:${certificate.courseId}`,
          type: ['Achievement'],
          achievementType: 'CertificateOfCompletion',
          name: certificate.courseName,
          description: certificate.courseDescription,
          inLanguage: 'es',
          ...(certificate.school && {
            creator: { id: schoolId(certificate.school), type: ['Profile'], name: certificate.school, parentOrg: issuer(certificate.issuer) },
          }),
          criteria: { narrative: criteria(certificate) },
        },
      },
      evidence: [{
        id: `${config.publicUrl}/verify/${certificate._id}`,
        type: ['Evidence'],
        name: 'Comprobación pública del certificado',
      }, ...(certificate.parts || []).map(({ certificateId, courseName }) => ({
        id: `${config.publicUrl}/verify/${certificateId}`, type: ['Evidence'], name: `Curso: ${courseName}`,
      }))],
      credentialStatus: {
        id: `${list}#${position}`,
        type: 'BitstringStatusListEntry',
        statusPurpose: 'revocation',
        statusListIndex: position,
        statusListCredential: list,
      },
    });
  }

  /** Lista firmada con un bit por credencial: 1 significa revocada. */
  async function statusList(number) {
    const first = number * LIST_SIZE;
    const inList = { _id: { $gte: first, $lt: first + LIST_SIZE } };
    if (number > 0 && !(await CredentialStatus.exists(inList))) return null;
    const bits = Buffer.alloc(LIST_SIZE / 8);
    for (const { _id } of await CredentialStatus.find({ ...inList, revoked: true }).lean()) {
      const position = _id - first;
      bits[position >> 3] |= 0x80 >> (position & 7);
    }
    const id = `${base}/status/${number}`;
    return signCredential({
      '@context': ['https://www.w3.org/ns/credentials/v2'],
      id,
      type: ['VerifiableCredential', 'BitstringStatusListCredential'],
      issuer: { id: `${base}/issuer` },
      validFrom: instant(Date.now()),
      credentialSubject: {
        id: `${id}#list`,
        type: 'BitstringStatusList',
        statusPurpose: 'revocation',
        encodedList: `u${gzipSync(bits).toString('base64url')}`,
      },
    });
  }

  const revoke = (certificateId) => CredentialStatus.updateOne({ certificateId }, { revoked: true });

  return {
    openBadge,
    europass: config.issuerLegalId ? (certificate) => europass(certificate, config) : null,
    statusList,
    revoke,
    publicKey: (id) => (id === keyId ? publicKey : null),
    issuerProfile: () => ({
      '@context': [
        'https://www.w3.org/ns/credentials/v2',
        'https://purl.imsglobal.org/spec/ob/v3p0/context-3.0.3.json',
      ],
      ...issuer(config.issuerName),
      url: config.publicUrl,
    }),
  };
}

const AUTHORITY = 'http://publications.europa.eu/resource/authority';
const SNB = 'http://data.europa.eu/snb';
const concept = (scheme, code, label, inScheme = scheme) => ({
  id: `${scheme}/${code}`,
  type: 'Concept',
  inScheme: { id: inScheme, type: 'ConceptScheme' },
  prefLabel: { en: label },
});
let picture; // se lee una sola vez

/**
 * Credencial con el Modelo Europeo de Aprendizaje (ELM 3), lista para subir al emisor de Europass.
 * Va sin sellar: solo es oficial cuando la universidad le pone su sello electrónico eIDAS.
 */
function europass(certificate, config) {
  const demo = config.authMode === 'demo';
  const uid = (name) => `urn:epass:${name}`;
  const spanish = concept(`${AUTHORITY}/language`, 'SPA', 'Spanish');
  const spain = concept(`${AUTHORITY}/country`, 'ESP', 'Spain');
  const es = (text) => ({ es: text });
  picture ||= fs.readFileSync(path.join(__dirname, '../../assets/europass.png')).toString('base64');

  const organisation = {
    id: uid('org:1'),
    type: 'Organisation',
    legalName: es(demo ? `${certificate.issuer} (demostración, sin validez)` : certificate.issuer),
    eIDASIdentifier: {
      id: uid('legalIdentifier:1'), type: 'LegalIdentifier', notation: config.issuerLegalId, spatial: spain,
    },
    location: {
      id: uid('location:1'),
      type: 'Location',
      address: { id: uid('address:1'), type: 'Address', countryCode: spain },
    },
  };
  // El título lo avala la universidad; la escuela es la unidad que lo otorga.
  const awardingBody = certificate.school ? {
    id: uid('org:2'),
    type: 'Organisation',
    legalName: es(certificate.school),
    location: {
      id: uid('location:2'),
      type: 'Location',
      address: { id: uid('address:2'), type: 'Address', countryCode: spain },
    },
    subOrganizationOf: organisation,
  } : organisation;
  return {
    credential: {
      '@context': ['https://www.w3.org/2018/credentials/v1', `${SNB}/model/context/edc-ap`],
      id: `urn:credential:${certificate._id}`,
      type: ['VerifiableCredential', 'EuropeanDigitalCredential'],
      credentialProfiles: concept(`${SNB}/credential`, 'e34929035b', 'Generic', `${SNB}/credential/25831c2`),
      credentialSchema: { id: `${SNB}/model/ap/edc-generic-full`, type: 'ShaclValidator2017' },
      displayParameter: {
        id: uid('displayParameter:1'),
        type: 'DisplayParameter',
        title: es(certificate.courseName),
        description: es(certificate.courseDescription),
        language: spanish,
        primaryLanguage: spanish,
        individualDisplay: {
          id: uid('individualDisplay:1'),
          type: 'IndividualDisplay',
          language: spanish,
          displayDetail: {
            id: uid('displayDetail:1'),
            type: 'DisplayDetail',
            page: 1,
            image: {
              id: uid('mediaObject:1'),
              type: 'MediaObject',
              content: picture,
              contentEncoding: concept(`${SNB}/encoding`, '6146cde7dd', 'base64', `${SNB}/encoding/25831c2`),
              contentType: concept(`${AUTHORITY}/file-type`, 'PNG', 'PNG'),
            },
          },
        },
      },
      issuer: organisation,
      issued: instant(certificate.issuedAt),
      issuanceDate: instant(certificate.issuedAt),
      validFrom: instant(certificate.issuedAt),
      credentialSubject: {
        id: uid('person:1'),
        type: 'Person',
        fullName: es(certificate.studentName),
        hasClaim: {
          id: uid('learningAchievement:1'),
          type: 'LearningAchievement',
          title: es(certificate.courseName),
          description: es(certificate.courseDescription),
          awardedBy: {
            id: uid('awardingProcess:1'),
            type: 'AwardingProcess',
            awardingBody,
            awardingDate: instant(certificate.issuedAt),
          },
        },
      },
    },
  };
}

module.exports = { createCredentialService };
