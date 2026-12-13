/**
 * Pure extractor gathering every visual creation, generated image, attachment,
 * artifact, and cited web source from the active conversation thread.
 */

import type { Artifact } from '@/stores/artifactStore';
import type { Message } from '@/stores/threadStore';

export interface ThreadVisualItem {
  id: string;
  url: string;
  alt: string;
  kind: 'image' | 'video';
  messageId: string;
}

export interface ThreadSourceItem {
  url: string;
  host: string;
  title: string;
  messageId: string;
}

export interface ThreadCreationsBundle {
  visuals: ThreadVisualItem[];
  artifacts: Artifact[];
  sources: ThreadSourceItem[];
}

const MD_IMAGE_RE = /!\[([^\]]*)\]\((https?:\/\/[^\s)]+|data:image\/[^\s)]+)\)/g;
const MD_LINK_RE = /(?<!!)\[([^\]]{1,140})\]\((https?:\/\/[^\s)]+)\)/g;
const BARE_URL_RE = /\bhttps?:\/\/[^\s<>"'`)\]]+/g;

function cleanHost(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname.replace(/^www\./, '');
  } catch {
    return rawUrl;
  }
}

function isSafeHttpOrDataImage(url: string): boolean {
  return /^https?:\/\//i.test(url) || /^data:image\//i.test(url);
}

function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function extractThreadCreations(
  messages: readonly Message[],
  artifacts: readonly Artifact[],
): ThreadCreationsBundle {
  const visuals: ThreadVisualItem[] = [];
  const seenVisualUrls = new Set<string>();
  const sources: ThreadSourceItem[] = [];
  const seenSourceUrls = new Set<string>();

  const pushVisual = (url: string, alt: string, kind: 'image' | 'video', messageId: string) => {
    const trimmed = url.trim();
    if (!trimmed || seenVisualUrls.has(trimmed)) return;
    if (kind === 'image' && !isSafeHttpOrDataImage(trimmed)) return;
    if (kind === 'video' && !isSafeHttpUrl(trimmed)) return;
    seenVisualUrls.add(trimmed);
    visuals.push({
      id: `${messageId}:v:${visuals.length}`,
      url: trimmed,
      alt: alt.trim() || (kind === 'video' ? 'Video' : 'Image'),
      kind,
      messageId,
    });
  };

  const pushSource = (url: string, title: string, messageId: string) => {
    const trimmed = url.trim().replace(/[.,;:!?]+$/, '');
    if (!trimmed || !isSafeHttpUrl(trimmed) || seenSourceUrls.has(trimmed)) return;
    // Skip direct image storage URLs already shown as visual creations
    if (seenVisualUrls.has(trimmed) || /\.(png|jpe?g|webp|gif|mp4|mov)(\?|$)/i.test(trimmed)) {
      return;
    }
    seenSourceUrls.add(trimmed);
    const host = cleanHost(trimmed);
    sources.push({
      url: trimmed,
      host,
      title: title.trim() || host,
      messageId,
    });
  };

  for (const msg of messages) {
    const mid = msg.id;

    // 1. Structured attachments on message
    if (Array.isArray(msg.attachments)) {
      for (const att of msg.attachments) {
        if (!att) continue;
        // Current messages store these fields on the descriptor/meta envelope;
        // retain support for the flat fields used by older saved messages.
        const legacy = att as typeof att & { mimeType?: string; dataUrl?: string; name?: string };
        const metaMime = typeof att.meta?.mime === 'string' ? att.meta.mime : '';
        const mime = (att.descriptor?.mimeType || legacy.mimeType || metaMime).toLowerCase();
        const url = att.url || legacy.dataUrl || att.descriptor?.preview?.url || '';
        const name = att.descriptor?.name || legacy.name ||
          (typeof att.meta?.name === 'string' ? att.meta.name : '');
        if (att.type === 'image' || mime.startsWith('image/')) {
          pushVisual(url, name || 'Attachment', 'image', mid);
        } else if (att.descriptor?.kind === 'video' || mime.startsWith('video/')) {
          pushVisual(url, name || 'Video', 'video', mid);
        }
      }
    }

    // 2. Structured media metadata on message (generated images/videos, citations)
    const meta = (msg as unknown as { metadata?: Record<string, unknown> | null }).metadata;
    if (meta && typeof meta === 'object') {
      const genImages = meta.generated_images ?? meta.images;
      if (Array.isArray(genImages)) {
        for (const img of genImages) {
          if (typeof img === 'string') pushVisual(img, 'Generated image', 'image', mid);
          else if (img && typeof img === 'object') {
            const obj = img as Record<string, unknown>;
            const u = typeof obj.url === 'string' ? obj.url : typeof obj.src === 'string' ? obj.src : '';
            const a = typeof obj.prompt === 'string' ? obj.prompt : typeof obj.alt === 'string' ? obj.alt : 'Generated image';
            if (u) pushVisual(u, a, 'image', mid);
          }
        }
      }
      const citations = meta.citations ?? meta.sources;
      if (Array.isArray(citations)) {
        for (const c of citations) {
          if (typeof c === 'string') {
            pushSource(c, cleanHost(c), mid);
          } else if (c && typeof c === 'object') {
            const obj = c as Record<string, unknown>;
            const u = typeof obj.url === 'string' ? obj.url : typeof obj.href === 'string' ? obj.href : '';
            const t = typeof obj.title === 'string' ? obj.title : typeof obj.name === 'string' ? obj.name : '';
            if (u) pushSource(u, t, mid);
          }
        }
      }
    }

    // 3. Markdown images & web citations in message text
    const text = typeof msg.content === 'string' ? msg.content : '';
    if (text) {
      let m: RegExpExecArray | null;
      MD_IMAGE_RE.lastIndex = 0;
      while ((m = MD_IMAGE_RE.exec(text)) !== null) {
        pushVisual(m[2], m[1] || 'Image', 'image', mid);
      }
      MD_LINK_RE.lastIndex = 0;
      while ((m = MD_LINK_RE.exec(text)) !== null) {
        pushSource(m[2], m[1], mid);
      }
      BARE_URL_RE.lastIndex = 0;
      while ((m = BARE_URL_RE.exec(text)) !== null) {
        pushSource(m[0], '', mid);
      }
    }
  }

  return {
    visuals: visuals.reverse(),
    artifacts: [...artifacts].reverse(),
    sources: sources.reverse().slice(0, 30),
  };
}
