import { describe, expect, it } from 'vitest';
import { attachmentUrlTtlSeconds } from '../../supabase/functions/_shared/attachment-url-ttl';
import { meetsTokenGate } from '../../supabase/functions/_shared/token-gate';
import { backupBytesProblem } from '../../supabase/functions/imessage-mind-sync/validate';

const sqlite = (extra = 0) => {
  const bytes = new Uint8Array(16 + extra);
  bytes.set(new TextEncoder().encode('SQLite format 3\0'));
  return bytes;
};

describe('room file links', () => {
  it('are short-lived for room files and an hour for a person\'s own files', () => {
    expect(attachmentUrlTtlSeconds({ room_id: 'room-1' })).toBe(600);
    expect(attachmentUrlTtlSeconds({ room_id: null })).toBe(3600);
  });
});

describe('extra agents token threshold', () => {
  it('needs a current holding of at least $50', () => {
    expect(meetsTokenGate(50)).toBe(true);
    expect(meetsTokenGate(49.99)).toBe(false);
    expect(meetsTokenGate(Number.NaN)).toBe(false);
  });
});

describe('mind backup uploads', () => {
  it('accept an encrypted blob and reject plain data marked encrypted', () => {
    expect(backupBytesProblem(new Uint8Array(64).fill(7), { encrypted: true })).toBeNull();
    expect(backupBytesProblem(sqlite(48), { encrypted: true })).not.toBeNull();
    expect(backupBytesProblem(new Uint8Array(8), { encrypted: true })).not.toBeNull();
  });
  it('require a real database with the declared size when unencrypted', () => {
    expect(backupBytesProblem(sqlite(100), { encrypted: false, backup_size_bytes: 116 })).toBeNull();
    expect(backupBytesProblem(sqlite(100), { encrypted: false, backup_size_bytes: 999 })).not.toBeNull();
    expect(backupBytesProblem(new Uint8Array(200).fill(1), { encrypted: false })).not.toBeNull();
  });
});
