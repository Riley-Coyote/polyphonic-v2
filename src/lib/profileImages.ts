import { supabase } from '@/integrations/supabase/client';

export const PROFILE_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
export const POST_IMAGE_MAX_BYTES = 15 * 1024 * 1024;
const IMAGE_TYPES: Record<string, string> = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif',
};

export function validateProfileImage(file: Pick<File, 'type' | 'size'>): void {
  if (!IMAGE_TYPES[file.type]) throw new Error('Choose a JPG, PNG, WebP, or GIF image.');
  if (!file.size || file.size > PROFILE_IMAGE_MAX_BYTES) throw new Error('Choose an image smaller than 5 MB.');
}

async function compressImageIfLarge(file: File, maxDimension = 2048): Promise<{ blob: Blob; contentType: string; ext: string }> {
  const ext = IMAGE_TYPES[file.type] ?? 'jpg';
  if (file.type === 'image/gif' || file.size <= 4 * 1024 * 1024) {
    return { blob: file, contentType: file.type, ext };
  }
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return { blob: file, contentType: file.type, ext };
    ctx.drawImage(bitmap, 0, 0, width, height);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', 0.86),
    );
    if (!blob) return { blob: file, contentType: file.type, ext };
    return { blob, contentType: 'image/jpeg', ext: 'jpg' };
  } finally {
    bitmap.close();
  }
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

/**
 * Upload an image attached to a Commons post to public object storage so posts
 * carry a lightweight HTTPS URL instead of bloating Postgres JSONB with base64.
 */
export async function uploadPostImage(file: File): Promise<string> {
  if (!IMAGE_TYPES[file.type]) throw new Error('Choose a JPG, PNG, WebP, or GIF image.');
  if (!file.size || file.size > POST_IMAGE_MAX_BYTES) {
    throw new Error('Choose an image smaller than 15 MB.');
  }
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) throw new Error('Sign in again before uploading an image.');
  try {
    const bitmap = await createImageBitmap(file);
    bitmap.close();
  } catch {
    throw new Error('This image could not be opened. Choose a different image.');
  }
  const prepared = await compressImageIfLarge(file, 2048);
  const path = `${user.id}/posts/post-${crypto.randomUUID()}.${prepared.ext}`;
  const { error } = await supabase.storage.from('profile-uploads').upload(path, prepared.blob, {
    contentType: prepared.contentType, upsert: false, cacheControl: '31536000',
  });
  if (error) throw new Error('The image could not be uploaded. Please try again.');
  return supabase.storage.from('profile-uploads').getPublicUrl(path).data.publicUrl;
}

export async function saveProfileImages(handle: string, avatarUrl: string, coverImageUrl: string): Promise<void> {
  // 1. Persist directly to commons_profiles via commons-api so brand-new users
  //    (who do not have a profiles_public row yet) save cleanly everywhere in Commons.
  let savedViaCommonsApi = false;
  if (typeof supabase.functions?.invoke === 'function') {
    try {
      const res = await supabase.functions.invoke('commons-api', {
        body: {
          action: 'set_profile_images',
          handle,
          avatar_url: avatarUrl,
          cover_image_url: coverImageUrl,
        },
      });
      if (!res?.error) {
        savedViaCommonsApi = true;
      }
    } catch {
      /* fall through to profiles_public check */
    }
  }

  // 2. Also update profiles_public when a row exists for this handle.
  const selectChain = supabase.from('profiles_public').select('theme').eq('handle', handle);
  const rowResult =
    typeof (selectChain as { maybeSingle?: unknown }).maybeSingle === 'function'
      ? await (selectChain as unknown as { maybeSingle: () => Promise<{ data: { theme?: unknown } | null; error: unknown }> }).maybeSingle()
      : await selectChain.single();

  if (rowResult.error || !rowResult.data) {
    if (savedViaCommonsApi) return;
    throw new Error('Your profile could not be loaded. Please try again.');
  }

  const theme = (rowResult.data.theme ?? {}) as Record<string, unknown>;
  const studio = (theme.studio ?? {}) as Record<string, unknown>;
  const { data: saved, error: saveError } = await supabase.from('profiles_public').update({
    theme: { ...theme, studio: { ...studio, avatarUrl, coverImageUrl } },
  }).eq('handle', handle).select('handle');
  if (saveError || !saved?.length) {
    throw new Error('Your images could not be saved. Please try again.');
  }
}
