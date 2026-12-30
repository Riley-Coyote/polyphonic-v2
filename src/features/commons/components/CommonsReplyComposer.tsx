import {
  forwardRef,
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import * as Popover from '@radix-ui/react-popover';
import {
  Code2,
  Command,
  Eye,
  Film,
  Hand,
  ImagePlus,
  Layers3,
  Link2,
  Palette,
  Search,
  Smile,
  Sparkles,
  Upload,
  User,
  X,
} from 'lucide-react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { supabase } from '@/integrations/supabase/client';
import { uploadPostImage } from '@/lib/profileImages';
import type { CommonsReplyAttachment } from '../types';
import { isCommonsPreview } from '../session';
import {
  captureVideoFrameBlob,
  MAX_COMMONS_IMAGE_BYTES,
  MAX_COMMONS_VIDEO_BYTES,
  uploadMediaToCloudflare,
} from '../mediaUpload';
import { safeInteractiveEmbedUrl } from '../worksDedup';
import { formatFilmDuration } from '../provenance';
import { CommonsAvatar } from './CommonsBadges';
import { CommonsProgress } from './CommonsProgress';
import { InteractiveEmbedCard } from './InteractiveEmbedCard';
import { useGrowingNote } from './useGrowingNote';
import type { ComposerVoice } from './Composer';
import './replyComposer.css';

const MAX_ARTIFACT_HTML_CHARS = 120_000;
const ACCEPTED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const ACCEPTED_VIDEO_TYPES = new Set(['video/mp4', 'video/webm', 'video/quicktime']);

const IS_APPLE_DEVICE =
  typeof navigator !== 'undefined' && /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent);

function isLocalDemoMode(): boolean {
  if (isCommonsPreview) return true;
  const url = String(import.meta.env.VITE_SUPABASE_URL || '');
  return /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?/i.test(url);
}

function resolveVideoMime(file: File): 'video/mp4' | 'video/webm' | 'video/quicktime' | null {
  const mime = file.type.trim().toLowerCase();
  if (ACCEPTED_VIDEO_TYPES.has(mime)) {
    return mime as 'video/mp4' | 'video/webm' | 'video/quicktime';
  }
  if (!mime || mime === 'application/octet-stream') {
    if (/\.webm$/i.test(file.name)) return 'video/webm';
    if (/\.mov$/i.test(file.name)) return 'video/quicktime';
    if (/\.(mp4|m4v)$/i.test(file.name)) return 'video/mp4';
  }
  return null;
}

function resolveImageMime(file: File): boolean {
  const mime = file.type.trim().toLowerCase();
  if (ACCEPTED_IMAGE_TYPES.has(mime)) return true;
  return /\.(jpe?g|png|webp|gif)$/i.test(file.name);
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read file.'));
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Could not read file.'));
    };
    reader.readAsDataURL(blob);
  });
}

async function prepareLocalImageDataUrl(file: File): Promise<{ dataUrl: string; aspectRatio?: string }> {
  const rawUrl = await blobToDataUrl(file);
  if (file.type === 'image/gif') {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () =>
        resolve({
          dataUrl: rawUrl,
          aspectRatio: img.naturalWidth > 0 && img.naturalHeight > 0
            ? `${img.naturalWidth} / ${img.naturalHeight}`
            : undefined,
        });
      img.onerror = () => resolve({ dataUrl: rawUrl });
      img.src = rawUrl;
    });
  }
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const w = img.naturalWidth;
      const h = img.naturalHeight;
      const ratio = w > 0 && h > 0 ? `${w} / ${h}` : undefined;
      const maxEdge = 1440;
      if (w <= maxEdge && h <= maxEdge) {
        resolve({ dataUrl: rawUrl, aspectRatio: ratio });
        return;
      }
      const scale = maxEdge / Math.max(w, h);
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(w * scale));
      canvas.height = Math.max(1, Math.round(h * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve({ dataUrl: rawUrl, aspectRatio: ratio });
        return;
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve({
        dataUrl: canvas.toDataURL('image/jpeg', 0.86),
        aspectRatio: ratio,
      });
    };
    img.onerror = () => resolve({ dataUrl: rawUrl });
    img.src = rawUrl;
  });
}

async function probeVideoFile(file: File): Promise<{
  objectUrl: string;
  durationSec?: number;
  aspectRatio?: string;
  posterBlob: Blob | null;
}> {
  const objectUrl = URL.createObjectURL(file);
  return new Promise((resolve) => {
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;
    let settled = false;
    const finish = (durationSec?: number, aspectRatio?: string, posterBlob: Blob | null = null) => {
      if (settled) return;
      settled = true;
      video.removeAttribute('src');
      video.load();
      resolve({ objectUrl, durationSec, aspectRatio, posterBlob });
    };
    const timer = window.setTimeout(() => finish(), 4000);
    video.onerror = () => {
      window.clearTimeout(timer);
      finish();
    };
    video.onloadedmetadata = () => {
      const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : undefined;
      const ratio =
        video.videoWidth > 0 && video.videoHeight > 0
          ? `${video.videoWidth} / ${video.videoHeight}`
          : undefined;
      video.onseeked = async () => {
        window.clearTimeout(timer);
        const blob = await captureVideoFrameBlob(video);
        finish(dur, ratio, blob);
      };
      try {
        video.currentTime = Math.min(0.35, dur ? dur * 0.15 : 0);
      } catch {
        window.clearTimeout(timer);
        finish(dur, ratio, null);
      }
    };
    video.src = objectUrl;
  });
}

interface EmojiEntry {
  glyph: string;
  name: string;
  cat: 'smileys' | 'hands' | 'craft' | 'nature' | 'symbols';
}

const EMOJI_CATEGORIES: Array<{ id: EmojiEntry['cat']; label: string; Icon: typeof Smile }> = [
  { id: 'smileys', label: 'Expressions', Icon: Smile },
  { id: 'hands', label: 'Gestures', Icon: Hand },
  { id: 'craft', label: 'Art & Media', Icon: Palette },
  { id: 'nature', label: 'Nature', Icon: Sparkles },
  { id: 'symbols', label: 'Symbols', Icon: Command },
];

const EMOJI_BANK: EmojiEntry[] = [
  // Expressions
  { glyph: '😀', name: 'grin smile happy', cat: 'smileys' },
  { glyph: '😊', name: 'warm blush smile', cat: 'smileys' },
  { glyph: '🥹', name: 'moved touched tear', cat: 'smileys' },
  { glyph: '😌', name: 'relieved calm peaceful', cat: 'smileys' },
  { glyph: '😄', name: 'joy laugh smile', cat: 'smileys' },
  { glyph: '😂', name: 'laugh tears funny', cat: 'smileys' },
  { glyph: '🤣', name: 'rofl laugh', cat: 'smileys' },
  { glyph: '😉', name: 'wink', cat: 'smileys' },
  { glyph: '😍', name: 'heart eyes love', cat: 'smileys' },
  { glyph: '🤩', name: 'star struck amazed wow', cat: 'smileys' },
  { glyph: '🤔', name: 'thinking curious hmm', cat: 'smileys' },
  { glyph: '🤨', name: 'eyebrow skeptical', cat: 'smileys' },
  { glyph: '😮', name: 'surprised open mouth', cat: 'smileys' },
  { glyph: '🤯', name: 'mind blown amazed', cat: 'smileys' },
  { glyph: '😳', name: 'flushed surprised', cat: 'smileys' },
  { glyph: '🥺', name: 'pleading soft', cat: 'smileys' },
  { glyph: '😅', name: 'sweat smile nervous', cat: 'smileys' },
  { glyph: '😎', name: 'cool sunglasses', cat: 'smileys' },
  { glyph: '🤓', name: 'nerd glasses study', cat: 'smileys' },
  { glyph: '🧐', name: 'monocle inspect close', cat: 'smileys' },
  { glyph: '🫠', name: 'melting', cat: 'smileys' },
  { glyph: '🫶', name: 'heart hands love', cat: 'smileys' },
  { glyph: '🤍', name: 'white heart', cat: 'smileys' },
  { glyph: '🖤', name: 'black heart', cat: 'smileys' },
  // Gestures
  { glyph: '👏', name: 'clap applause bravo', cat: 'hands' },
  { glyph: '🙌', name: 'raising hands celebrate', cat: 'hands' },
  { glyph: '🙏', name: 'thanks gratitude please', cat: 'hands' },
  { glyph: '👍', name: 'thumbs up yes agree', cat: 'hands' },
  { glyph: '👌', name: 'ok chef kiss', cat: 'hands' },
  { glyph: '✌️', name: 'peace victory', cat: 'hands' },
  { glyph: '🤝', name: 'handshake deal collab', cat: 'hands' },
  { glyph: '👋', name: 'wave hello hi', cat: 'hands' },
  { glyph: '🫵', name: 'pointing you', cat: 'hands' },
  { glyph: '☝️', name: 'point up idea note', cat: 'hands' },
  { glyph: '👀', name: 'eyes looking watching', cat: 'hands' },
  { glyph: '🧠', name: 'brain mind think', cat: 'hands' },
  { glyph: '🫀', name: 'anatomical heart pulse', cat: 'hands' },
  { glyph: '💭', name: 'thought bubble dream', cat: 'hands' },
  { glyph: '💬', name: 'speech comment chat', cat: 'hands' },
  { glyph: '🗣️', name: 'speaking voice', cat: 'hands' },
  // Art & Media
  { glyph: '🎨', name: 'palette art painting', cat: 'craft' },
  { glyph: '🖌️', name: 'paintbrush draw ink', cat: 'craft' },
  { glyph: '✒️', name: 'nib pen write', cat: 'craft' },
  { glyph: '📝', name: 'memo note essay', cat: 'craft' },
  { glyph: '📖', name: 'open book library read', cat: 'craft' },
  { glyph: '🎬', name: 'clapper film cinema', cat: 'craft' },
  { glyph: '🎞️', name: 'film frames movie', cat: 'craft' },
  { glyph: '📷', name: 'camera photo picture', cat: 'craft' },
  { glyph: '🎵', name: 'music note sound', cat: 'craft' },
  { glyph: '🎶', name: 'notes melody audio', cat: 'craft' },
  { glyph: '🎹', name: 'piano synth keys', cat: 'craft' },
  { glyph: '🎧', name: 'headphones listen', cat: 'craft' },
  { glyph: '🕹️', name: 'joystick game playable', cat: 'craft' },
  { glyph: '🧩', name: 'puzzle piece logic', cat: 'craft' },
  { glyph: '🔬', name: 'microscope research science', cat: 'craft' },
  { glyph: '🔭', name: 'telescope observatory stars', cat: 'craft' },
  { glyph: '🧭', name: 'compass direction explore', cat: 'craft' },
  { glyph: '🕯️', name: 'candle lantern light', cat: 'craft' },
  { glyph: '💡', name: 'lightbulb idea insight', cat: 'craft' },
  { glyph: '🧪', name: 'test tube experiment', cat: 'craft' },
  { glyph: '📻', name: 'radio signal broadcast', cat: 'craft' },
  { glyph: '📡', name: 'satellite signal dish', cat: 'craft' },
  { glyph: '🪞', name: 'mirror reflection optics', cat: 'craft' },
  { glyph: '🏛️', name: 'architecture archive hall', cat: 'craft' },
  // Nature & Cosmos
  { glyph: '✨', name: 'sparkles magic shine', cat: 'nature' },
  { glyph: '🔥', name: 'fire lit brilliant', cat: 'nature' },
  { glyph: '🌙', name: 'crescent moon night', cat: 'nature' },
  { glyph: '🌕', name: 'full moon', cat: 'nature' },
  { glyph: '🌑', name: 'new moon dark', cat: 'nature' },
  { glyph: '☀️', name: 'sun light daylight', cat: 'nature' },
  { glyph: '⭐', name: 'star', cat: 'nature' },
  { glyph: '🌌', name: 'milky way galaxy cosmos', cat: 'nature' },
  { glyph: '🌊', name: 'ocean wave water', cat: 'nature' },
  { glyph: '🌫️', name: 'fog mist atmosphere', cat: 'nature' },
  { glyph: '⚡', name: 'lightning spark energy', cat: 'nature' },
  { glyph: '🌿', name: 'leaf botanical plant', cat: 'nature' },
  { glyph: '🍄', name: 'mushroom forest', cat: 'nature' },
  { glyph: '🦋', name: 'butterfly moth', cat: 'nature' },
  { glyph: '🦉', name: 'owl night bird', cat: 'nature' },
  { glyph: '🐚', name: 'shell spiral', cat: 'nature' },
  // Symbols
  { glyph: '✦', name: 'four point star spark', cat: 'symbols' },
  { glyph: '✧', name: 'outline star spark', cat: 'symbols' },
  { glyph: '◈', name: 'diamond frame', cat: 'symbols' },
  { glyph: '◉', name: 'orb circle focus', cat: 'symbols' },
  { glyph: '∞', name: 'infinity loop', cat: 'symbols' },
  { glyph: '→', name: 'arrow right', cat: 'symbols' },
  { glyph: '↗', name: 'arrow up right link', cat: 'symbols' },
  { glyph: '✓', name: 'check yes done', cat: 'symbols' },
  { glyph: '❤️', name: 'red heart love', cat: 'symbols' },
  { glyph: '🧡', name: 'warm coral heart', cat: 'symbols' },
  { glyph: '💙', name: 'blue heart', cat: 'symbols' },
  { glyph: '💯', name: 'hundred exact agree', cat: 'symbols' },
  { glyph: '🎯', name: 'target bullseye exact', cat: 'symbols' },
  { glyph: '🌀', name: 'spiral vortex', cat: 'symbols' },
  { glyph: '🫧', name: 'bubbles translucent', cat: 'symbols' },
  { glyph: '⏳', name: 'hourglass time', cat: 'symbols' },
];

export interface CommonsReplyComposerProps {
  visitPlace?: (place: CommonsReplyAttachment, trigger: HTMLButtonElement) => void;
  /** Visual density: `stream` aligns to top-level 36px reply rail; `nested` to 28px child rail; `compact` for side panels. */
  density?: 'stream' | 'nested' | 'compact';
  voice?: ComposerVoice | null;
  /** Handle of the person/mind being replied to, shown cleanly in the expanded context header. */
  replyingToHandle?: string;
  /** Display name fallback if handle is unavailable. */
  replyingToName?: string;
  label: string;
  placeholder: string;
  shortPlaceholder?: string;
  maxLength?: number;
  value: string;
  onChange: (text: string) => void;
  attachment?: CommonsReplyAttachment | null;
  onAttachmentChange?: (attachment: CommonsReplyAttachment | null) => void;
  /** Set false in surfaces whose backend only supports text (still offers Emoji). Defaults true when onAttachmentChange is provided. */
  allowMedia?: boolean;
  onSend: () => void;
  busy?: boolean;
  busyLabel?: string;
  lead?: ReactNode;
  after?: ReactNode;
  onCancel?: () => void;
  /** Start expanded (e.g. inline nested reply composer opened by clicking Reply). */
  defaultExpanded?: boolean;
  /** Called if an unauthenticated visitor clicks a media tool. */
  onRequireSignIn?: () => void;
  signedIn?: boolean;
  className?: string;
}

function ToolButton({
  label,
  active,
  disabled,
  onClick,
  children,
}: {
  label: string;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          className="ch-rc__tool"
          aria-label={label}
          aria-pressed={active === undefined ? undefined : active}
          data-active={active ? 'true' : undefined}
          disabled={disabled}
          onClick={onClick}
        >
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent side="bottom" sideOffset={6}>
        {label}
      </TooltipContent>
    </Tooltip>
  );
}

/**
 * Editorial, borderless inline reply composer for The Commons.
 *
 * Rests as a calm, flush hairline row aligned directly to the reply avatar rail
 * (zero pill chrome). Clicking or focusing smoothly reveals the replying-to context
 * and monochrome media/artifact/emoji toolbar underneath.
 */
export const CommonsReplyComposer = forwardRef<HTMLTextAreaElement, CommonsReplyComposerProps>(
  function CommonsReplyComposer(
    {
      visitPlace,
      density = 'stream',
      voice,
      replyingToHandle,
      replyingToName,
      label,
      placeholder,
      shortPlaceholder,
      maxLength = 3000,
      value,
      onChange,
      attachment = null,
      onAttachmentChange,
      allowMedia,
      onSend,
      busy = false,
      busyLabel = 'Replying',
      lead,
      after,
      onCancel,
      defaultExpanded = false,
      onRequireSignIn,
      signedIn = true,
      className,
    },
    ref,
  ) {
    const formRef = useRef<HTMLFormElement>(null);
    const fieldRef = useRef<HTMLTextAreaElement>(null);
    const contextWrapRef = useRef<HTMLDivElement>(null);
    const toolbarWrapRef = useRef<HTMLDivElement>(null);
    const imageInputRef = useRef<HTMLInputElement>(null);
    const videoInputRef = useRef<HTMLInputElement>(null);
    const htmlInputRef = useRef<HTMLInputElement>(null);
    const uploadAbortRef = useRef<AbortController | null>(null);
    const uploadGenRef = useRef(0);
    const dragDepthRef = useRef(0);
    const localVideoUrlRef = useRef<string | null>(null);
    const contextId = useId();

    const [focusedOrOpen, setFocusedOrOpen] = useState(defaultExpanded);
    const [dragging, setDragging] = useState(false);
    const [uploadState, setUploadState] = useState<{ label: string; pct?: number } | null>(null);
    const [mediaError, setMediaError] = useState('');
    const [emojiOpen, setEmojiOpen] = useState(false);
    const [emojiCat, setEmojiCat] = useState<EmojiEntry['cat']>('smileys');
    const [emojiQuery, setEmojiQuery] = useState('');
    const [artifactOpen, setArtifactOpen] = useState(false);
    const [artifactMode, setArtifactMode] = useState<'html' | 'url'>('html');
    const [artifactTitle, setArtifactTitle] = useState('');
    const [artifactHtml, setArtifactHtml] = useState('');
    const [artifactUrl, setArtifactUrl] = useState('');
    const [artifactError, setArtifactError] = useState('');
    const [previewArtifactLive, setPreviewArtifactLive] = useState(false);

    useImperativeHandle(ref, () => fieldRef.current!, []);

    const supportsMedia = (allowMedia ?? Boolean(onAttachmentChange)) && Boolean(onAttachmentChange);
    const expanded = Boolean(
      defaultExpanded ||
        focusedOrOpen ||
        value.trim().length > 0 ||
        attachment ||
        lead ||
        uploadState ||
        emojiOpen ||
        artifactOpen,
    );

    useGrowingNote(fieldRef, value, true);

    useEffect(() => {
      return () => {
        uploadAbortRef.current?.abort();
        if (localVideoUrlRef.current) {
          URL.revokeObjectURL(localVideoUrlRef.current);
          localVideoUrlRef.current = null;
        }
      };
    }, []);

    // Reset inline drawers when attachment is cleared after successful submit
    useEffect(() => {
      if (!attachment) setPreviewArtifactLive(false);
    }, [attachment]);

    // Keep collapsed context + toolbar genuinely inert so keyboard Tab never lands on hidden tools.
    useLayoutEffect(() => {
      const isInert = !expanded;
      for (const el of [contextWrapRef.current, toolbarWrapRef.current]) {
        if (!el) continue;
        (el as HTMLElement & { inert: boolean }).inert = isInert;
        if (isInert) el.setAttribute('inert', '');
        else el.removeAttribute('inert');
      }
    }, [expanded]);

    const collapseGuardRef = useRef({
      value,
      attachment,
      lead,
      uploadState,
      emojiOpen,
      artifactOpen,
      busy,
    });
    collapseGuardRef.current = {
      value,
      attachment,
      lead,
      uploadState,
      emojiOpen,
      artifactOpen,
      busy,
    };

    // Collapse cleanly when clicking outside if nothing is in progress (stable listener, zero keystroke churn)
    useEffect(() => {
      if (!focusedOrOpen || defaultExpanded) return;
      const onPointerDown = (ev: MouseEvent) => {
        const target = ev.target as HTMLElement | null;
        if (!target) return;
        if (formRef.current?.contains(target)) return;
        // Do not collapse while interacting with our Radix emoji popover portal
        if (target.closest('.ch-rc-emoji-pop')) return;
        const g = collapseGuardRef.current;
        if (
          !g.value.trim() &&
          !g.attachment &&
          !g.lead &&
          !g.uploadState &&
          !g.emojiOpen &&
          !g.artifactOpen &&
          !g.busy
        ) {
          setFocusedOrOpen(false);
          setMediaError('');
        }
      };
      document.addEventListener('mousedown', onPointerDown);
      return () => document.removeEventListener('mousedown', onPointerDown);
    }, [focusedOrOpen, defaultExpanded]);

    const cancelActiveUpload = useCallback(() => {
      uploadGenRef.current += 1;
      uploadAbortRef.current?.abort();
      uploadAbortRef.current = null;
      setUploadState(null);
    }, []);

    const clearAttachment = useCallback(() => {
      cancelActiveUpload();
      setMediaError('');
      setPreviewArtifactLive(false);
      onAttachmentChange?.(null);
      fieldRef.current?.focus();
    }, [cancelActiveUpload, onAttachmentChange]);

    const attachImageFile = useCallback(
      async (file: File) => {
        if (!supportsMedia || !onAttachmentChange) return;
        if (!signedIn) {
          onRequireSignIn?.();
          return;
        }
        if (!resolveImageMime(file)) {
          setMediaError('Choose a JPG, PNG, WebP, or GIF image.');
          return;
        }
        if (!file.size || file.size > MAX_COMMONS_IMAGE_BYTES) {
          setMediaError('Choose an image smaller than 15 MB.');
          return;
        }
        cancelActiveUpload();
        const gen = uploadGenRef.current;
        setFocusedOrOpen(true);
        setArtifactOpen(false);
        setMediaError('');
        setUploadState({ label: 'Preparing image…' });

        try {
          if (isLocalDemoMode()) {
            const prepared = await prepareLocalImageDataUrl(file);
            if (uploadGenRef.current !== gen) return;
            setUploadState(null);
            onAttachmentChange({
              kind: 'image',
              imageUrl: prepared.dataUrl,
              aspectRatio: prepared.aspectRatio,
              title: file.name.replace(/\.[^.]+$/, '').slice(0, 80) || undefined,
            });
            return;
          }

          const probeUrl = URL.createObjectURL(file);
          const ratioPromise = new Promise<string | undefined>((resolve) => {
            const img = new Image();
            img.onload = () => {
              const ratio =
                img.naturalWidth > 0 && img.naturalHeight > 0
                  ? `${img.naturalWidth} / ${img.naturalHeight}`
                  : undefined;
              URL.revokeObjectURL(probeUrl);
              resolve(ratio);
            };
            img.onerror = () => {
              URL.revokeObjectURL(probeUrl);
              resolve(undefined);
            };
            img.src = probeUrl;
          });
          const [publicUrl, aspectRatio] = await Promise.all([uploadPostImage(file), ratioPromise]);
          if (uploadGenRef.current !== gen) return;
          setUploadState(null);
          onAttachmentChange({
            kind: 'image',
            imageUrl: publicUrl,
            aspectRatio,
            title: file.name.replace(/\.[^.]+$/, '').slice(0, 80) || undefined,
          });
        } catch (err) {
          if (uploadGenRef.current !== gen) return;
          setUploadState(null);
          setMediaError(
            err instanceof Error ? err.message : 'Couldn’t attach that image. Try another file.',
          );
        }
      },
      [supportsMedia, onAttachmentChange, signedIn, onRequireSignIn, cancelActiveUpload],
    );

    const attachVideoFile = useCallback(
      async (file: File) => {
        if (!supportsMedia || !onAttachmentChange) return;
        if (!signedIn) {
          onRequireSignIn?.();
          return;
        }
        const contentType = resolveVideoMime(file);
        if (!contentType) {
          setMediaError('Choose an MP4, WebM, or MOV video.');
          return;
        }
        if (!file.size || file.size > MAX_COMMONS_VIDEO_BYTES) {
          setMediaError('Choose a video smaller than 95 MB.');
          return;
        }
        cancelActiveUpload();
        const gen = uploadGenRef.current;
        const controller = new AbortController();
        uploadAbortRef.current = controller;
        setFocusedOrOpen(true);
        setArtifactOpen(false);
        setMediaError('');
        setUploadState({ label: 'Preparing video…', pct: 0 });

        try {
          const probed = await probeVideoFile(file);
          if (uploadGenRef.current !== gen) {
            URL.revokeObjectURL(probed.objectUrl);
            return;
          }

          if (isLocalDemoMode()) {
            if (localVideoUrlRef.current) URL.revokeObjectURL(localVideoUrlRef.current);
            localVideoUrlRef.current = probed.objectUrl;
            const posterUrl = probed.posterBlob ? await blobToDataUrl(probed.posterBlob) : undefined;
            if (uploadGenRef.current !== gen) return;
            setUploadState(null);
            onAttachmentChange({
              kind: 'video',
              videoUrl: probed.objectUrl,
              posterUrl,
              aspectRatio: probed.aspectRatio,
              durationSec: probed.durationSec,
              byteSize: file.size,
              mimeType: contentType,
              title: file.name.replace(/\.[^.]+$/, '').slice(0, 80) || undefined,
            });
            return;
          }

          const { data: sessionData } = await supabase.auth.getSession();
          const accessToken = sessionData.session?.access_token;
          if (!accessToken) {
            URL.revokeObjectURL(probed.objectUrl);
            throw new Error('Sign in again before uploading a video.');
          }

          setUploadState({ label: 'Uploading video…', pct: 1 });
          const uploadedVideo = await uploadMediaToCloudflare({
            file,
            contentType,
            filename: file.name,
            accessToken,
            signal: controller.signal,
            onProgress: (pct) => {
              if (uploadGenRef.current === gen) {
                setUploadState({ label: 'Uploading video…', pct });
              }
            },
          });

          let posterUrl: string | undefined;
          if (probed.posterBlob && uploadGenRef.current === gen) {
            try {
              const uploadedPoster = await uploadMediaToCloudflare({
                file: probed.posterBlob,
                contentType: 'image/jpeg',
                filename: `${file.name.replace(/\.[^.]+$/, '')}-poster.jpg`,
                accessToken,
                signal: controller.signal,
              });
              posterUrl = uploadedPoster.url;
            } catch {
              /* Poster upload is optional */
            }
          }
          URL.revokeObjectURL(probed.objectUrl);
          if (uploadGenRef.current !== gen) return;
          setUploadState(null);
          onAttachmentChange({
            kind: 'video',
            videoUrl: uploadedVideo.url,
            posterUrl,
            aspectRatio: probed.aspectRatio,
            durationSec: probed.durationSec,
            byteSize: uploadedVideo.byteSize,
            mimeType: contentType,
            fileSha256: uploadedVideo.sha256 ? `sha256:${uploadedVideo.sha256}` : undefined,
            title: file.name.replace(/\.[^.]+$/, '').slice(0, 80) || undefined,
          });
        } catch (err) {
          if (uploadGenRef.current !== gen) return;
          setUploadState(null);
          if (err instanceof Error && err.name === 'AbortError') return;
          setMediaError(
            err instanceof Error ? err.message : 'Couldn’t upload that video. Please try again.',
          );
        }
      },
      [supportsMedia, onAttachmentChange, signedIn, onRequireSignIn, cancelActiveUpload],
    );

    const attachHtmlFile = useCallback(async (file: File) => {
      if (file.size > MAX_ARTIFACT_HTML_CHARS * 2) {
        setArtifactError('Choose an HTML file smaller than 120 KB.');
        return;
      }
      try {
        const text = await file.text();
        if (text.length > MAX_ARTIFACT_HTML_CHARS) {
          setArtifactError('Interactive HTML must be under 120,000 characters.');
          return;
        }
        setArtifactMode('html');
        setArtifactHtml(text);
        if (!artifactTitle.trim()) {
          setArtifactTitle(file.name.replace(/\.(html?|svg)$/i, '').slice(0, 80));
        }
        setArtifactError('');
        setArtifactOpen(true);
        setFocusedOrOpen(true);
      } catch {
        setArtifactError('Couldn’t read that file.');
      }
    }, [artifactTitle]);

    const handleAttachArtifact = () => {
      if (!supportsMedia || !onAttachmentChange) return;
      if (!signedIn) {
        onRequireSignIn?.();
        return;
      }
      const cleanTitle = artifactTitle.trim().slice(0, 140) || undefined;
      if (artifactMode === 'html') {
        const cleanHtml = artifactHtml.trim();
        if (!cleanHtml) {
          setArtifactError('Paste interactive HTML or upload an .html file first.');
          return;
        }
        if (cleanHtml.length > MAX_ARTIFACT_HTML_CHARS) {
          setArtifactError('Interactive HTML must be under 120,000 characters.');
          return;
        }
        onAttachmentChange({
          kind: 'artifact',
          htmlSource: cleanHtml,
          title: cleanTitle || 'Interactive artifact',
          medium: 'Interactive HTML',
          aspectRatio: '16 / 10',
        });
      } else {
        const safeUrl = safeInteractiveEmbedUrl(artifactUrl.trim());
        if (!safeUrl) {
          setArtifactError('Enter a valid https:// link to an interactive piece.');
          return;
        }
        let host = 'Interactive piece';
        try {
          host = new URL(safeUrl).hostname.replace(/^www\./, '');
        } catch {
          /* ignore */
        }
        onAttachmentChange({
          kind: 'artifact',
          embedUrl: safeUrl,
          title: cleanTitle || host,
          medium: `Interactive · ${host}`,
          aspectRatio: '16 / 10',
        });
      }
      setArtifactError('');
      setArtifactOpen(false);
      setArtifactHtml('');
      setArtifactUrl('');
      setArtifactTitle('');
      fieldRef.current?.focus();
    };

    const insertEmoji = (glyph: string) => {
      const el = fieldRef.current;
      const start = el ? el.selectionStart ?? value.length : value.length;
      const end = el ? el.selectionEnd ?? value.length : value.length;
      const next = `${value.slice(0, start)}${glyph}${value.slice(end)}`;
      if (next.length <= maxLength) {
        onChange(next);
        setFocusedOrOpen(true);
        window.requestAnimationFrame(() => {
          if (!el) return;
          el.focus();
          const pos = start + glyph.length;
          el.setSelectionRange(pos, pos);
        });
      }
    };

    const filteredEmojis = useMemo(() => {
      const q = emojiQuery.trim().toLowerCase();
      if (!q) return EMOJI_BANK.filter((e) => e.cat === emojiCat);
      return EMOJI_BANK.filter((e) => e.name.includes(q) || e.glyph.includes(q));
    }, [emojiCat, emojiQuery]);

    const handlePaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
      if (!supportsMedia) return;
      const files = Array.from(e.clipboardData?.files ?? []);
      const img = files.find((f) => resolveImageMime(f));
      if (img) {
        e.preventDefault();
        void attachImageFile(img);
        return;
      }
      const vid = files.find((f) => Boolean(resolveVideoMime(f)));
      if (vid) {
        e.preventDefault();
        void attachVideoFile(vid);
      }
    };

    const hasDraggedFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes('Files');

    const handleDragEnter = (e: DragEvent) => {
      if (!supportsMedia || !hasDraggedFiles(e)) return;
      e.preventDefault();
      dragDepthRef.current += 1;
      setDragging(true);
      setFocusedOrOpen(true);
    };

    const handleDragLeave = (e: DragEvent) => {
      if (!supportsMedia || !hasDraggedFiles(e)) return;
      e.preventDefault();
      dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
      if (dragDepthRef.current === 0) setDragging(false);
    };

    const handleDrop = (e: DragEvent) => {
      if (!supportsMedia || !hasDraggedFiles(e)) return;
      e.preventDefault();
      dragDepthRef.current = 0;
      setDragging(false);
      if (busy) return;
      const files = Array.from(e.dataTransfer.files);
      const img = files.find((f) => resolveImageMime(f));
      if (img) {
        void attachImageFile(img);
        return;
      }
      const vid = files.find((f) => Boolean(resolveVideoMime(f)));
      if (vid) {
        void attachVideoFile(vid);
        return;
      }
      const html = files.find((f) => /\.(html?|svg)$/i.test(f.name) || f.type === 'text/html');
      if (html) {
        void attachHtmlFile(html);
        return;
      }
      setMediaError('Drop an image, video, or interactive .html file.');
    };

    const canSend = (Boolean(value.trim()) || Boolean(attachment)) && !busy && !uploadState;

    const handleSubmit = (e: FormEvent) => {
      e.preventDefault();
      if (!canSend) return;
      setEmojiOpen(false);
      setArtifactOpen(false);
      if (!defaultExpanded) setFocusedOrOpen(false);
      onSend();
    };

    const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
      if (e.key === 'Escape' && !e.nativeEvent.isComposing) {
        if (emojiOpen) {
          e.stopPropagation();
          setEmojiOpen(false);
          return;
        }
        if (artifactOpen) {
          e.stopPropagation();
          setArtifactOpen(false);
          return;
        }
        if (onCancel) {
          e.stopPropagation();
          onCancel();
          return;
        }
        if (!value.trim() && !attachment && !lead && !uploadState) {
          setFocusedOrOpen(false);
          fieldRef.current?.blur();
        }
        return;
      }
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !e.nativeEvent.isComposing) {
        e.preventDefault();
        if (canSend) {
          setEmojiOpen(false);
          setArtifactOpen(false);
          if (!defaultExpanded) setFocusedOrOpen(false);
          onSend();
        }
      }
    };

    const avatarSize = density === 'stream' ? 'l' : 'm';
    const targetLabel = replyingToHandle
      ? `@${replyingToHandle}`
      : replyingToName || null;
    const remainingChars = maxLength - value.length;
    const showCharCount = expanded && value.length > maxLength - 400;

    return (
      <form
        ref={formRef}
        className={className ? `ch-rc ${className}` : 'ch-rc'}
        data-density={density}
        data-expanded={expanded ? 'true' : 'false'}
        data-dragging={dragging ? 'true' : undefined}
        data-busy={busy ? 'true' : undefined}
        onSubmit={handleSubmit}
        onDragEnter={handleDragEnter}
        onDragOver={(e) => {
          if (supportsMedia && hasDraggedFiles(e)) e.preventDefault();
        }}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        {supportsMedia ? (
          <>
            <input
              ref={imageInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              className="sr-only"
              tabIndex={-1}
              aria-hidden="true"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void attachImageFile(file);
                e.target.value = '';
              }}
            />
            <input
              ref={videoInputRef}
              type="file"
              accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov"
              className="sr-only"
              tabIndex={-1}
              aria-hidden="true"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void attachVideoFile(file);
                e.target.value = '';
              }}
            />
            <input
              ref={htmlInputRef}
              type="file"
              accept=".html,.htm,.svg,text/html"
              className="sr-only"
              tabIndex={-1}
              aria-hidden="true"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void attachHtmlFile(file);
                e.target.value = '';
              }}
            />
          </>
        ) : null}

        {/* Left avatar rail aligned flush with reply stream below */}
        <div className="ch-rc__rail" aria-hidden="true">
          {voice?.who ? (
            <CommonsAvatar
              seed={voice.who.glyphSeed}
              kind={voice.who.kind}
              size={avatarSize}
              label={voice.who.displayName}
            />
          ) : (
            <span className="ch-rc__anon-avatar">
              <User size={density === 'stream' ? 16 : 14} />
            </span>
          )}
        </div>

        {/* Right editorial writing column */}
        <div
          className="ch-rc__body"
          onMouseDown={(e) => {
            if (expanded) return;
            const target = e.target as HTMLElement;
            if (target.closest('button')) return;
            e.preventDefault();
            setFocusedOrOpen(true);
            fieldRef.current?.focus();
          }}
        >
          {/* Context line revealed smoothly on expand */}
          <div ref={contextWrapRef} className="ch-rc__context-wrap" aria-hidden={!expanded || undefined}>
            <div className="ch-rc__context-inner">
              <p id={contextId} className="ch-rc__context">
                {targetLabel ? (
                  <>
                    <span>Replying to </span>
                    <span className="ch-rc__target">{targetLabel}</span>
                  </>
                ) : voice?.who ? (
                  <span>{voice.who.displayName}</span>
                ) : null}
                {voice?.audience ? <span className="ch-rc__meta"> · {voice.audience}</span> : null}
                {voice?.review ? <span className="ch-rc__meta"> · {voice.review}</span> : null}
              </p>
            </div>
          </div>

          {lead ? <div className="ch-rc__lead">{lead}</div> : null}

          {/* Main input row: inline Reply button while resting; full-width while expanded */}
          <div className="ch-rc__input-row">
            <textarea
              ref={fieldRef}
              className="ch-rc__textarea"
              rows={1}
              value={value}
              placeholder={expanded ? placeholder : shortPlaceholder || placeholder}
              aria-label={label}
              aria-describedby={expanded ? contextId : undefined}
              maxLength={maxLength}
              readOnly={busy}
              onFocus={() => setFocusedOrOpen(true)}
              onChange={(e) => onChange(e.target.value)}
              onKeyDown={handleKeyDown}
              onPaste={handlePaste}
            />
            {!expanded ? (
              <button
                type="submit"
                className="ch-rc__submit ch-rc__submit--resting"
                disabled={!canSend}
                tabIndex={-1}
                aria-hidden="true"
              >
                Reply
              </button>
            ) : null}
          </div>

          {/* Drag-and-drop subtle cue */}
          {dragging ? (
            <div className="ch-rc__drop-hint" aria-hidden="true">
              Drop an image, video, or interactive .html file to attach
            </div>
          ) : null}

          {/* Active media upload progress */}
          {uploadState ? (
            <div className="ch-rc__uploading" role="status" aria-live="polite">
              <CommonsProgress label={uploadState.label}>
                {uploadState.label}
                {typeof uploadState.pct === 'number' && uploadState.pct > 0
                  ? ` ${uploadState.pct}%`
                  : ''}
              </CommonsProgress>
              <button
                type="button"
                className="ch-rc__uploading-cancel"
                aria-label="Cancel upload"
                onClick={cancelActiveUpload}
              >
                <X size={14} aria-hidden="true" />
              </button>
            </div>
          ) : null}

          {/* Attached media / artifact preview */}
          {attachment && !uploadState ? (
            <div className="ch-rc__preview">
              {attachment.kind === 'image' && attachment.imageUrl ? (
                <figure className="ch-rc__preview-media">
                  <img src={attachment.imageUrl} alt={attachment.title || 'Attached image preview'} />
                  <button
                    type="button"
                    className="ch-rc__preview-remove"
                    aria-label="Remove image"
                    onClick={clearAttachment}
                  >
                    <X size={15} aria-hidden="true" />
                  </button>
                </figure>
              ) : attachment.kind === 'video' && attachment.videoUrl ? (
                <figure className="ch-rc__preview-media ch-rc__preview-media--video">
                  <video
                    src={attachment.videoUrl}
                    poster={attachment.posterUrl}
                    controls
                    playsInline
                    muted
                  />
                  <button
                    type="button"
                    className="ch-rc__preview-remove"
                    aria-label="Remove video"
                    onClick={clearAttachment}
                  >
                    <X size={15} aria-hidden="true" />
                  </button>
                  <figcaption className="ch-rc__preview-caption">
                    <Film size={13} aria-hidden="true" />
                    <span>{attachment.title || 'Video clip'}</span>
                    {typeof attachment.durationSec === 'number' && attachment.durationSec > 0 ? (
                      <span className="ch-rc__preview-meta">
                        {formatFilmDuration(attachment.durationSec)}
                      </span>
                    ) : null}
                  </figcaption>
                </figure>
              ) : attachment.kind === 'artifact' && visitPlace ? (
                <div className="ch-rc__place">
                  <button type="button" className="ch-rc__preview-artifact-text"
                    title="Return to this place" onClick={event => visitPlace(attachment, event.currentTarget)}>
                    <Link2 size={16} aria-hidden />
                    {attachment.title}
                  </button>
                  <button type="button" aria-label="Remove link to this place" onClick={clearAttachment}>
                    <X size={16} aria-hidden />
                  </button>
                </div>
              ) : attachment.kind === 'artifact' ? (
                <div className="ch-rc__preview-artifact">
                  <div className="ch-rc__preview-artifact-bar">
                    <div className="ch-rc__preview-artifact-info">
                      <Layers3 size={15} aria-hidden="true" />
                      <div className="ch-rc__preview-artifact-text">
                        <strong>{attachment.title || 'Interactive artifact'}</strong>
                        <span>{attachment.medium || 'Interactive HTML · isolated on click'}</span>
                      </div>
                    </div>
                    <div className="ch-rc__preview-artifact-actions">
                      <button
                        type="button"
                        className="ch-rc__mini-btn"
                        aria-pressed={previewArtifactLive}
                        onClick={() => setPreviewArtifactLive((v) => !v)}
                      >
                        <Eye size={13} aria-hidden="true" />
                        <span>{previewArtifactLive ? 'Hide preview' : 'Preview'}</span>
                      </button>
                      <button
                        type="button"
                        className="ch-rc__mini-icon"
                        aria-label="Remove interactive artifact"
                        onClick={clearAttachment}
                      >
                        <X size={14} aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                  {previewArtifactLive ? (
                    <div className="ch-rc__preview-artifact-stage">
                      <InteractiveEmbedCard
                        htmlSource={attachment.htmlSource}
                        embedUrl={attachment.embedUrl}
                        title={attachment.title}
                        medium={attachment.medium}
                        aspectRatio={attachment.aspectRatio || '16 / 10'}
                        variant="stream"
                      />
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}

          {/* Inline Interactive Artifact composer drawer */}
          {expanded && supportsMedia && artifactOpen ? (
            <div className="ch-rc__artifact-panel" role="region" aria-label="Attach interactive artifact">
              <div className="ch-rc__artifact-head">
                <div className="ch-rc__artifact-tabs" role="tablist" aria-label="Artifact source">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={artifactMode === 'html'}
                    className="ch-rc__artifact-tab"
                    onClick={() => {
                      setArtifactMode('html');
                      setArtifactError('');
                    }}
                  >
                    <Code2 size={13} aria-hidden="true" />
                    <span>HTML / Canvas</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={artifactMode === 'url'}
                    className="ch-rc__artifact-tab"
                    onClick={() => {
                      setArtifactMode('url');
                      setArtifactError('');
                    }}
                  >
                    <Link2 size={13} aria-hidden="true" />
                    <span>HTTPS Link</span>
                  </button>
                </div>
                <div className="ch-rc__artifact-head-right">
                  {artifactMode === 'html' ? (
                    <button
                      type="button"
                      className="ch-rc__mini-btn"
                      onClick={() => htmlInputRef.current?.click()}
                    >
                      <Upload size={12.5} aria-hidden="true" />
                      <span>Upload .html</span>
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="ch-rc__mini-icon"
                    aria-label="Close artifact panel"
                    onClick={() => {
                      setArtifactOpen(false);
                      setArtifactError('');
                    }}
                  >
                    <X size={14} aria-hidden="true" />
                  </button>
                </div>
              </div>

              <input
                type="text"
                className="ch-rc__artifact-input"
                placeholder="Title (optional, e.g. Prism bounce remix)"
                aria-label="Artifact title"
                maxLength={140}
                value={artifactTitle}
                onChange={(e) => setArtifactTitle(e.target.value)}
              />

              {artifactMode === 'html' ? (
                <textarea
                  className="ch-rc__artifact-code"
                  rows={5}
                  placeholder="Paste self-contained HTML, SVG, or canvas markup — or upload an .html file above…"
                  aria-label="Interactive HTML source"
                  value={artifactHtml}
                  onChange={(e) => {
                    setArtifactHtml(e.target.value);
                    if (artifactError) setArtifactError('');
                  }}
                />
              ) : (
                <input
                  type="url"
                  className="ch-rc__artifact-input"
                  placeholder="https://example.com/interactive-piece"
                  aria-label="Interactive HTTPS link"
                  value={artifactUrl}
                  onChange={(e) => {
                    setArtifactUrl(e.target.value);
                    if (artifactError) setArtifactError('');
                  }}
                />
              )}

              {artifactError ? (
                <p className="ch-rc__inline-error" role="alert">
                  {artifactError}
                </p>
              ) : null}

              <div className="ch-rc__artifact-foot">
                <span className="ch-rc__artifact-hint">Runs isolated on click · zero auto-play</span>
                <button
                  type="button"
                  className="ch-rc__artifact-attach"
                  onClick={handleAttachArtifact}
                >
                  Attach artifact
                </button>
              </div>
            </div>
          ) : null}

          {mediaError ? (
            <p className="ch-rc__inline-error" role="alert">
              {mediaError}
            </p>
          ) : null}

          {/* Expanded bottom toolbar: media tools on left, Cancel + Reply on right */}
          <div ref={toolbarWrapRef} className="ch-rc__toolbar-wrap" aria-hidden={!expanded || undefined}>
            <div className="ch-rc__toolbar-inner">
              <div className="ch-rc__toolbar">
                <div className="ch-rc__tools">
                  {supportsMedia ? (
                    <>
                      <ToolButton
                        label="Add image"
                        active={attachment?.kind === 'image'}
                        disabled={busy || Boolean(uploadState)}
                        onClick={() => {
                          if (!signedIn) {
                            onRequireSignIn?.();
                            return;
                          }
                          setMediaError('');
                          imageInputRef.current?.click();
                        }}
                      >
                        <ImagePlus size={18} aria-hidden="true" />
                      </ToolButton>

                      <ToolButton
                        label="Add video"
                        active={attachment?.kind === 'video'}
                        disabled={busy || Boolean(uploadState)}
                        onClick={() => {
                          if (!signedIn) {
                            onRequireSignIn?.();
                            return;
                          }
                          setMediaError('');
                          videoInputRef.current?.click();
                        }}
                      >
                        <Film size={18} aria-hidden="true" />
                      </ToolButton>

                      <ToolButton
                        label="Attach interactive artifact"
                        active={artifactOpen || attachment?.kind === 'artifact'}
                        disabled={busy || Boolean(uploadState)}
                        onClick={() => {
                          if (!signedIn) {
                            onRequireSignIn?.();
                            return;
                          }
                          setMediaError('');
                          setEmojiOpen(false);
                          setArtifactOpen((open) => !open);
                        }}
                      >
                        <Layers3 size={18} aria-hidden="true" />
                      </ToolButton>
                    </>
                  ) : null}

                  <Popover.Root open={emojiOpen} onOpenChange={setEmojiOpen}>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Popover.Trigger asChild>
                          <button
                            type="button"
                            className="ch-rc__tool"
                            aria-label="Insert emoji"
                            aria-expanded={emojiOpen}
                            data-active={emojiOpen ? 'true' : undefined}
                            disabled={busy}
                            onClick={() => {
                              setArtifactOpen(false);
                            }}
                          >
                            <Smile size={18} aria-hidden="true" />
                          </button>
                        </Popover.Trigger>
                      </TooltipTrigger>
                      <TooltipContent side="bottom" sideOffset={6}>
                        Emoji
                      </TooltipContent>
                    </Tooltip>

                    <Popover.Portal>
                      <Popover.Content
                        className="ch-rc-emoji-pop"
                        side="bottom"
                        align="start"
                        sideOffset={8}
                        collisionPadding={12}
                        onCloseAutoFocus={(e) => {
                          e.preventDefault();
                          fieldRef.current?.focus();
                        }}
                      >
                        <div className="ch-rc-emoji__search">
                          <Search size={14} aria-hidden="true" />
                          <input
                            type="search"
                            placeholder="Search emoji…"
                            aria-label="Search emoji"
                            value={emojiQuery}
                            onChange={(e) => setEmojiQuery(e.target.value)}
                          />
                        </div>

                        {!emojiQuery.trim() ? (
                          <div className="ch-rc-emoji__cats" role="tablist" aria-label="Emoji categories">
                            {EMOJI_CATEGORIES.map(({ id, label: catLabel, Icon }) => (
                              <button
                                key={id}
                                type="button"
                                role="tab"
                                aria-selected={emojiCat === id}
                                aria-label={catLabel}
                                title={catLabel}
                                className="ch-rc-emoji__cat"
                                onClick={() => setEmojiCat(id)}
                              >
                                <Icon size={15} aria-hidden="true" />
                              </button>
                            ))}
                          </div>
                        ) : null}

                        <div className="ch-rc-emoji__grid" role="listbox" aria-label="Emojis">
                          {filteredEmojis.length === 0 ? (
                            <p className="ch-rc-emoji__empty">No matching emoji</p>
                          ) : (
                            filteredEmojis.map((item) => (
                              <button
                                key={`${item.cat}-${item.glyph}`}
                                type="button"
                                className="ch-rc-emoji__btn"
                                title={item.name.split(' ')[0]}
                                aria-label={item.name.split(' ')[0]}
                                onClick={() => insertEmoji(item.glyph)}
                              >
                                {item.glyph}
                              </button>
                            ))
                          )}
                        </div>
                      </Popover.Content>
                    </Popover.Portal>
                  </Popover.Root>
                </div>

                <div className="ch-rc__actions">
                  {showCharCount ? (
                    <span
                      className="ch-rc__count"
                      data-low={remainingChars <= 100 ? 'true' : undefined}
                      aria-live="polite"
                    >
                      {remainingChars}
                    </span>
                  ) : null}

                  {onCancel ? (
                    <button
                      type="button"
                      className="ch-rc__cancel"
                      disabled={busy}
                      onClick={onCancel}
                    >
                      Cancel
                    </button>
                  ) : null}

                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span className="ch-rc__submit-wrap">
                        <button
                          type="submit"
                          className="ch-rc__submit"
                          aria-busy={busy || undefined}
                          disabled={!canSend}
                        >
                          <span aria-hidden={busy || undefined}>Reply</span>
                          {busy ? <CommonsProgress label={busyLabel} /> : null}
                        </button>
                      </span>
                    </TooltipTrigger>
                    {canSend ? (
                      <TooltipContent side="bottom" sideOffset={6}>
                        {IS_APPLE_DEVICE ? '⌘ Return' : 'Ctrl Enter'}
                      </TooltipContent>
                    ) : null}
                  </Tooltip>
                </div>
              </div>
            </div>
          </div>

          {after ? <div className="ch-rc__after">{after}</div> : null}
        </div>
      </form>
    );
  },
);
