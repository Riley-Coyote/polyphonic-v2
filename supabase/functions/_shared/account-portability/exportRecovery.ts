import { Sha256Stream } from "./sha256Stream.ts";

export const EXPORT_UPLOAD_CHUNK_BYTES = 6 * 1024 * 1024;
export const EXPORT_STALE_MS = 2 * 60 * 1000;

export interface ArchivePiece { path: string; bytes: number }
export interface UploadCheckpoint {
  url?: string;
  offset: number;
  hash?: ReturnType<Sha256Stream["snapshot"]>;
}

/** Exact-size TUS blocks, including blocks that cross staged object boundaries. */
export async function readArchiveBlock(
  pieces: ArchivePiece[], offset: number,
  download: (path: string) => Promise<Blob>,
): Promise<Uint8Array<ArrayBuffer>> {
  const total = pieces.reduce((sum, piece) => sum + piece.bytes, 0);
  const block = new Uint8Array(Math.min(EXPORT_UPLOAD_CHUNK_BYTES, total - offset));
  let position = 0;
  let written = 0;
  for (const piece of pieces) {
    const end = position + piece.bytes;
    if (end > offset && written < block.length) {
      const blob = await download(piece.path);
      if (blob.size !== piece.bytes) throw new Error("Staged archive size mismatch");
      const start = Math.max(0, offset - position);
      const take = Math.min(piece.bytes - start, block.length - written);
      block.set(new Uint8Array(await blob.slice(start, start + take).arrayBuffer()), written);
      written += take;
      offset += take;
    }
    position = end;
    if (written === block.length) break;
  }
  return block;
}

/** A server-accepted block may precede its checkpoint; rehash it, never append twice. */
export async function reconcileUpload(
  checkpoint: UploadCheckpoint, serverOffset: number, total: number,
  read: (offset: number) => Promise<Uint8Array>,
): Promise<Sha256Stream> {
  if (!Number.isSafeInteger(serverOffset) || serverOffset < checkpoint.offset || serverOffset > total) {
    throw new Error("Invalid archive upload offset");
  }
  const hash = checkpoint.hash ? Sha256Stream.restore(checkpoint.hash) : new Sha256Stream();
  while (checkpoint.offset < serverOffset) {
    const bytes = await read(checkpoint.offset);
    const accepted = bytes.subarray(0, serverOffset - checkpoint.offset);
    if (!accepted.length) throw new Error("Archive upload reconciliation made no progress");
    hash.update(accepted);
    checkpoint.offset += accepted.length;
  }
  checkpoint.hash = hash.snapshot();
  return hash;
}

export async function checkedExportHandoff(send: () => Promise<Response>): Promise<void> {
  const response = await send();
  const body = await response.text();
  if (!response.ok) throw new Error(`Export handoff rejected (${response.status})`);
  const result = JSON.parse(body);
  if (result.status === "failed" || result.error) throw new Error("Export slice reported failure");
}

// Recovery includes encryption material. Seal it with the server credential;
// never expose it in the user-readable jobs table or in logs.
export async function sealExportRecovery(value: unknown, credential: string): Promise<string> {
  const key = await recoveryKey(credential);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = new Uint8Array(await crypto.subtle.encrypt(
    { name: "AES-GCM", iv }, key, new TextEncoder().encode(JSON.stringify(value)),
  ));
  return JSON.stringify({ iv: [...iv], data: [...encrypted] });
}

export async function openExportRecovery<T>(text: string, credential: string): Promise<T> {
  const { iv, data } = JSON.parse(text);
  const decoded = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: new Uint8Array(iv) }, await recoveryKey(credential), new Uint8Array(data),
  );
  return JSON.parse(new TextDecoder().decode(decoded));
}

async function recoveryKey(credential: string): Promise<CryptoKey> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`account-export-recovery:${credential}`));
  return crypto.subtle.importKey("raw", bytes, "AES-GCM", false, ["encrypt", "decrypt"]);
}