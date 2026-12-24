import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowUp,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Info,
  Link as LinkIcon,
  Link2,
  Minus,
  Play,
  Plus,
  Wand2,
  X,
} from 'lucide-react';
import { sanitizeSvg, svgToSafeDataUrl } from '@/lib/sanitizeSvg';
import { safeOpenExternalUrl } from '@/lib/safeUrl';
import { useShellVersionStore } from '@/stores/shellVersionStore';
import { useDialogFocus } from '@/hooks/useDialogFocus';
import VideoPlayer from './VideoPlayer';

export interface MediaLightboxItem {
  id?: string;
  kind: 'image' | 'video' | 'svg';
  src: string;
  svgSource?: string;
  poster?: string;
  alt?: string;
  title?: string;
  caption?: string;
  revisedPrompt?: string;
  filename?: string;
  width?: number;
  height?: number;
  sizeBytes?: number;
  mimeType?: string;
  createdAt?: string;
  agentName?: string;
  durationHint?: number;
  storagePath?: string;
  attachmentId?: string;
  expiresAt?: string;
  summaryText?: string;
  transcriptText?: string;
  canEdit?: boolean;
  onEdit?: (instruction: string) => void;
}

export interface MediaLightboxProps {
  open: boolean;
  onClose: () => void;
  src?: string;
  alt?: string;
  /** When true, render sanitized inline SVG markup. */
  isSvg?: boolean;
  /** Raw SVG markup when isSvg is true and we want to download as .svg. */
  svgSource?: string;
  /** If provided, enables the "Edit with prompt" affordance. */
  onEditWithPrompt?: (prompt: string) => void;
  /** Suggested filename (no extension required). */
  filename?: string;
  /** Optional multi-item gallery sequence. */
  items?: MediaLightboxItem[];
  initialIndex?: number;
  initialTime?: number;
  initialInfoOpen?: boolean;
  initialEditOpen?: boolean;
  onEditItem?: (item: MediaLightboxItem, prompt: string) => void;
  onIndexChange?: (index: number) => void;
}

const MIN_ZOOM = 1;
const MAX_ZOOM = 4;

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDate(raw: string): string {
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return raw;
  try {
    return new Intl.DateTimeFormat(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }).format(parsed);
  } catch {
    return parsed.toLocaleString();
  }
}

function formatMimeLabel(item: MediaLightboxItem): string | null {
  if (item.kind === 'svg') return 'SVG';
  if (!item.mimeType) return null;
  const sub = item.mimeType.split('/')[1];
  if (!sub) return item.mimeType.toUpperCase();
  const normalized = sub.split(';')[0].replace('+xml', '');
  if (normalized === 'jpeg') return 'JPEG';
  if (normalized === 'quicktime') return 'MOV';
  return normalized.toUpperCase();
}

function sanitizeBaseName(raw: string | undefined, fallback: string): string {
  return (raw || fallback).replace(/\s+/g, '-').toLowerCase().slice(0, 60) || fallback;
}

function extensionForMime(mime: string, kind: MediaLightboxItem['kind']): string {
  if (kind === 'svg') return 'svg';
  if (kind === 'video') {
    if (mime.includes('webm')) return 'webm';
    if (mime.includes('quicktime')) return 'mov';
    if (mime.includes('ogg')) return 'ogv';
    return 'mp4';
  }
  if (mime.includes('png')) return 'png';
  if (mime.includes('webp')) return 'webp';
  if (mime.includes('gif')) return 'gif';
  if (mime.includes('avif')) return 'avif';
  return 'jpg';
}

async function downloadLightboxItem(item: MediaLightboxItem, baseName: string): Promise<void> {
  const hasExt = /\.[a-z0-9]{2,5}$/i.test(baseName);
  try {
    if (item.kind === 'svg' && item.svgSource) {
      const safeSvg = sanitizeSvg(item.svgSource);
      const blob = new Blob([safeSvg], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = hasExt ? baseName : `${baseName}.svg`;
      a.click();
      URL.revokeObjectURL(url);
      return;
    }
    const res = await fetch(item.src);
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const ext = extensionForMime(blob.type || item.mimeType || '', item.kind);
    a.href = url;
    a.download = hasExt ? baseName : `${baseName}.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
  } catch {
    if (item.src) safeOpenExternalUrl(item.src);
  }
}

function ClassicMediaLightbox({
  open,
  onClose,
  src = '',
  alt,
  isSvg,
  svgSource,
  onEditWithPrompt,
  filename,
}: MediaLightboxProps) {
  const [editing, setEditing] = useState(false);
  const [prompt, setPrompt] = useState('');
  const [copied, setCopied] = useState(false);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  const handleEscape = useCallback(() => {
    if (editing) {
      setEditing(false);
      return;
    }
    onClose();
  }, [editing, onClose]);

  useDialogFocus({
    active: open,
    containerRef: dialogRef,
    initialFocusRef: closeBtnRef,
    onEscape: handleEscape,
  });

  useEffect(() => {
    if (!open) {
      setEditing(false);
      return;
    }
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  useEffect(() => () => {
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
  }, []);

  if (!open) return null;

  const baseName = sanitizeBaseName(filename || alt, 'image');

  const handleDownload = async () => {
    try {
      if (isSvg && svgSource) {
        const safeSvg = sanitizeSvg(svgSource);
        const blob = new Blob([safeSvg], { type: 'image/svg+xml;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url; a.download = `${baseName}.svg`; a.click();
        URL.revokeObjectURL(url);
        return;
      }
      const res = await fetch(src);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const ext = blob.type.includes('png') ? 'png' : blob.type.includes('webp') ? 'webp' : 'jpg';
      a.href = url; a.download = `${baseName}.${ext}`; a.click();
      URL.revokeObjectURL(url);
    } catch {
      safeOpenExternalUrl(src);
    }
  };

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(src);
      setCopied(true);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => {
        copyTimerRef.current = null;
        setCopied(false);
      }, 1400);
    } catch {
      // Clipboard access can be denied by the browser; opening still works.
    }
  };

  const submitEdit = () => {
    const p = prompt.trim();
    if (!p || !onEditWithPrompt) return;
    onEditWithPrompt(p);
    setPrompt('');
    setEditing(false);
    onClose();
  };

  return createPortal(
    <div
      ref={dialogRef}
      className="media-lightbox"
      role="dialog"
      aria-modal="true"
      aria-label={alt || 'Media preview'}
      tabIndex={-1}
      onClick={onClose}
    >
      <div className="media-lightbox-shell" onClick={(e) => e.stopPropagation()}>
        <div className="media-lightbox-toolbar">
          {onEditWithPrompt && (
            <button type="button" className="media-lightbox-btn" onClick={() => setEditing((v) => !v)} title="Edit with prompt">
              <Wand2 size={14} aria-hidden="true" /><span>Edit</span>
            </button>
          )}
          <button type="button" className="media-lightbox-btn" onClick={handleCopyLink} title="Copy link">
            {copied ? <Check size={14} aria-hidden="true" /> : <LinkIcon size={14} aria-hidden="true" />}<span>{copied ? 'Copied' : 'Link'}</span>
          </button>
          <button type="button" className="media-lightbox-btn" onClick={handleDownload} title="Download">
            <Download size={14} aria-hidden="true" /><span>Download</span>
          </button>
          <button ref={closeBtnRef} type="button" className="media-lightbox-btn" onClick={onClose} title="Close (Esc)" aria-label="Close">
            <X size={14} aria-hidden="true" />
          </button>
        </div>

        <div className="media-lightbox-stage">
          {isSvg && svgSource ? (
            <div className="media-lightbox-svg">
              <img
                src={svgToSafeDataUrl(svgSource)}
                alt={alt || 'SVG preview'}
                draggable={false}
              />
            </div>
          ) : (
            <img src={src} alt={alt || ''} className="media-lightbox-img" referrerPolicy="no-referrer" />
          )}
        </div>
      </div>

      {editing && onEditWithPrompt && (
        <div className="media-lightbox-edit" onClick={(e) => e.stopPropagation()}>
          <input
            autoFocus
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') submitEdit(); }}
            placeholder="Describe the change… (e.g. make it nighttime)"
            className="media-lightbox-input"
          />
          <button type="button" className="media-lightbox-btn primary" onClick={submitEdit} disabled={!prompt.trim()}>
            Apply
          </button>
        </div>
      )}
    </div>,
    document.body,
  );
}

function DesktopMediaLightbox({
  open,
  onClose,
  src = '',
  alt,
  isSvg,
  svgSource,
  onEditWithPrompt,
  filename,
  items,
  initialIndex = 0,
  initialTime = 0,
  initialInfoOpen = false,
  initialEditOpen = false,
  onEditItem,
  onIndexChange,
}: MediaLightboxProps) {
  const list = useMemo<MediaLightboxItem[]>(() => {
    if (items && items.length > 0) return items;
    return [{
      kind: isSvg ? 'svg' : 'image',
      src,
      svgSource,
      alt,
      title: filename || alt,
      filename,
    }];
  }, [items, isSvg, src, svgSource, alt, filename]);

  const safeInitial = clamp(initialIndex, 0, Math.max(0, list.length - 1));

  const [activeIndex, setActiveIndex] = useState(safeInitial);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [infoOpen, setInfoOpen] = useState(initialInfoOpen);
  const [editOpen, setEditOpen] = useState(initialEditOpen);
  const [prompt, setPrompt] = useState('');
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [naturalDims, setNaturalDims] = useState<Record<string, { width: number; height: number }>>({});

  const dialogRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const thumbRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const wasOpenRef = useRef(false);
  const dragOriginRef = useRef<{ pointerId: number; x: number; y: number; panX: number; panY: number } | null>(null);

  // Trap Tab / Shift+Tab cleanly inside the fullscreen lightbox and restore focus on close.
  useDialogFocus({
    active: open,
    containerRef: dialogRef,
    initialFocusRef: dialogRef,
    trapFocus: true,
    restoreFocus: true,
  });
  const didDragRef = useRef(false);
  const touchOriginRef = useRef<{ x: number; y: number; count: number } | null>(null);
  const linkTimerRef = useRef<number | null>(null);
  const promptTimerRef = useRef<number | null>(null);
  const zoomRef = useRef(zoom);
  const panRef = useRef(pan);
  zoomRef.current = zoom;
  panRef.current = pan;

  const isItemEditable = useCallback(
    (entry: MediaLightboxItem | undefined): boolean => {
      if (!entry || entry.kind !== 'image') return false;
      if (entry.canEdit === false) return false;
      return Boolean(entry.onEdit || onEditItem || onEditWithPrompt);
    },
    [onEditItem, onEditWithPrompt],
  );

  useEffect(() => {
    const opening = open && !wasOpenRef.current;
    wasOpenRef.current = open;
    if (opening) {
      setActiveIndex(safeInitial);
      setZoom(1);
      setPan({ x: 0, y: 0 });
      setDragging(false);
      setInfoOpen(initialInfoOpen);
      setEditOpen(initialEditOpen && isItemEditable(list[safeInitial]));
      setPrompt('');
      setCopiedLink(false);
      setCopiedPrompt(false);
    }
  }, [open, safeInitial, initialInfoOpen, initialEditOpen, isItemEditable, list]);

  useEffect(() => {
    if (!open) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  useEffect(() => () => {
    if (linkTimerRef.current !== null) window.clearTimeout(linkTimerRef.current);
    if (promptTimerRef.current !== null) window.clearTimeout(promptTimerRef.current);
  }, []);

  const currentIndex = clamp(activeIndex, 0, Math.max(0, list.length - 1));
  const item = list[currentIndex];
  const itemKey = item.id || `${currentIndex}:${item.src}`;
  const isZoomable = item.kind === 'image' || item.kind === 'svg';
  const canEdit = isItemEditable(item);

  useEffect(() => {
    if (editOpen && !canEdit) setEditOpen(false);
  }, [editOpen, canEdit]);

  const dims = item.width && item.height
    ? { width: item.width, height: item.height }
    : naturalDims[itemKey];

  const hasInfo = Boolean(
    item.caption
    || item.revisedPrompt
    || dims
    || (typeof item.sizeBytes === 'number' && item.sizeBytes > 0)
    || item.mimeType
    || item.createdAt
    || item.agentName
    || initialInfoOpen,
  );

  const cleanSvgUrl = useMemo(
    () => (item.kind === 'svg' && item.svgSource ? svgToSafeDataUrl(item.svgSource) : ''),
    [item.kind, item.svgSource],
  );

  const thumbSvgUrls = useMemo(
    () => list.map((entry) => (entry.kind === 'svg' && entry.svgSource ? svgToSafeDataUrl(entry.svgSource) : '')),
    [list],
  );

  const clampPan = useCallback((nextPan: { x: number; y: number }, nextZoom: number) => {
    if (nextZoom <= MIN_ZOOM) return { x: 0, y: 0 };
    const rect = stageRef.current?.getBoundingClientRect();
    const maxX = rect ? (rect.width * (nextZoom - 1)) / 2 : 600;
    const maxY = rect ? (rect.height * (nextZoom - 1)) / 2 : 400;
    return {
      x: clamp(nextPan.x, -maxX, maxX),
      y: clamp(nextPan.y, -maxY, maxY),
    };
  }, []);

  const resetZoom = useCallback(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, []);

  const stepZoom = useCallback((delta: number) => {
    setZoom((prev) => {
      const next = clamp(Math.round((prev + delta) * 100) / 100, MIN_ZOOM, MAX_ZOOM);
      setPan((prevPan) => clampPan(prevPan, next));
      return next;
    });
  }, [clampPan]);

  const goToIndex = useCallback((next: number) => {
    const clamped = clamp(next, 0, Math.max(0, list.length - 1));
    if (clamped === currentIndex) return;
    setActiveIndex(clamped);
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setDragging(false);
    setCopiedLink(false);
    setCopiedPrompt(false);
    if (!isItemEditable(list[clamped])) setEditOpen(false);
    onIndexChange?.(clamped);
    thumbRefs.current[clamped]?.scrollIntoView?.({
      block: 'nearest',
      inline: 'center',
      behavior: 'smooth',
    });
  }, [currentIndex, isItemEditable, list, onIndexChange]);

  // Smooth wheel & trackpad-pinch zooming attached non-passively so the page stays steady.
  useEffect(() => {
    if (!open || !isZoomable) return undefined;
    const stage = stageRef.current;
    if (!stage) return undefined;
    const onWheel = (e: WheelEvent) => {
      const target = e.target as HTMLElement | null;
      const overMedia = Boolean(target?.closest('.poly-lightbox__media'));
      if (!e.ctrlKey && zoomRef.current <= MIN_ZOOM && !overMedia) return;
      e.preventDefault();
      const prevZoom = zoomRef.current;
      const factor = e.ctrlKey ? -e.deltaY * 0.01 : -e.deltaY * 0.0025;
      const nextZoom = clamp(prevZoom * (1 + clamp(factor, -0.35, 0.35)), MIN_ZOOM, MAX_ZOOM);
      if (Math.abs(nextZoom - prevZoom) < 0.001) return;
      if (nextZoom <= MIN_ZOOM + 0.01) {
        setZoom(MIN_ZOOM);
        setPan({ x: 0, y: 0 });
        return;
      }
      const rect = stage.getBoundingClientRect();
      const offsetX = e.clientX - (rect.left + rect.width / 2);
      const offsetY = e.clientY - (rect.top + rect.height / 2);
      const ratio = nextZoom / prevZoom;
      const nextPan = clampPan(
        {
          x: panRef.current.x * ratio + offsetX * (1 - ratio),
          y: panRef.current.y * ratio + offsetY * (1 - ratio),
        },
        nextZoom,
      );
      setZoom(nextZoom);
      setPan(nextPan);
    };
    stage.addEventListener('wheel', onWheel, { passive: false });
    return () => stage.removeEventListener('wheel', onWheel);
  }, [open, isZoomable, clampPan]);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (editOpen) {
          setEditOpen(false);
        } else if (infoOpen) {
          setInfoOpen(false);
        } else if (zoom > MIN_ZOOM) {
          resetZoom();
        } else {
          onClose();
        }
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target?.tagName === 'INPUT'
        || target?.tagName === 'TEXTAREA'
        || target?.tagName === 'SELECT'
        || target?.isContentEditable
      ) {
        return;
      }
      if (e.defaultPrevented) return;
      const insideVideo =
        item.kind === 'video'
        && Boolean(target?.closest?.('.poly-video') || (document.activeElement as HTMLElement | null)?.closest?.('.poly-video'));
      if (e.key === 'ArrowLeft' && zoom === MIN_ZOOM && list.length > 1 && !insideVideo) {
        e.preventDefault();
        goToIndex(currentIndex - 1);
      } else if (e.key === 'ArrowRight' && zoom === MIN_ZOOM && list.length > 1 && !insideVideo) {
        e.preventDefault();
        goToIndex(currentIndex + 1);
      } else if ((e.key === '+' || e.key === '=') && isZoomable) {
        e.preventDefault();
        stepZoom(0.5);
      } else if (e.key === '-' && isZoomable) {
        e.preventDefault();
        stepZoom(-0.5);
      } else if (e.key === '0' && isZoomable) {
        e.preventDefault();
        resetZoom();
      } else if (e.key.toLowerCase() === 'i' && hasInfo) {
        e.preventDefault();
        setInfoOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, editOpen, infoOpen, zoom, list.length, currentIndex, isZoomable, hasInfo, item.kind, goToIndex, stepZoom, resetZoom, onClose]);

  if (!open || typeof document === 'undefined') return null;

  const activeTitle = item.title || item.filename || item.alt || 'Media';
  const baseName = sanitizeBaseName(item.filename || item.title || item.alt, item.kind === 'video' ? 'video' : 'image');

  const subtitleParts: string[] = [];
  if (list.length > 1) subtitleParts.push(`${currentIndex + 1} of ${list.length}`);
  if (dims) subtitleParts.push(`${dims.width} × ${dims.height}`);
  if (typeof item.sizeBytes === 'number' && item.sizeBytes > 0) {
    subtitleParts.push(formatFileSize(item.sizeBytes));
  }
  const subtitle = subtitleParts.join(' · ');

  const handleCopyLink = async () => {
    if (!item.src) return;
    try {
      await navigator.clipboard.writeText(item.src);
      setCopiedLink(true);
      if (linkTimerRef.current !== null) window.clearTimeout(linkTimerRef.current);
      linkTimerRef.current = window.setTimeout(() => {
        setCopiedLink(false);
        linkTimerRef.current = null;
      }, 1500);
    } catch {
      // Clipboard write may be unavailable in restricted contexts.
    }
  };

  const handleCopyPrompt = async () => {
    if (!item.revisedPrompt) return;
    try {
      await navigator.clipboard.writeText(item.revisedPrompt);
      setCopiedPrompt(true);
      if (promptTimerRef.current !== null) window.clearTimeout(promptTimerRef.current);
      promptTimerRef.current = window.setTimeout(() => {
        setCopiedPrompt(false);
        promptTimerRef.current = null;
      }, 1500);
    } catch {
      // Clipboard write may be unavailable in restricted contexts.
    }
  };

  const handleSubmitEdit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = prompt.trim();
    if (!trimmed || !canEdit) return;
    if (item.onEdit) item.onEdit(trimmed);
    else if (onEditItem) onEditItem(item, trimmed);
    else onEditWithPrompt?.(trimmed);
    setPrompt('');
    setEditOpen(false);
    onClose();
  };

  const handleMediaDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (!isZoomable) return;
    if (zoom > MIN_ZOOM) {
      resetZoom();
      return;
    }
    const nextZoom = 2;
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) {
      setZoom(nextZoom);
      return;
    }
    const dx = e.clientX - (rect.left + rect.width / 2);
    const dy = e.clientY - (rect.top + rect.height / 2);
    setZoom(nextZoom);
    setPan(clampPan({ x: -dx, y: -dy }, nextZoom));
  };

  const handleMediaPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isZoomable || zoom <= MIN_ZOOM) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    e.stopPropagation();
    dragOriginRef.current = {
      pointerId: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      panX: pan.x,
      panY: pan.y,
    };
    didDragRef.current = false;
    setDragging(true);
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };

  const handleMediaPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const origin = dragOriginRef.current;
    if (!origin || origin.pointerId !== e.pointerId) return;
    const dx = e.clientX - origin.x;
    const dy = e.clientY - origin.y;
    if (Math.hypot(dx, dy) > 3) didDragRef.current = true;
    setPan(clampPan({ x: origin.panX + dx, y: origin.panY + dy }, zoom));
  };

  const handleMediaPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const origin = dragOriginRef.current;
    if (!origin || origin.pointerId !== e.pointerId) return;
    dragOriginRef.current = null;
    setDragging(false);
    try {
      e.currentTarget.releasePointerCapture?.(e.pointerId);
    } catch {
      // Ignore if pointer capture already cleared.
    }
  };

  const handleStageTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (zoom > MIN_ZOOM) return;
    const touch = e.touches[0];
    if (!touch) return;
    touchOriginRef.current = { x: touch.clientX, y: touch.clientY, count: e.touches.length };
  };

  const handleStageTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    const origin = touchOriginRef.current;
    touchOriginRef.current = null;
    if (!origin || origin.count !== 1 || zoom > MIN_ZOOM) return;
    const touch = e.changedTouches[0];
    if (!touch) return;
    const dx = touch.clientX - origin.x;
    const dy = touch.clientY - origin.y;
    if (Math.abs(dx) > 52 && Math.abs(dx) > Math.abs(dy) && list.length > 1) {
      if (dx < 0 && currentIndex < list.length - 1) goToIndex(currentIndex + 1);
      else if (dx > 0 && currentIndex > 0) goToIndex(currentIndex - 1);
    } else if (dy > 88 && dy > Math.abs(dx)) {
      onClose();
    }
  };

  const formatLabel = formatMimeLabel(item);
  const metaRows: Array<{ label: string; value: string }> = [];
  if (item.agentName) metaRows.push({ label: 'Created by', value: item.agentName });
  if (item.createdAt) metaRows.push({ label: 'Date', value: formatDate(item.createdAt) });
  if (dims) metaRows.push({ label: 'Dimensions', value: `${dims.width} × ${dims.height}` });
  if (formatLabel) metaRows.push({ label: 'Format', value: formatLabel });
  if (typeof item.sizeBytes === 'number' && item.sizeBytes > 0) {
    metaRows.push({ label: 'Size', value: formatFileSize(item.sizeBytes) });
  }

  return createPortal(
    <div
      ref={dialogRef}
      className="poly-lightbox"
      role="dialog"
      aria-modal="true"
      aria-label={activeTitle}
      tabIndex={-1}
      data-info-open={infoOpen ? 'true' : 'false'}
      data-has-strip={list.length > 1 ? 'true' : 'false'}
    >
      <header className="poly-lightbox__top" onClick={(e) => e.stopPropagation()}>
        <div className="poly-lightbox__heading">
          <div className="poly-lightbox__title">{activeTitle}</div>
          {subtitle && <div className="poly-lightbox__sub">{subtitle}</div>}
        </div>

        <div className="poly-lightbox__actions">
          {isZoomable && (
            <div className="poly-lightbox__zoom-group" role="group" aria-label="Zoom controls">
              <button
                type="button"
                className="poly-lightbox__btn poly-lightbox__btn--icon"
                onClick={() => stepZoom(-0.5)}
                disabled={zoom <= MIN_ZOOM}
                aria-label="Zoom out"
                title="Zoom out (−)"
              >
                <Minus size={14} strokeWidth={1.8} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="poly-lightbox__btn poly-lightbox__zoom-readout"
                onClick={resetZoom}
                aria-label="Reset zoom"
                title="Reset zoom (0)"
              >
                {Math.round(zoom * 100)}%
              </button>
              <button
                type="button"
                className="poly-lightbox__btn poly-lightbox__btn--icon"
                onClick={() => stepZoom(0.5)}
                disabled={zoom >= MAX_ZOOM}
                aria-label="Zoom in"
                title="Zoom in (+)"
              >
                <Plus size={14} strokeWidth={1.8} aria-hidden="true" />
              </button>
            </div>
          )}

          {hasInfo && (
            <button
              type="button"
              className="poly-lightbox__btn poly-lightbox__btn--icon"
              onClick={() => setInfoOpen((prev) => !prev)}
              aria-label="Media info"
              aria-pressed={infoOpen}
              data-active={infoOpen ? 'true' : undefined}
              title="Media info (I)"
            >
              <Info size={15} strokeWidth={1.8} aria-hidden="true" />
            </button>
          )}

          {canEdit && (
            <button
              type="button"
              className="poly-lightbox__btn poly-lightbox__btn--pill"
              onClick={() => setEditOpen((prev) => !prev)}
              aria-pressed={editOpen}
              data-active={editOpen ? 'true' : undefined}
              title="Edit image"
            >
              <Wand2 size={14} strokeWidth={1.8} aria-hidden="true" />
              <span className="poly-lightbox__btn-label">Edit</span>
            </button>
          )}

          {item.src && (
            <button
              type="button"
              className="poly-lightbox__btn poly-lightbox__btn--pill"
              onClick={() => void handleCopyLink()}
              aria-label={copiedLink ? 'Copied link' : 'Copy link'}
              title="Copy link"
            >
              {copiedLink ? (
                <>
                  <Check size={14} strokeWidth={1.9} aria-hidden="true" />
                  <span className="poly-lightbox__btn-label">Copied</span>
                </>
              ) : (
                <Link2 size={15} strokeWidth={1.8} aria-hidden="true" />
              )}
            </button>
          )}

          <button
            type="button"
            className="poly-lightbox__btn poly-lightbox__btn--icon"
            onClick={() => void downloadLightboxItem(item, baseName)}
            aria-label="Download"
            title="Download"
          >
            <Download size={15} strokeWidth={1.8} aria-hidden="true" />
          </button>

          <button
            type="button"
            className="poly-lightbox__btn poly-lightbox__btn--icon poly-lightbox__close"
            onClick={onClose}
            aria-label="Close"
            title="Close (Esc)"
          >
            <X size={16} strokeWidth={1.8} aria-hidden="true" />
          </button>
        </div>
      </header>

      <div className="poly-lightbox__body">
        <div
          ref={stageRef}
          className="poly-lightbox__stage"
          onClick={() => {
            if (didDragRef.current) {
              didDragRef.current = false;
              return;
            }
            onClose();
          }}
          onTouchStart={handleStageTouchStart}
          onTouchEnd={handleStageTouchEnd}
        >
          {list.length > 1 && (
            <>
              <button
                type="button"
                className="poly-lightbox__nav poly-lightbox__nav--prev"
                disabled={currentIndex <= 0}
                onClick={(e) => {
                  e.stopPropagation();
                  goToIndex(currentIndex - 1);
                }}
                aria-label="Previous item"
                title="Previous (←)"
              >
                <ChevronLeft size={20} strokeWidth={1.8} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="poly-lightbox__nav poly-lightbox__nav--next"
                disabled={currentIndex >= list.length - 1}
                onClick={(e) => {
                  e.stopPropagation();
                  goToIndex(currentIndex + 1);
                }}
                aria-label="Next item"
                title="Next (→)"
              >
                <ChevronRight size={20} strokeWidth={1.8} aria-hidden="true" />
              </button>
            </>
          )}

          {item.kind === 'video' ? (
            <div className="poly-lightbox__video-wrap" onClick={(e) => e.stopPropagation()}>
              <VideoPlayer
                key={item.id || item.src}
                src={item.src}
                poster={item.poster}
                title={activeTitle}
                durationHint={item.durationHint}
                initialTime={currentIndex === safeInitial ? initialTime : 0}
                variant="lightbox"
                downloadName={baseName}
              />
            </div>
          ) : (
            <div
              className="poly-lightbox__media"
              data-zoomed={zoom > MIN_ZOOM ? 'true' : 'false'}
              data-dragging={dragging ? 'true' : 'false'}
              style={{
                transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
              }}
              onClick={(e) => e.stopPropagation()}
              onDoubleClick={handleMediaDoubleClick}
              onPointerDown={handleMediaPointerDown}
              onPointerMove={handleMediaPointerMove}
              onPointerUp={handleMediaPointerUp}
              onPointerCancel={handleMediaPointerUp}
            >
              {item.kind === 'svg' && cleanSvgUrl ? (
                <div className="poly-lightbox__svg">
                  <img
                    src={cleanSvgUrl}
                    alt={item.alt || activeTitle}
                    draggable={false}
                  />
                </div>
              ) : (
                <img
                  src={item.src}
                  alt={item.alt || ''}
                  className="poly-lightbox__img"
                  draggable={false}
                  referrerPolicy="no-referrer"
                  onLoad={(e) => {
                    const { naturalWidth, naturalHeight } = e.currentTarget;
                    if (naturalWidth > 0 && naturalHeight > 0) {
                      setNaturalDims((prev) => {
                        const existing = prev[itemKey];
                        if (existing && existing.width === naturalWidth && existing.height === naturalHeight) {
                          return prev;
                        }
                        return { ...prev, [itemKey]: { width: naturalWidth, height: naturalHeight } };
                      });
                    }
                  }}
                />
              )}
            </div>
          )}
        </div>

        {infoOpen && (
          <aside
            className="poly-lightbox__info"
            role="complementary"
            aria-label="Media details"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="poly-lightbox__info-head">
              <h2 className="poly-lightbox__info-heading">Details</h2>
              <button
                type="button"
                className="poly-lightbox__info-close"
                onClick={() => setInfoOpen(false)}
                aria-label="Close details"
              >
                <X size={14} strokeWidth={1.8} aria-hidden="true" />
              </button>
            </div>

            <div className="poly-lightbox__info-content">
              <div className="poly-lightbox__info-title">{activeTitle}</div>
              {item.caption && <p className="poly-lightbox__info-caption">{item.caption}</p>}

              {item.revisedPrompt && (
                <div className="poly-lightbox__prompt-block">
                  <div className="poly-lightbox__prompt-head">
                    <span className="poly-lightbox__section-label">Prompt</span>
                    <button
                      type="button"
                      className="poly-lightbox__copy-prompt"
                      onClick={() => void handleCopyPrompt()}
                    >
                      {copiedPrompt ? (
                        <>
                          <Check size={12} strokeWidth={1.9} aria-hidden="true" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy size={12} strokeWidth={1.7} aria-hidden="true" />
                          <span>Copy prompt</span>
                        </>
                      )}
                    </button>
                  </div>
                  <p className="poly-lightbox__prompt-text">{item.revisedPrompt}</p>
                </div>
              )}

              {metaRows.length > 0 && (
                <dl className="poly-lightbox__meta-list">
                  {metaRows.map((row) => (
                    <div key={row.label} className="poly-lightbox__meta-row">
                      <dt>{row.label}</dt>
                      <dd>{row.value}</dd>
                    </div>
                  ))}
                </dl>
              )}
            </div>
          </aside>
        )}
      </div>

      {editOpen && canEdit && (
        <form
          className="poly-lightbox__edit"
          data-has-strip={list.length > 1 ? 'true' : 'false'}
          onSubmit={handleSubmitEdit}
          onClick={(e) => e.stopPropagation()}
        >
          <input
            type="text"
            autoFocus
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Describe the change…"
            aria-label="Describe the change"
            className="poly-lightbox__edit-input"
          />
          <button
            type="submit"
            className="poly-lightbox__edit-submit"
            disabled={!prompt.trim()}
            aria-label="Apply"
            title="Apply"
          >
            <ArrowUp size={15} strokeWidth={2} aria-hidden="true" />
          </button>
        </form>
      )}

      {list.length > 1 && (
        <div
          className="poly-lightbox__strip"
          role="tablist"
          aria-label="Media items"
          onClick={(e) => e.stopPropagation()}
        >
          {list.map((entry, idx) => {
            const isActive = idx === currentIndex;
            const label = entry.title || entry.filename || entry.alt || `Item ${idx + 1}`;
            return (
              <button
                key={entry.id || `${idx}:${entry.src}`}
                ref={(node) => {
                  thumbRefs.current[idx] = node;
                }}
                type="button"
                role="tab"
                aria-selected={isActive}
                aria-label={label}
                data-active={isActive ? 'true' : undefined}
                className="poly-lightbox__thumb"
                onClick={() => goToIndex(idx)}
              >
                {entry.kind === 'video' ? (
                  <>
                    {entry.poster ? (
                      <img src={entry.poster} alt="" loading="lazy" decoding="async" />
                    ) : (
                      <video src={entry.src} preload="metadata" muted playsInline aria-hidden="true" />
                    )}
                    <span className="poly-lightbox__thumb-play" aria-hidden="true">
                      <Play size={11} fill="currentColor" strokeWidth={1.6} />
                    </span>
                  </>
                ) : entry.kind === 'svg' && thumbSvgUrls[idx] ? (
                  <span className="poly-lightbox__thumb-svg" aria-hidden="true">
                    <img src={thumbSvgUrls[idx]} alt="" loading="lazy" decoding="async" />
                  </span>
                ) : (
                  <img src={entry.src} alt="" loading="lazy" decoding="async" />
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>,
    document.body,
  );
}

/**
 * Fullscreen, portal-rendered media viewer.
 * Preserves the Classic lightbox verbatim when outside the desktop shell.
 */
export default function MediaLightbox(props: MediaLightboxProps) {
  const isDesktopShell = useShellVersionStore((s) => s.version === 'desktop');
  if (!isDesktopShell) return <ClassicMediaLightbox {...props} />;
  return <DesktopMediaLightbox {...props} />;
}
