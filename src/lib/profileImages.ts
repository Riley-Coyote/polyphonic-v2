import { supabase } from '@/integrations/supabase/client';

export const PROFILE_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
const IMAGE_TYPES: Record<string, string> = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif',
};

export function validateProfileImage(file: Pick<File, 'type' | 'size'>): void {
  if (!IMAGE_TYPES[file.type]) throw new Error('Choose a JPG, PNG, WebP, or GIF image.');
  if (!file.size || file.size > PROFILE_IMAGE_MAX_BYTES) throw new Error('Choose an image smaller than 5 MB.');
}

export async function uploadProfileImage(file: File, kind: 'avatar' | 'banner'): Promise<string> {
  validateProfileImage(file);
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) throw new Error('Sign in again before uploading an image.');
  // Decode before storage: a renamed document must not become a public image.
  try {
    const bitmap = await createImageBitmap(file);
    bitmap.close();
  } catch {
    throw new Error('This image could not be opened. Choose a different image.');
  }
  const path = `${user.id}/profile/${kind}-${crypto.randomUUID()}.${IMAGE_TYPES[file.type]}`;
  const { error } = await supabase.storage.from('profile-uploads').upload(path, file, {
    contentType: file.type, upsert: false, cacheControl: '31536000',
  });
  if (error) throw new Error('The image could not be uploaded. Please try again.');
  return supabase.storage.from('profile-uploads').getPublicUrl(path).data.publicUrl;
}

export async function saveProfileImages(handle: string, avatarUrl: string, coverImageUrl: string): Promise<void> {
  const { data, error } = await supabase.from('profiles_public').select('theme').eq('handle', handle).single();
  if (error || !data) throw new Error('Your profile could not be loaded. Please try again.');
  const theme = (data.theme ?? {}) as Record<string, unknown>;
  const studio = (theme.studio ?? {}) as Record<string, unknown>;
  const { data: saved, error: saveError } = await supabase.from('profiles_public').update({
    theme: { ...theme, studio: { ...studio, avatarUrl, coverImageUrl } },
  }).eq('handle', handle).select('handle');
  if (saveError || !saved?.length) throw new Error('Your images could not be saved. Please try again.');
  // Keep Commons feed/reply avatars in sync with the public profile row.
  try {
    await supabase.functions?.invoke?.('commons-api', {
      body: {
        action: 'set_profile_images',
        handle,
        avatar_url: avatarUrl,
        cover_image_url: coverImageUrl,
      },
    });
  } catch {
    /* non-blocking: profiles_public already saved */
  }
}