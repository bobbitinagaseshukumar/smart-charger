import { createRandomNonceHex } from '../security/secure-message.service';
import { bleCommandService, type BleCommandService } from './ble-command.service';

export interface BleFirmwareTransferInput {
  deviceIdentifier: string;
  jobId: string;
  releaseId: string;
  version: string;
  checksumSha256: string;
  signatureEd25519: string;
  signingKeyId: string;
  securityEpoch: number;
  binaryBase64: string;
  startChunkIndex?: number;
  chunkRawSize?: number;
  onProgress?: (progress: {
    stage: 'transferring' | 'verifying' | 'installing';
    bytesTransferred: number;
    totalBytes: number;
    chunkIndex: number;
    totalChunks: number;
    progressPercent: number;
  }) => Promise<void> | void;
  shouldCancel?: () => boolean;
}

export interface BleFirmwareTransferResult {
  completedTransfer: boolean;
  controllerVerified: boolean;
  bytesTransferred: number;
  lastChunkIndex: number;
  totalChunks: number;
  error?: string;
}

/**
 * Reliable sequence-numbered BLE GATT chunked firmware transfer engine.
 * Sends signed Ed25519 manifest -> sequential chunks with ACK & resume -> OTA_FINALIZE.
 * Never claims installation succeeded unless the controller confirms verification.
 */
export class BleFirmwareTransferService {
  constructor(private readonly cmdService: BleCommandService = bleCommandService) {}

  public async transferFirmwareOverBle(
    input: BleFirmwareTransferInput
  ): Promise<BleFirmwareTransferResult> {
    const cleanB64 = input.binaryBase64.replace(/^data:[^;]+;base64,/, '');
    const chunkBase64Chars = Math.max(64, Math.min(256, input.chunkRawSize ?? 120));
    const totalChunks = Math.max(1, Math.ceil(cleanB64.length / chunkBase64Chars));
    const estimatedTotalBytes = Math.floor((cleanB64.length * 3) / 4);
    const startIdx = Math.max(0, Math.min(totalChunks - 1, input.startChunkIndex ?? 0));

    // 1. Send authenticated signed OTA_MANIFEST
    const manifestAck = await this.cmdService.sendFirmwareOtaFrame({
      deviceIdentifier: input.deviceIdentifier,
      type: 'OTA_MANIFEST',
      cmdId: `ota_man_${createRandomNonceHex(4)}`,
      payload: {
        jobId: input.jobId,
        releaseId: input.releaseId,
        version: input.version,
        checksumSha256: input.checksumSha256,
        signatureEd25519: input.signatureEd25519,
        signingKeyId: input.signingKeyId,
        securityEpoch: input.securityEpoch,
        totalChunks,
        totalBytes: estimatedTotalBytes,
      },
    });

    if (!manifestAck.ok) {
      return {
        completedTransfer: false,
        controllerVerified: false,
        bytesTransferred: 0,
        lastChunkIndex: 0,
        totalChunks,
        error: manifestAck.message || 'Controller rejected OTA manifest.',
      };
    }

    // 2. Stream sequential chunks with resume support & ACK gating
    let lastChunkSent = startIdx;
    for (let idx = startIdx; idx < totalChunks; idx++) {
      if (input.shouldCancel?.()) {
        return {
          completedTransfer: false,
          controllerVerified: false,
          bytesTransferred: Math.round(((idx + 1) / totalChunks) * estimatedTotalBytes),
          lastChunkIndex: idx,
          totalChunks,
          error: 'Cancelled by user during BLE transfer.',
        };
      }

      const slice = cleanB64.slice(idx * chunkBase64Chars, (idx + 1) * chunkBase64Chars);
      const chunkRes = await this.cmdService.sendFirmwareOtaFrame({
        deviceIdentifier: input.deviceIdentifier,
        type: 'OTA_CHUNK',
        cmdId: `ota_chk_${idx}_${createRandomNonceHex(3)}`,
        payload: {
          jobId: input.jobId,
          seq: idx,
          total: totalChunks,
          dataB64: slice,
        },
      });

      if (!chunkRes.ok) {
        return {
          completedTransfer: false,
          controllerVerified: false,
          bytesTransferred: Math.round((idx / totalChunks) * estimatedTotalBytes),
          lastChunkIndex: idx,
          totalChunks,
          error: chunkRes.message || `BLE chunk #${idx} transfer failed.`,
        };
      }

      lastChunkSent = idx + 1;
      const bytesTransferred = Math.min(
        estimatedTotalBytes,
        Math.round((lastChunkSent / totalChunks) * estimatedTotalBytes)
      );
      const pct = Math.min(85, Math.round((lastChunkSent / totalChunks) * 85));
      await input.onProgress?.({
        stage: 'transferring',
        bytesTransferred,
        totalBytes: estimatedTotalBytes,
        chunkIndex: idx,
        totalChunks,
        progressPercent: pct,
      });
    }

    // 3. Finalize & instruct controller bootloader to verify SHA-256 + Ed25519 signature
    await input.onProgress?.({
      stage: 'verifying',
      bytesTransferred: estimatedTotalBytes,
      totalBytes: estimatedTotalBytes,
      chunkIndex: totalChunks - 1,
      totalChunks,
      progressPercent: 90,
    });

    const finalizeAck = await this.cmdService.sendFirmwareOtaFrame({
      deviceIdentifier: input.deviceIdentifier,
      type: 'OTA_FINALIZE',
      cmdId: `ota_fin_${createRandomNonceHex(4)}`,
      payload: {
        jobId: input.jobId,
        checksumSha256: input.checksumSha256,
        signatureEd25519: input.signatureEd25519,
      },
      timeoutMs: 12000,
    });

    return {
      completedTransfer: true,
      controllerVerified: finalizeAck.ok,
      bytesTransferred: estimatedTotalBytes,
      lastChunkIndex: totalChunks,
      totalChunks,
      error: finalizeAck.ok ? undefined : finalizeAck.message || 'Controller signature verification failed.',
    };
  }
}

export const bleFirmwareTransferService = new BleFirmwareTransferService();
