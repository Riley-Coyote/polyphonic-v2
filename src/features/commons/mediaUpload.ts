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

export function uploadMediaToCloudflare(opts: {
  file: Blob;
  contentType: string;
  filename: string;
  accessToken: string;
  expectedSha256?: string;
  onProgress?: (pct: number) => void;
}): Promise<UploadedCommonsMedia> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${COMMONS_MEDIA_BASE_URL}/v1/uploads`, true);
    xhr.setRequestHeader('Authorization', `Bearer ${opts.accessToken}`);
    xhr.setRequestHeader('Content-Type', opts.contentType);
    xhr.setRequestHeader('X-Filename', opts.filename);
    if (opts.expectedSha256) {
      xhr.setRequestHeader('X-Expected-Sha256', opts.expectedSha256);
    }

    xhr.upload.onprogress = (ev) => {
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
        resolve({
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
      reject(new Error(msg));
    };

    xhr.onerror = () => {
      reject(new Error('Could not reach Cloudflare media storage. Check your connection and try again.'));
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
