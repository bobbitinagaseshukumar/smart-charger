import crypto from 'node:crypto';
import { getEnv } from '../../../config/env.js';
import { ApiError } from '../../../utils/ApiError.js';

export interface SignedManifestFields {
  version: string;
  buildIdentifier: string;
  hardwareModel: string;
  checksumSha256: string;
  fileSizeBytes: number;
  minBootloaderVersion: string | null;
  securityEpoch: number;
}

let ephemeralTestKeyPair: { privateKeyPem: string; publicKeyPem: string } | null = null;

function resolveKeyMaterial(): { keyId: string; privateKeyPem: string | null; publicKeyPem: string } {
  const env = getEnv();
  const keyId = env.FIRMWARE_SIGNING_KEY_ID || 'smartswitch-ed25519-v1';
  const envPriv = env.FIRMWARE_SIGNING_PRIVATE_KEY_PEM.trim().replace(/\\n/g, '\n');
  const envPub = env.FIRMWARE_SIGNING_PUBLIC_KEY_PEM.trim().replace(/\\n/g, '\n');

  if (envPriv && envPub) {
    return { keyId, privateKeyPem: envPriv, publicKeyPem: envPub };
  }

  if (env.NODE_ENV === 'production') {
    throw new ApiError(
      503,
      'SIGNING_KEY_NOT_CONFIGURED',
      'Ed25519 firmware signing keypair is not configured in production environment variables.'
    );
  }

  if (!ephemeralTestKeyPair) {
    const pair = crypto.generateKeyPairSync('ed25519', {
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    });
    ephemeralTestKeyPair = {
      privateKeyPem: String(pair.privateKey),
      publicKeyPem: String(pair.publicKey),
    };
  }

  return {
    keyId: `${keyId}-dev`,
    privateKeyPem: ephemeralTestKeyPair.privateKeyPem,
    publicKeyPem: envPub || ephemeralTestKeyPair.publicKeyPem,
  };
}

export function buildCanonicalFirmwareManifest(fields: SignedManifestFields): string {
  return [
    'SMARTSWITCH_FW_V1',
    fields.version,
    fields.buildIdentifier,
    fields.hardwareModel,
    fields.checksumSha256,
    String(fields.fileSizeBytes),
    fields.minBootloaderVersion ?? '',
    String(fields.securityEpoch),
  ].join('|');
}

export const firmwareSigningService = {
  computeSha256Hex(buffer: Buffer): string {
    return crypto.createHash('sha256').update(buffer).digest('hex');
  },

  getPublicKeyInfo(): { keyId: string; publicKeyPem: string } {
    const keys = resolveKeyMaterial();
    return { keyId: keys.keyId, publicKeyPem: keys.publicKeyPem };
  },

  signManifest(fields: SignedManifestFields): { signatureEd25519: string; signingKeyId: string } {
    const keys = resolveKeyMaterial();
    if (!keys.privateKeyPem) {
      throw new ApiError(503, 'SIGNING_KEY_NOT_CONFIGURED', 'Firmware private signing key is unavailable.');
    }
    const canonical = buildCanonicalFirmwareManifest(fields);
    const sig = crypto.sign(null, Buffer.from(canonical, 'utf8'), keys.privateKeyPem);
    return {
      signatureEd25519: sig.toString('base64'),
      signingKeyId: keys.keyId,
    };
  },

  verifyManifestSignature(
    fields: SignedManifestFields,
    signatureBase64: string,
    overridePublicKeyPem?: string
  ): boolean {
    try {
      const publicKeyPem = overridePublicKeyPem || resolveKeyMaterial().publicKeyPem;
      const canonical = buildCanonicalFirmwareManifest(fields);
      return crypto.verify(
        null,
        Buffer.from(canonical, 'utf8'),
        publicKeyPem,
        Buffer.from(signatureBase64, 'base64')
      );
    } catch {
      return false;
    }
  },
};
