import crypto from 'node:crypto';
import { computeHmacSignature, hashSecret, timingSafeCompareHex } from '../../utils/commandId.js';

export interface BleChallengeIssue {
  challengeNonce: string;
  challengeHash: string;
}

export function issueBleChallenge(): BleChallengeIssue {
  const challengeNonce = crypto.randomBytes(24).toString('hex');
  return {
    challengeNonce,
    challengeHash: hashSecret(challengeNonce),
  };
}

export function verifyBleChallengeResponse(input: {
  deviceSecretHash: string;
  sessionId: string;
  deviceId: string;
  deviceProof: string;
}): boolean {
  const expected = computeHmacSignature(
    input.deviceSecretHash,
    `${input.sessionId}:${input.deviceId}`
  );
  return timingSafeCompareHex(expected, input.deviceProof);
}
