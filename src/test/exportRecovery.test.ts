import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { Blob as NodeBlob } from 'node:buffer';
import { Sha256Stream } from '../../supabase/functions/_shared/account-portability/sha256Stream';
import { checkedExportHandoff, openExportRecovery, readArchiveBlock, reconcileUpload, sealExportRecovery, EXPORT_UPLOAD_CHUNK_BYTES } from '../../supabase/functions/_shared/account-portability/exportRecovery';

describe('resumable export packaging', () => {
  it('resumes hashing at a non-block boundary with the same final archive hash', () => {
    const hash = new Sha256Stream();
    hash.updateText('first piece');
    const resumed = Sha256Stream.restore(hash.snapshot());
    resumed.updateText('second piece');
    expect(resumed.hex()).toBe(createHash('sha256').update('first piecesecond piece').digest('hex'));
  });

  it('builds a 6 MiB upload block across pieces and keeps the final partial block exact', async () => {
    const first = new NodeBlob([new Uint8Array(EXPORT_UPLOAD_CHUNK_BYTES - 2).fill(65)]);
    const last = new NodeBlob(['BCDEF']);
    const pieces = [{ path: 'first', bytes: first.size }, { path: 'last', bytes: last.size }];
    const read = (path: string) => Promise.resolve((path === 'first' ? first : last) as unknown as Blob);
    const block = await readArchiveBlock(pieces, 0, read);
    expect(block.length).toBe(6 * 1024 * 1024);
    expect([...block.slice(-3)]).toEqual([65, 66, 67]);
    expect(new TextDecoder().decode(await readArchiveBlock(pieces, block.length, read))).toBe('DEF');
  });

  it('recovers a block accepted before a worker died without hashing or appending it twice', async () => {
    const hash = new Sha256Stream();
    hash.updateText('abc');
    const checkpoint = { offset: 3, hash: hash.snapshot() };
    const resumed = await reconcileUpload(checkpoint, 6, 9, async () => new TextEncoder().encode('defghi'));
    expect(checkpoint.offset).toBe(6);
    resumed.updateText('ghi');
    expect(resumed.hex()).toBe(createHash('sha256').update('abcdefghi').digest('hex'));
    await expect(reconcileUpload(checkpoint, 2, 9, async () => new Uint8Array())).rejects.toThrow('Invalid');
  });

  it('rejects failed handoffs instead of silently discarding the response', async () => {
    await expect(checkedExportHandoff(async () => new Response('{}', { status: 503 }))).rejects.toThrow('503');
    await expect(checkedExportHandoff(async () => new Response('{"status":"failed"}'))).rejects.toThrow('failure');
    await expect(checkedExportHandoff(async () => new Response('{"status":"continue"}'))).resolves.toBeUndefined();
  });

  it('keeps recovery credentials encrypted and rejects another server key', async () => {
    const sealed = await sealExportRecovery({ passphrase: 'test export secret', state: { phase: 'assemble' } }, 'test-server-key');
    expect(sealed).not.toContain('test export secret');
    await expect(openExportRecovery(sealed, 'test-server-key')).resolves.toEqual({ passphrase: 'test export secret', state: { phase: 'assemble' } });
    await expect(openExportRecovery(sealed, 'wrong-key')).rejects.toThrow();
  });
});