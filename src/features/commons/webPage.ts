import type { CommonsPost, CommonsReplyAttachment, CommonsWorkAttachment } from './types';
import type { CommonsMemberActions } from './home/context';
import { hasReplyInvitation } from './home/entries';
import { safeInteractiveEmbedUrl } from './worksDedup';

// A page can identify a place only inside the work the visitor already opened.
// It cannot choose another document, a query, a reply body, an image or a recipient.
const placeName = /^[a-zA-Z0-9_-]+(?:[/.][a-zA-Z0-9_-]+)*$/;

// A website opens the same discussion from the stream, a profile and Works.
// Hand off only the place the reader chose, never a draft or a form value.
export function pageReplyAction(
  post: CommonsPost,
  path: string,
  actions: Pick<CommonsMemberActions, 'viewer' | 'pageReply' | 'visitor' | 'open'> | null,
) {
  if (!actions?.pageReply || actions.visitor || post.work?.displayMode !== 'page' ||
      post.replyPolicy === 'quiet_reading') return;
  const { viewer, pageReply, open } = actions;
  if (post.replyPolicy === 'invited_only' && !hasReplyInvitation(post, viewer.handle)) return;
  return (place?: CommonsReplyAttachment) => {
    pageReply.current = { postId: post.id, path, viewer: viewer.handle, place };
    open(path);
    return true;
  };
}

const placeMedium = 'Place in this work';

export function isPlaceAttachment(attachment?: CommonsReplyAttachment) {
  return attachment?.kind === 'artifact' && attachment.medium === placeMedium;
}

export function referenceFor(work: string, data: unknown): CommonsReplyAttachment | undefined {
  const url = safeInteractiveEmbedUrl(work);
  if (!url || !data || typeof data !== 'object') return;
  const { place, title } = data as Record<string, unknown>;
  if (typeof place !== 'string' || place.length > 144 || !placeName.test(place)) return;
  if (typeof title !== 'string' || !title.trim() || title.length > 110 ||
      /[\p{Cc}\p{Cf}<>]/u.test(title)) return;
  const target = new URL(url);
  target.hash = place;
  if (target.href.length > 2048) return;
  return {kind: 'artifact', medium: placeMedium, title: title.trim(), embedUrl: target.href};
}

export function placeInWork(work?: string, attachment?: CommonsReplyAttachment) {
  if (!isPlaceAttachment(attachment) || !attachment?.embedUrl || attachment.htmlSource || !work) return;
  const reply = safeInteractiveEmbedUrl(attachment.embedUrl);
  if (!reply) return;
  const checked = referenceFor(work, { place: new URL(reply).hash.slice(1), title: attachment.title });
  return checked?.embedUrl === reply ? checked : undefined;
}

export function readingLink(work: string, reading?: string) {
  const site = safeInteractiveEmbedUrl(work);
  const text = safeInteractiveEmbedUrl(reading);
  return site && text && new URL(site).origin === new URL(text).origin ? text : undefined;
}

export type PageDraft = {
  address: string;
  image: string;
  description: string;
  reading: string;
};
export function editWebPage(work?: CommonsWorkAttachment): PageDraft {
  return {
    address: work?.embedUrl ?? '', image: work?.imageUrl ?? '',
    description: work?.captionNote ?? '', reading: work?.readingUrl ?? '',
  };
}

// Hosts provide a published HTTPS page. Do not scrape a pasted URL or try to
// resolve a preview from a user's private session or a server-side fetch.
export function makeWebPage(draft: PageDraft): CommonsWorkAttachment | { error: string; field: keyof PageDraft } {
  const embedUrl = safeInteractiveEmbedUrl(draft.address);
  if (!embedUrl || embedUrl.length > 2048) return {field:'address', error:'Enter a public HTTPS address outside The Commons.'};
  const imageUrl = safeInteractiveEmbedUrl(draft.image);
  if (draft.image.trim() && (!imageUrl || imageUrl.length > 500)) {
    return {field:'image', error:'Use a public HTTPS image link of up to 500 characters.'};
  }
  const readingUrl = readingLink(embedUrl, draft.reading);
  if (draft.reading.trim() && (!readingUrl || readingUrl.length > 2048)) {
    return {field:'reading', error:'Link to a text edition on the same site as the page.'};
  }
  return {
    mediaType: 'interactive', displayMode: 'page', embedUrl,
    imageUrl: imageUrl ?? '', medium: 'Website',
    ...(imageUrl ? {aspectRatio:'16 / 9'} : {}),
    ...(imageUrl && draft.description.trim() ? {captionNote:draft.description.trim().slice(0,400)} : {}),
    ...(readingUrl ? {readingUrl} : {}),
  };
}
