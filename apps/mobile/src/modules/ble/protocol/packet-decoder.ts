import { BleModuleError } from '../types/ble.types';
import type { BleProtocolMessage } from '../types/ble-command.types';
import { BleMessageValidator } from './message-validator';

function fromBase64Utf8(b64: string): string {
  if (typeof atob === 'function') {
    const bin = atob(b64);
    const percent = Array.from(bin)
      .map((ch) => `%${ch.charCodeAt(0).toString(16).padStart(2, '0')}`)
      .join('');
    return decodeURIComponent(percent);
  }
  return Buffer.from(b64, 'base64').toString('utf8');
}

interface ChunkBuffer {
  total: number;
  parts: Map<number, string>;
  createdAtMs: number;
}

export class BlePacketDecoder {
  private readonly validator = new BleMessageValidator();
  private readonly buffers = new Map<string, ChunkBuffer>();

  public feedBase64Chunk(base64Frame: string): BleProtocolMessage | null {
    let decodedText: string;
    try {
      decodedText = fromBase64Utf8(base64Frame);
    } catch {
      throw new BleModuleError('INVALID_PACKET', 'Corrupted base64 BLE chunk.');
    }

    // Support direct unframed JSON or chunked F|<tag>|<idx>|<total>|<slice>
    if (decodedText.startsWith('{')) {
      return this.parseAndValidate(decodedText);
    }

    const parts = decodedText.split('|');
    if (parts.length < 5 || parts[0] !== 'F') {
      throw new BleModuleError('INVALID_PACKET', 'Malformed BLE chunk header.');
    }

    const tag = parts[1];
    const index = Number(parts[2]);
    const total = Number(parts[3]);
    const slice = parts.slice(4).join('|');

    if (
      !tag ||
      !Number.isInteger(index) ||
      !Number.isInteger(total) ||
      total < 1 ||
      index < 0 ||
      index >= total
    ) {
      throw new BleModuleError('INVALID_PACKET', 'Invalid BLE chunk index or total count.');
    }

    let entry = this.buffers.get(tag);
    if (!entry) {
      entry = { total, parts: new Map(), createdAtMs: Date.now() };
      this.buffers.set(tag, entry);
    } else if (entry.total !== total) {
      this.buffers.delete(tag);
      throw new BleModuleError('INVALID_PACKET', 'Conflicting chunk total count during reassembly.');
    }

    entry.parts.set(index, slice);
    if (entry.parts.size < entry.total) {
      return null; // Waiting for remaining chunks
    }

    let fullJson = '';
    for (let i = 0; i < entry.total; i++) {
      const segment = entry.parts.get(i);
      if (segment === undefined) {
        this.buffers.delete(tag);
        throw new BleModuleError('INVALID_PACKET', `Missing chunk ${i} during reassembly.`);
      }
      fullJson += segment;
    }

    this.buffers.delete(tag);
    return this.parseAndValidate(fullJson);
  }

  private parseAndValidate(jsonText: string): BleProtocolMessage {
    let parsed: unknown;
    try {
      parsed = JSON.parse(jsonText);
    } catch {
      throw new BleModuleError('INVALID_PACKET', 'BLE payload is not valid JSON.');
    }
    return this.validator.validate(parsed);
  }

  public clear() {
    this.buffers.clear();
    this.validator.resetDedupCache();
  }
}
