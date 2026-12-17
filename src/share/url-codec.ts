export const MAX_SHARE_URL_LENGTH = 16_384;
export const MAX_DECOMPRESSED_BYTES = 512 * 1024;

const HASH_PREFIX = "#d=";
const VERSION_PREFIX = "v1.";
const BASE64URL_PATTERN = /^[A-Za-z0-9_-]+$/;
const PAYLOAD_TOO_LARGE_ERROR = "Shared diagram payload is too large";

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return btoa(binary).replace(/\+/gu, "-").replace(/\//gu, "_").replace(/=+$/u, "");
}

function fromBase64Url(payload: string): Uint8Array<ArrayBuffer> {
  const base64 = payload.replace(/-/gu, "+").replace(/_/gu, "/");
  const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
  let binary: string;
  try {
    binary = atob(padded);
  } catch {
    throw new Error("Invalid shared diagram payload");
  }
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

async function readAll(
  reader: ReadableStreamDefaultReader<Uint8Array<ArrayBuffer>>,
  maxBytes?: number,
): Promise<Uint8Array<ArrayBuffer>> {
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    if (value !== undefined) {
      total += value.length;
      if (maxBytes !== undefined && total > maxBytes) {
        void reader.cancel();
        throw new Error(PAYLOAD_TOO_LARGE_ERROR);
      }
      chunks.push(value);
    }
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.length;
  }
  return merged;
}

async function deflateRaw(bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const stream = new CompressionStream("deflate-raw");
  const writer = stream.writable.getWriter();
  const reader = stream.readable.getReader();
  const write = (async () => {
    await writer.write(bytes);
    await writer.close();
  })();
  const [, result] = await Promise.all([write, readAll(reader)]);
  return result;
}

async function inflateRaw(bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const stream = new DecompressionStream("deflate-raw");
  const writer = stream.writable.getWriter();
  const reader = stream.readable.getReader();
  const write = (async () => {
    await writer.write(bytes);
    await writer.close();
  })();
  try {
    const [, result] = await Promise.all([write, readAll(reader, MAX_DECOMPRESSED_BYTES)]);
    return result;
  } catch (error) {
    if (error instanceof Error && error.message === PAYLOAD_TOO_LARGE_ERROR) {
      throw error;
    }
    throw new Error("Corrupted shared diagram payload", { cause: error });
  }
}

export function extractDiagramHashParam(hash: string): string | null {
  if (!hash.includes(HASH_PREFIX)) {
    return null;
  }
  const start = hash.indexOf(HASH_PREFIX) + HASH_PREFIX.length;
  const encoded = hash.slice(start);
  if (!encoded.startsWith(VERSION_PREFIX)) {
    throw new Error("Unsupported shared diagram version");
  }
  const payload = encoded.slice(VERSION_PREFIX.length);
  if (payload.length === 0 || !BASE64URL_PATTERN.test(payload)) {
    throw new Error("Invalid shared diagram payload");
  }
  return payload;
}

export async function encodeDiagramHash(diagramJson: string): Promise<string> {
  const bytes = new TextEncoder().encode(diagramJson);
  const compressed = await deflateRaw(bytes);
  return `${HASH_PREFIX}${VERSION_PREFIX}${toBase64Url(compressed)}`;
}

export async function decodeDiagramHash(hash: string): Promise<string> {
  const payload = extractDiagramHashParam(hash);
  if (payload === null) {
    throw new Error("Missing shared diagram hash");
  }
  const compressed = fromBase64Url(payload);
  const inflated = await inflateRaw(compressed);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(inflated);
  } catch {
    throw new Error("Corrupted shared diagram payload");
  }
}
