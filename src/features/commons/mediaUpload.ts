/**
 * Direct streaming upload helper for Polyphonic Commons media (Cloudflare R2).
 *
 * Uploads videos and posters straight to the authenticated Cloudflare Worker
 * gateway (`POST /v1/uploads`), verifies the SHA-256 digest server-side over
 * streamed bytes, and returns permanent zero-egress HTTPS URLs.
 */

export const COMMONS_MEDIA_BASE_URL =
  (import.meta.env.VITE_COMMONS_MEDIA_URL as string | undefined)?.replace(/\/$/, '')
  || 'https://polyphonic-commons-media.r-ralmuto.workers.dev';

export const MAX_COMMONS_VIDEO_BYTES = 95 * 1024 * 1024;
export const MAX_COMMONS_IMAGE_BYTES = 15 * 1024 * 1024;

export interface UploadedCommonsMedia {
  uploadId: string;
  url: string;
  sha256: string;
  byteSize: number;
  contentType: string;
}

const DEFAULT_UPLOAD_STALL_TIMEOUT_MS = 45_000;

/**
 * Sanitize an upload filename to pure ASCII safe for HTTP headers (`X-Filename`)
 * and Cloudflare R2 object keys, preventing `TypeError` on Unicode macOS/iOS names.
 */
export function sanitizeUploadFilename(raw: string, fallback = 'upload'): string {
  const normalized = String(raw || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '');
  const clean = normalized
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/^\.+/, '')
    .slice(0, 120);
  if (!clean) return fallback;
  if (!clean.includes('.') && /\.([a-zA-Z0-9]{1,8})$/.test(normalized)) {
    const ext = normalized.match(/\.([a-zA-Z0-9]{1,8})$/)?.[1];
    if (ext && clean.toLowerCase() === ext.toLowerCase()) {
      return `${fallback}.${ext}`;
    }
  }
  return clean;
}

export function uploadMediaToCloudflare(opts: {
  file: Blob;
  contentType: string;
  filename: string;
  accessToken: string;
  expectedSha256?: string;
  onProgress?: (pct: number) => void;
  signal?: AbortSignal;
  stallTimeoutMs?: number;
}): Promise<UploadedCommonsMedia> {
  return new Promise((resolve, reject) => {
    if (opts.signal?.aborted) {
      const err = new Error('Upload cancelled.');
      err.name = 'AbortError';
      reject(err);
      return;
    }

    const xhr = new XMLHttpRequest();
    const stallMs = opts.stallTimeoutMs ?? DEFAULT_UPLOAD_STALL_TIMEOUT_MS;
    let settled = false;
    let timedOut = false;
    let stallTimer: ReturnType<typeof setTimeout> | null = null;

    const clearTimersAndListeners = () => {
      if (stallTimer !== null) {
        clearTimeout(stallTimer);
        stallTimer = null;
      }
      opts.signal?.removeEventListener('abort', onExternalAbort);
    };

    const armStallTimer = () => {
      if (stallTimer !== null) clearTimeout(stallTimer);
      if (stallMs > 0 && Number.isFinite(stallMs)) {
        stallTimer = setTimeout(() => {
          timedOut = true;
          xhr.abort();
        }, stallMs);
      }
    };

    const onExternalAbort = () => {
      xhr.abort();
    };

    const finishResolve = (val: UploadedCommonsMedia) => {
      if (settled) return;
      settled = true;
      clearTimersAndListeners();
      resolve(val);
    };

    const finishReject = (err: Error) => {
      if (settled) return;
      settled = true;
      clearTimersAndListeners();
      reject(err);
    };

    try {
      xhr.open('POST', `${COMMONS_MEDIA_BASE_URL}/v1/uploads`, true);
      xhr.setRequestHeader('Authorization', `Bearer ${opts.accessToken}`);
      xhr.setRequestHeader('Content-Type', opts.contentType);
      xhr.setRequestHeader('X-Filename', sanitizeUploadFilename(opts.filename));
      if (opts.expectedSha256) {
        xhr.setRequestHeader('X-Expected-Sha256', opts.expectedSha256);
      }
    } catch (err) {
      finishReject(err instanceof Error ? err : new Error('Could not prepare media upload.'));
      return;
    }

    opts.signal?.addEventListener('abort', onExternalAbort, { once: true });
    armStallTimer();

    xhr.upload.onprogress = (ev) => {
      armStallTimer();
      if (ev.lengthComputable && ev.total > 0 && opts.onProgress) {
        opts.onProgress(Math.min(99, Math.round((ev.loaded / ev.total) * 100)));
      }
    };

    xhr.onload = () => {
      let parsed: Record<string, unknown> | null = null;
      try {
        parsed = JSON.parse(xhr.responseText) as Record<string, unknown>;
      } catch {
        parsed = null;
      }

      if (xhr.status >= 200 && xhr.status < 300 && parsed?.ok === true && typeof parsed.url === 'string') {
        opts.onProgress?.(100);
        finishResolve({
          uploadId: String(parsed.upload_id ?? ''),
          url: parsed.url,
          sha256: String(parsed.sha256 ?? opts.expectedSha256 ?? ''),
          byteSize: Number(parsed.byte_size ?? opts.file.size),
          contentType: String(parsed.content_type ?? opts.contentType),
        });
        return;
      }

      const msg =
        typeof parsed?.error === 'string'
          ? parsed.error
          : xhr.status === 401
            ? 'Please sign in again to upload films.'
            : xhr.status === 413
              ? 'This video is larger than the current upload size limit.'
              : 'Upload could not be completed. Please try again.';
      finishReject(new Error(msg));
    };

    xhr.onerror = () => {
      finishReject(
        new Error('Could not reach Cloudflare media storage. Check your connection and try again.'),
      );
    };

    xhr.ontimeout = () => {
      finishReject(new Error('Upload timed out. Check your connection and try again.'));
    };

    xhr.onabort = () => {
      if (timedOut) {
        finishReject(new Error('Upload stalled and timed out. Check your connection and try again.'));
        return;
      }
      const err = new Error('Upload cancelled.');
      err.name = 'AbortError';
      finishReject(err);
    };

    xhr.send(opts.file);
  });
}

export function captureVideoFrameBlob(video: HTMLVideoElement): Promise<Blob | null> {
  return new Promise((resolve) => {
    if (!video || video.videoWidth === 0 || video.videoHeight === 0) {
      resolve(null);
      return;
    }
    try {
      const targetW = Math.min(1280, video.videoWidth);
      const targetH = Math.round((targetW / video.videoWidth) * video.videoHeight);
      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(null);
        return;
      }
      ctx.drawImage(video, 0, 0, targetW, targetH);
      canvas.toBlob((blob) => resolve(blob), 'image/jpeg', 0.88);
    } catch {
      resolve(null);
    }
  });
}
