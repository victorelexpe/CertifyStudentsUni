'use strict';

const { Contract } = require('fabric-contract-api');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SHA256 = /^[0-9a-f]{64}$/;

/**
 * Registro de certificados. Guarda solo la huella de cada certificado, nunca datos personales.
 * No hay operaciones para modificar ni borrar: un certificado solo se emite y, si hace falta, se revoca.
 * Los que necesitan doble firma los propone una organización y los aprueba o rechaza otra distinta.
 */
class CertificateContract extends Contract {
  constructor() {
    super('CertificateContract');
  }

  async IssueCertificate(ctx, id, hash) {
    return this._create(ctx, id, hash, { status: 'ISSUED', issuedAt: this._now(ctx) });
  }

  async ProposeCertificate(ctx, id, hash) {
    return this._create(ctx, id, hash, { status: 'PROPOSED', proposedAt: this._now(ctx) });
  }

  /** Quien aprueba indica la huella que ha revisado: no puede firmar otra cosa por error. */
  async ApproveCertificate(ctx, id, hash) {
    const certificate = await this._proposal(ctx, id);
    if (certificate.hash !== hash) throw new Error('La huella no es la de la propuesta');
    return this._put(ctx, {
      ...certificate, status: 'ISSUED', approverMsp: ctx.clientIdentity.getMSPID(), issuedAt: this._now(ctx),
    });
  }

  async RejectCertificate(ctx, id) {
    const certificate = await this._proposal(ctx, id);
    return this._put(ctx, {
      ...certificate, status: 'REJECTED', approverMsp: ctx.clientIdentity.getMSPID(), rejectedAt: this._now(ctx),
    });
  }

  async RevokeCertificate(ctx, id) {
    const certificate = await this._get(ctx, id);
    if (!certificate) throw new Error(`El certificado ${id} no existe`);
    if (certificate.issuerMsp !== ctx.clientIdentity.getMSPID()) {
      throw new Error('Solo puede revocarlo la organización que lo emitió');
    }
    if (certificate.status === 'REVOKED') throw new Error(`El certificado ${id} ya está revocado`);
    if (certificate.status !== 'ISSUED') throw new Error(`El certificado ${id} no está emitido`);
    return this._put(ctx, { ...certificate, status: 'REVOKED', revokedAt: this._now(ctx) });
  }

  /** Devuelve el certificado en JSON, o una cadena vacía si no existe. */
  async ReadCertificate(ctx, id) {
    const certificate = await this._get(ctx, id);
    return certificate ? JSON.stringify(certificate) : '';
  }

  // Los métodos que empiezan por "_" no se pueden invocar como transacciones.
  async _create(ctx, id, hash, details) {
    if (!UUID.test(id)) throw new Error('Identificador no válido');
    if (!SHA256.test(hash)) throw new Error('La huella debe ser SHA-256 en hexadecimal');
    if (await this._get(ctx, id)) throw new Error(`El certificado ${id} ya existe`);
    return this._put(ctx, { id, hash, issuerMsp: ctx.clientIdentity.getMSPID(), ...details });
  }

  /** Una propuesta pendiente, vista por una organización distinta de la que la hizo. */
  async _proposal(ctx, id) {
    const certificate = await this._get(ctx, id);
    if (certificate?.status !== 'PROPOSED') throw new Error(`El certificado ${id} no está pendiente de aprobar`);
    if (certificate.issuerMsp === ctx.clientIdentity.getMSPID()) {
      throw new Error('Debe decidirlo una organización distinta de la que lo propuso');
    }
    return certificate;
  }

  async _get(ctx, id) {
    const data = await ctx.stub.getState(id);
    return data && data.length ? JSON.parse(Buffer.from(data).toString('utf8')) : null;
  }

  async _put(ctx, certificate) {
    const json = JSON.stringify(certificate);
    await ctx.stub.putState(certificate.id, Buffer.from(json));
    return json;
  }

  // Fecha de la transacción: es la misma en todos los nodos, a diferencia de la del sistema.
  _now(ctx) {
    const { seconds, nanos } = ctx.stub.getTxTimestamp();
    return new Date(Number(seconds) * 1000 + Math.floor(nanos / 1e6)).toISOString();
  }
}

module.exports = CertificateContract;
