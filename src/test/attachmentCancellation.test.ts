import { describe, expect, it, vi } from 'vitest';
import { cancelDraftAttachment } from '../../supabase/functions/attachment-cancel/cancel-draft';

function client(rows: unknown[] = [{ id: 'draft' }]) {
  const query: any = {};
  for (const method of ['update', 'eq', 'is']) query[method] = vi.fn(() => query);
  query.select = vi.fn(async () => ({ data: rows, error: null }));
  const remove = vi.fn(async () => ({ error: null }));
  return { admin: { from: vi.fn(() => query), storage: { from: vi.fn(() => ({ remove })) } }, query, remove };
}

describe('draft attachment cancellation', () => {
  it('marks only the owner’s unsent draft cancelled and removes its files through Storage', async () => {
    const { admin, query, remove } = client();
    await cancelDraftAttachment(admin, {
      id: 'draft', bucket: 'chat-attachments', storage_path: 'owner/draft/file.png',
      derivatives: [{ storage_path: 'owner/draft/thumb.png' }, { storagePath: 'owner/draft/thumb.png' }],
    }, 'owner');
    expect(query.update).toHaveBeenCalledWith({ status: 'cancelled' });
    expect(query.eq).toHaveBeenCalledWith('user_id', 'owner');
    expect(query.is).toHaveBeenCalledWith('message_id', null);
    expect(query.is).toHaveBeenCalledWith('group_message_id', null);
    expect(remove).toHaveBeenCalledWith(['owner/draft/file.png', 'owner/draft/thumb.png']);
  });

  it('does not remove files if the draft was sent or ownership changed', async () => {
    const { admin, remove } = client([]);
    await expect(cancelDraftAttachment(admin, { id: 'draft', storage_path: 'private/file' }, 'owner'))
      .rejects.toThrow('no longer an unsent draft');
    expect(remove).not.toHaveBeenCalled();
  });
});