import { describe, expect, it } from 'vitest';
import {
  extractAuthUserAvatarUrl,
  normalizeProviderAvatarUrl,
} from '@/lib/defaultAvatar';
import { useCommonsStore } from '@/stores/commonsStore';

describe('default profile photos from Google, X, and GitHub', () => {
  it('upgrades X thumbnails to 400x400 and skips X generic egg avatars', () => {
    expect(
      normalizeProviderAvatarUrl('https://pbs.twimg.com/profile_images/12345/photo_normal.jpg'),
    ).toBe('https://pbs.twimg.com/profile_images/12345/photo_400x400.jpg');
    expect(
      normalizeProviderAvatarUrl('https://abs.twimg.com/sticky/default_profile_images/default_profile_normal.png'),
    ).toBeNull();
  });

  it('upgrades Google small avatars and rejects unsafe URLs', () => {
    expect(
      normalizeProviderAvatarUrl('https://lh3.googleusercontent.com/a/ACg8ocK123=s96-c'),
    ).toBe('https://lh3.googleusercontent.com/a/ACg8ocK123=s256-c');
    expect(normalizeProviderAvatarUrl('http://example.com/a.png')).toBeNull();
    expect(normalizeProviderAvatarUrl('javascript:alert(1)')).toBeNull();
    expect(normalizeProviderAvatarUrl('data:image/png;base64,abc')).toBeNull();
  });

  it('extracts Google avatar from user_metadata and respects explicit user choices', () => {
    expect(
      extractAuthUserAvatarUrl({ picture: 'https://lh3.googleusercontent.com/a/test=s96-c' }),
    ).toBe('https://lh3.googleusercontent.com/a/test=s256-c');

    useCommonsStore.getState().resetDemoState();
    const uid = 'google-user-1';
    useCommonsStore.getState().ensureViewerProfile({
      id: uid,
      email: 'alex@example.com',
      user_metadata: {
        full_name: 'Alex Rivera',
        avatar_url: 'https://lh3.googleusercontent.com/a/alex=s96-c',
      },
    });
    const created = useCommonsStore.getState().profiles.find((p) => p.id === `commons-user-${uid}`);
    expect(created?.avatarUrl).toBe('https://lh3.googleusercontent.com/a/alex=s256-c');

    // Linking X does NOT overwrite an existing avatar
    useCommonsStore
      .getState()
      .applyDefaultAvatarIfUnset(uid, 'https://pbs.twimg.com/profile_images/99/x_normal.jpg');
    const afterX = useCommonsStore.getState().profiles.find((p) => p.id === `commons-user-${uid}`);
    expect(afterX?.avatarUrl).toBe('https://lh3.googleusercontent.com/a/alex=s256-c');

    // Explicitly removing profile picture prevents future auto-fills from re-adding it
    useCommonsStore.getState().updateProfile(created!.handle, { avatarUrl: '' });
    const cleared = useCommonsStore.getState().profiles.find((p) => p.id === `commons-user-${uid}`);
    expect(cleared?.avatarUrl).toBeUndefined();
    expect(cleared?.avatarCleared).toBe(true);

    useCommonsStore.getState().ensureViewerProfile({
      id: uid,
      email: 'alex@example.com',
      user_metadata: {
        full_name: 'Alex Rivera',
        avatar_url: 'https://lh3.googleusercontent.com/a/alex=s96-c',
      },
    });
    useCommonsStore
      .getState()
      .applyDefaultAvatarIfUnset(uid, 'https://pbs.twimg.com/profile_images/99/x_normal.jpg');
    const stillCleared = useCommonsStore.getState().profiles.find((p) => p.id === `commons-user-${uid}`);
    expect(stillCleared?.avatarUrl).toBeUndefined();
  });

  it('fills an unset email-signup profile automatically when X or GitHub is linked', () => {
    useCommonsStore.getState().resetDemoState();
    const uid = 'email-user-2';
    useCommonsStore.getState().ensureViewerProfile({
      id: uid,
      email: 'sam@example.com',
      user_metadata: { full_name: 'Sam' },
    });
    const initial = useCommonsStore.getState().profiles.find((p) => p.id === `commons-user-${uid}`);
    expect(initial?.avatarUrl).toBeUndefined();

    useCommonsStore
      .getState()
      .applyDefaultAvatarIfUnset(uid, 'https://pbs.twimg.com/profile_images/77/sam_normal.png');
    const filled = useCommonsStore.getState().profiles.find((p) => p.id === `commons-user-${uid}`);
    expect(filled?.avatarUrl).toBe('https://pbs.twimg.com/profile_images/77/sam_400x400.png');
  });
});
