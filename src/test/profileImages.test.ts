import { describe, expect, it, vi } from 'vitest';
const { from } = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { from } }));
import { PROFILE_IMAGE_MAX_BYTES, saveProfileImages, validateProfileImage } from '@/lib/profileImages';

describe('profile image uploads', () => {
  it('accepts supported image formats within the upload limit', () => {
    for (const type of ['image/jpeg', 'image/png', 'image/webp', 'image/gif']) {
      expect(() => validateProfileImage({ type, size: PROFILE_IMAGE_MAX_BYTES })).not.toThrow();
    }
  });
  it('rejects script-capable SVGs and non-images', () => {
    for (const type of ['image/svg+xml', 'text/html', 'application/pdf']) {
      expect(() => validateProfileImage({ type, size: 100 })).toThrow('Choose a JPG');
    }
  });
  it('rejects empty and oversized files', () => {
    for (const size of [0, PROFILE_IMAGE_MAX_BYTES + 1]) {
      expect(() => validateProfileImage({ type: 'image/png', size })).toThrow('5 MB');
    }
  });
  it('saves both images without replacing other profile settings', async () => {
    from.mockReturnValueOnce({ select: () => ({ eq: () => ({ single: async () => ({
      data: { theme: { accent: 'original', studio: { links: [{ label: 'Home', url: 'https://example.org' }] } } }, error: null,
    }) }) }) });
    const select = vi.fn().mockResolvedValue({ data: [{ handle: 'owner' }], error: null });
    const eq = vi.fn().mockReturnValue({ select });
    const update = vi.fn().mockReturnValue({ eq });
    from.mockReturnValueOnce({ update });
    await saveProfileImages('owner', 'https://example.org/avatar.png', 'https://example.org/banner.png');
    expect(eq).toHaveBeenCalledWith('handle', 'owner');
    expect(update).toHaveBeenCalledWith({ theme: { accent: 'original', studio: {
      links: [{ label: 'Home', url: 'https://example.org' }],
      avatarUrl: 'https://example.org/avatar.png', coverImageUrl: 'https://example.org/banner.png',
    } } });
  });
  it('does not report success when ownership rules refuse the save', async () => {
    from.mockReturnValueOnce({ select: () => ({ eq: () => ({ single: async () => ({ data: { theme: {} }, error: null }) }) }) });
    from.mockReturnValueOnce({ update: () => ({ eq: () => ({ select: async () => ({ data: [], error: null }) }) }) });
    await expect(saveProfileImages('someone-else', '', '')).rejects.toThrow('could not be saved');
  });
  it('succeeds via commons-api for brand-new users who have not claimed a profiles_public row yet', async () => {
    const { supabase } = await import('@/integrations/supabase/client');
    const invoke = vi.fn().mockResolvedValue({ data: { ok: true }, error: null });
    (supabase as unknown as { functions?: { invoke: typeof invoke } }).functions = { invoke };
    from.mockReturnValueOnce({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }),
    });
    await expect(
      saveProfileImages('new-member', 'https://example.org/google.png', ''),
    ).resolves.toBeUndefined();
    expect(invoke).toHaveBeenCalledWith('commons-api', {
      body: {
        action: 'set_profile_images',
        handle: 'new-member',
        avatar_url: 'https://example.org/google.png',
        cover_image_url: '',
      },
    });
    delete (supabase as unknown as { functions?: unknown }).functions;
  });
});