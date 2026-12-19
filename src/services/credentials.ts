import fs from 'node:fs';
import path from 'node:path';
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { CredentialStatus } from '../models/index.ts';
import type { Config } from '../config.ts';
import type { Certificate, Learning } from '../types.ts';
import { isDuplicate } from '../errors.ts';
import { textsFor } from '../i18n/index.ts';
import { MODES } from '../learning.ts';

interface Signable {
  id: string; issuer: { id: string }; validFrom: string; credentialSubject: { id: string; [claim: string]: unknown }; [claim: string]: unknown;
}

const LIST_SIZE = 131_072; // mínimo que exige Bitstring Status List, para no señalar a nadie
const base64url = (value: string) => Buffer.from(value).toString('base64url');
const seconds = (date: Date | string | number) => Math.floor(new Date(date).getTime() / 1000);
/** Identificador estable de una escuela a partir de su nombre, que es lo que queda en el certificado. */
const schoolId = (name: string) => `urn:certificados:escuela:${createHash('sha256').update(name).digest('hex').slice(0, 32)}`;
const approval = ({ school, learningApprovedAt, authorisedAt }: Certificate) => [
  learningApprovedAt && `Datos académicos aprobados por ${school} el ${textsFor('es').date(learningApprovedAt)}.`,
  authorisedAt && `Microcredencial aprobada por la Comisión de Títulos Propios el ${textsFor('es').date(authorisedAt)}.`,
].filter(Boolean).join(' ');
const criteria = (certificate: Certificate) => [certificateCriteria(certificate), approval(certificate)].filter(Boolean).join(' ');
const certificateCriteria = ({ parts, completedTasks, professorName, learning }: Certificate) => [
  parts?.length
    ? `Completar los cursos: ${parts.map(({ courseName }) => courseName).join('; ')}.`
    : `Completar las ${completedTasks} tareas del curso, impartido por ${professorName}.`,
  learning && `Carga de trabajo: ${learning.hours} horas.`,
  learning?.mode && `Modalidad: ${MODES[learning.mode].label.toLowerCase()}.`,
  learning?.assessment && `Evaluación: ${learning.assessment}.`,
  learning?.outcomes.length && `Resultados de aprendizaje: ${learning.outcomes.join('; ')}.`,
].filter(Boolean).join(' ').replaceAll('..', '.');
/** Sin milésimas: la fecha debe coincidir con la del JWT, que va en segundos. */
const instant = (date: Date | number) => new Date(seconds(date) * 1000).toISOString().replace('.000Z', 'Z');

/** Lee la clave de firma o la crea la primera vez. Sin archivo, dura lo que el proceso (demo y tests). */
function loadKey(file: string) {
  if (file && fs.existsSync(file)) return createPrivateKey(fs.readFileSync(file));
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  if (file) {
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    // "wx": nunca sustituye una clave existente, que dejaría sin validez lo ya firmado.
    fs.writeFileSync(file, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600, flag: 'wx' });
  }
  return privateKey;
}

const PDF_SIGNATURE = /\n%certificado ([0-9a-f-]{36}) ([\w-]+)\n$/;
const pdfContent = (id: string, pdf: Buffer) => Buffer.from(`pdf-v1 ${id} ${createHash('sha256').update(pdf).digest('hex')}`);

export function createCredentialService({ config }: { config: Config }) {
  const base = `${config.publicUrl}/credentials`;
  const demo = config.authMode === 'demo';
  const privateKey = loadKey(config.credentialKeyFile);
  const publicKeyObject = createPublicKey(privateKey);
  const { kty, n, e } = publicKeyObject.export({ format: 'jwk' });
  const keyId = createHash('sha256').update(JSON.stringify({ e, kty, n })).digest('base64url'); // RFC 7638
  const publicKey = { kty, n, e, alg: 'RS256', use: 'sig', kid: `${base}/keys/${keyId}` };

  /** Firma una credencial como JWT (RS256), el formato que todo lector de Open Badges 3.0 debe admitir. */
  function signCredential(credential: Signable) {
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

  const issuer = (name: string) => ({
    id: `${base}/issuer`,
    type: ['Profile'],
    name: demo ? `${name} (demostración, sin validez)` : name,
  });

  /** Reserva una posición en la lista de revocación la primera vez que se descarga la credencial. */
  async function statusIndex(certificateId: string) {
    for (;;) {
      const existing = await CredentialStatus.findOne({ certificateId }).lean();
      if (existing) return existing._id;
      const last = await CredentialStatus.findOne().sort('-_id').lean();
      try {
        await CredentialStatus.create({ _id: last ? last._id + 1 : 0, certificateId });
      } catch (error) {
        if (!isDuplicate(error)) throw error; // otra petición ocupó la posición: se prueba la siguiente
      }
    }
  }

  async function openBadge(certificate: Certificate) {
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
        ...(certificate.learning?.ects && { creditsEarned: certificate.learning.ects }),
        achievement: {
          id: `urn:certificados:${certificate.parts?.length ? 'programa' : 'curso'}:${certificate.courseId}`,
          type: ['Achievement'],
          achievementType: certificate.authorisedAt ? 'MicroCredential' : 'CertificateOfCompletion',
          name: certificate.courseName,
          description: certificate.courseDescription,
          inLanguage: 'es',
          ...(certificate.school && {
            creator: { id: schoolId(certificate.school), type: ['Profile'], name: certificate.school, parentOrg: issuer(certificate.issuer) },
          }),
          ...(certificate.learning?.ects && { creditsAvailable: certificate.learning.ects }),
          ...(certificate.learning?.level && {
            alignment: [{
              type: ['Alignment'],
              targetName: `EQF level ${certificate.learning.level}`,
              targetUrl: `${SNB}/eqf/${certificate.learning.level}`,
              targetFramework: 'European Qualifications Framework',
            }],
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
  async function statusList(number: number) {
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

  /** Añade al PDF una firma de todo su contenido, en una línea final que los lectores ignoran. */
  function signPdf(id: string, pdf: Buffer) {
    const signature = sign('sha256', pdfContent(id, pdf), privateKey).toString('base64url');
    return Buffer.concat([pdf, Buffer.from(`\n%certificado ${id} ${signature}\n`)]);
  }

  /** De qué certificado dice ser un PDF y si es, byte a byte, el que se descargó de aquí. */
  function readPdf(file: Buffer) {
    const signed = PDF_SIGNATURE.exec(file.subarray(-1_000).toString('latin1'));
    if (signed) {
      const [line, id, signature] = signed;
      const pdf = file.subarray(0, file.length - line.length);
      return { id, original: verify('sha256', pdfContent(id, pdf), publicKeyObject, Buffer.from(signature, 'base64url')) };
    }
    // Sin firma, o con algo añadido detrás: queda la dirección que lleva impresa.
    const id = /\/verify\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})/.exec(file.toString('latin1'))?.[1];
    return id ? { id, original: false } : null;
  }

  const revoke = (certificateId: string) => CredentialStatus.updateOne({ certificateId }, { revoked: true });

  return {
    openBadge,
    signPdf,
    readPdf,
    europass: config.issuerLegalId ? (certificate: Certificate) => europass(certificate, config) : null,
    statusList,
    revoke,
    publicKey: (id: string) => (id === keyId ? publicKey : null),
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
const concept = (scheme: string, code: string, label: string, inScheme = scheme) => ({
  id: `${scheme}/${code}`,
  type: 'Concept',
  inScheme: { id: inScheme, type: 'ConceptScheme' },
  prefLabel: { en: label },
});
let picture: string | undefined; // se lee una sola vez

/** Créditos, horas, nivel, modalidad, evaluación y resultados, con los vocabularios oficiales de la UE. */
function specification(certificate: Certificate, { hours, ects, level, mode, assessment, outcomes }: Learning) {
  const uid = (name: string) => `urn:epass:${name}`;
  const es = (text: string) => ({ es: text });
  const credit = (id: string) => ({
    id: uid(id), type: 'CreditPoint', framework: concept(`${SNB}/education-credit`, '6fcec5c5af', 'ECTS', `${SNB}/education-credit/25831c2`), point: String(ects),
  });
  return {
    ...(ects && { creditReceived: credit('creditPoint:1') }),
    specifiedBy: {
      id: uid('learningAchievementSpec:1'),
      // Solo una cualificación admite el nivel EQF. Es parcial: un curso no equivale a un título.
      ...(level ? {
        type: 'Qualification',
        isPartialQualification: true,
        eqfLevel: concept(`${SNB}/eqf`, String(level), `Level ${level}`, `${SNB}/eqf/25831c2`),
      } : { type: 'LearningAchievementSpecification' }),
      title: es(certificate.courseName),
      volumeOfLearning: `PT${hours}H`,
      ...(ects && { creditPoint: credit('creditPoint:2') }),
      ...(mode && { mode: concept(`${SNB}/learning-assessment`, MODES[mode].code, MODES[mode].english, `${SNB}/learning-assessment/25831c2`) }),
      ...(assessment && {
        provenBy: { id: uid('learningAssessmentSpec:1'), type: 'LearningAssessmentSpecification', title: es(assessment) },
      }),
      ...(outcomes.length && {
        learningOutcome: outcomes.map((outcome, index) => ({ id: uid(`learningOutcome:${index + 1}`), type: 'LearningOutcome', title: es(outcome) })),
      }),
    },
  };
}

/**
 * Credencial con el Modelo Europeo de Aprendizaje (ELM 3), lista para subir al emisor de Europass.
 * Va sin sellar: solo es oficial cuando la universidad le pone su sello electrónico eIDAS.
 */
function europass(certificate: Certificate, config: Config) {
  const demo = config.authMode === 'demo';
  const uid = (name: string) => `urn:epass:${name}`;
  const spanish = concept(`${AUTHORITY}/language`, 'SPA', 'Spanish');
  const spain = concept(`${AUTHORITY}/country`, 'ESP', 'Spain');
  const es = (text: string) => ({ es: text });
  picture ||= fs.readFileSync(path.join(process.cwd(), 'assets/europass.png')).toString('base64');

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
          ...(certificate.learning && specification(certificate, certificate.learning)),
          ...(certificate.learningApprovedAt && {
            additionalNote: { id: uid('note:1'), type: 'Note', noteLiteral: es(approval(certificate)) },
          }),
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
