import { supabase } from '@/integrations/supabase/client';
import { navigateDetachedPopup, safeAttachmentUrl } from '@/lib/safeUrl';

// Long enough to start the download, short enough that the link is useless
// once someone has been removed from the room.
const LEGACY_GROUP_LINK_SECONDS = 60;

/**
 * Opens an older room file. The link is made at the moment of the click, and
 * storage only makes one for people who are still active in the room.
 */
export async function openLegacyGroupAttachment(path: string | null | undefined): Promise<boolean> {
  if (!path) return false;
  // Open the tab first: browsers block tabs opened after an awaited call.
  const tab = window.open('', '_blank');
  const { data, error } = await supabase.storage
    .from('group-attachments')
    .createSignedUrl(path, LEGACY_GROUP_LINK_SECONDS);
  const safeUrl = !error ? safeAttachmentUrl(data?.signedUrl) : undefined;
  if (!safeUrl) {
    tab?.close();
    return false;
  }
  if (tab) {
    navigateDetachedPopup(tab, safeUrl);
  } else {
    window.location.assign(safeUrl);
  }
  return true;
}
