const SQLITE_HEADER = new TextEncoder().encode("SQLite format 3\0");
// Smallest possible encrypted backup: nonce and authentication tag.
const MIN_ENCRYPTED_BYTES = 32;

function isSqlite(body: Uint8Array): boolean {
  if (body.byteLength < SQLITE_HEADER.length) return false;
  return SQLITE_HEADER.every((byte, i) => body[i] === byte);
}

/** Returns why the uploaded bytes cannot be the declared kind of backup, or null when they can. */
export function backupBytesProblem(
  body: Uint8Array,
  meta: { encrypted: boolean; backup_size_bytes?: number | null },
): string | null {
  if (meta.encrypted) {
    if (isSqlite(body)) return "Backup is marked encrypted but contains an unencrypted database";
    if (body.byteLength < MIN_ENCRYPTED_BYTES) return "Encrypted backup is too short";
    return null;
  }
  if (!isSqlite(body)) return "Backup is not a SQLite database";
  if (typeof meta.backup_size_bytes === "number" && meta.backup_size_bytes !== body.byteLength) {
    return "Backup size does not match its metadata";
  }
  return null;
}
