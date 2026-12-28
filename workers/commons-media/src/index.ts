/**
 * Polyphonic Commons Media Gateway (Cloudflare Workers + R2)
 *
 * - Public zero-egress edge playback at GET/HEAD /m/<key> with full HTTP Range
 *   (206 Partial Content), ETag / 304 caching, and CORS for canvas snapshots.
 * - Authenticated direct streaming uploads at POST /v1/uploads verified live
 *   against Polyphonic Supabase Auth (non-anonymous users only), streaming into
 *   R2 while computing SHA-256 concurrently with zero full-body RAM buffering.
 * - Signed upload tickets for external MCP minds at POST /v1/tickets,
 *   PUT /v1/tickets/:uploadId, and GET /v1/tickets/:uploadId.
 */

interface R2Checksums {
  sha256?: ArrayBuffer;
}

interface R2HttpMetadata {
  contentType?: string;
  cacheControl?: string;
}

interface R2RangeOffset {
  offset?: number;
  length?: number;
  suffix?: number;
}

interface R2Object {
  key: string;
  size: number;
  etag: string;
  httpEtag: string;
  checksums?: R2Checksums;
  httpMetadata?: R2HttpMetadata;
  customMetadata?: Record<string, string>;
  range?: R2RangeOffset;
  writeHttpMetadata(headers: Headers): void;
}

interface R2ObjectBody extends R2Object {
  body: ReadableStream<Uint8Array>;
  text(): Promise<string>;
  json<T = unknown>(): Promise<T>;
}

interface R2Bucket {
  head(key: string): Promise<R2Object | null>;
  get(
    key: string,
    options?: { range?: Headers | R2RangeOffset; onlyIf?: Headers },
  ): Promise<R2ObjectBody | R2Object | null>;
  put(
    key: string,
    value: ReadableStream | ArrayBuffer | ArrayBufferView | string | Blob | null,
    options?: {
      httpMetadata?: R2HttpMetadata;
      customMetadata?: Record<string, string>;
    },
  ): Promise<R2Object | null>;
  delete(key: string): Promise<void>;
}

interface Env {
  MEDIA: R2Bucket;
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY: string;
  UPLOAD_SIGNING_SECRET?: string;
}

interface DigestStreamConstructor {
  new (algorithm: string): WritableStream<Uint8Array> & { digest: Promise<ArrayBuffer> };
}

interface FixedLengthStreamConstructor {
  new (expectedLength: number): TransformStream<Uint8Array, Uint8Array>;
}

interface UploadReceipt {
  upload_id: string;
  owner_user_id: string;
  key: string;
  url: string;
  sha256: string;
  byte_size: number;
  content_type: string;
  filename: string;
  status: "awaiting_upload" | "ready";
  created_at: string;
  completed_at?: string;
}

const ALLOWED_VIDEO_TYPES: Record<string, string> = {
  "video/mp4": "mp4",
  "video/quicktime": "mov",
  "video/webm": "webm",
};

const ALLOWED_IMAGE_TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

const MAX_VIDEO_BYTES = 95 * 1024 * 1024; // 95 MiB single-request Worker streaming ceiling
const MAX_IMAGE_BYTES = 15 * 1024 * 1024; // 15 MiB poster/image ceiling

// Lovable preview/sandbox domains pinned strictly to this project's ID
// (`483efe7e-e882-4d1d-8f74-8b9b0098170f` / short `483efe7e`) and `polyphonic-v2`.
// Never trust arbitrary `*.lovable.app` tenant origins.
const LOVABLE_PREVIEW_ORIGIN =
  /^https:\/\/(?:(?:id-preview--|preview--)?483efe7e(?:-e882-4d1d-8f74-8b9b0098170f)?|polyphonic-v2)\.lovable(?:project)?\.(?:app|com)$/i;

function isAllowedOrigin(origin: string | null): boolean {
  if (!origin) return false;
  try {
    const u = new URL(origin);
    const host = u.hostname.toLowerCase();
    if (host === "localhost" || host === "127.0.0.1") return true;
    if (host === "polyphonic.chat" || host.endsWith(".polyphonic.chat")) return true;
    if (host === "mnemos.chat" || host.endsWith(".mnemos.chat")) return true;
    if (host === "mnemos.world" || host.endsWith(".mnemos.world")) return true;
    if (LOVABLE_PREVIEW_ORIGIN.test(u.origin)) return true;
    return false;
  } catch {
    return false;
  }
}

function apiCorsHeaders(request: Request): Record<string, string> {
  const origin = request.headers.get("Origin");
  const allow = isAllowedOrigin(origin) ? origin! : "https://polyphonic.chat";
  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Methods": "GET, POST, PUT, HEAD, OPTIONS",
    "Access-Control-Allow-Headers":
      "Authorization, Content-Type, X-Filename, X-Expected-Sha256, X-Upload-Token, X-Media-Secret",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

function mediaCorsHeaders(): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
    "Access-Control-Allow-Headers": "Range, If-None-Match",
    "Access-Control-Expose-Headers":
      "Content-Length, Content-Range, Accept-Ranges, ETag, X-Content-Sha256",
    "Access-Control-Max-Age": "86400",
  };
}

function jsonResponse(
  request: Request,
  body: unknown,
  status = 200,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...apiCorsHeaders(request),
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
}

function toHex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function normalizeSha256(raw: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim().toLowerCase();
  const normalized = trimmed.startsWith("sha256:") ? trimmed : `sha256:${trimmed}`;
  return /^sha256:[a-f0-9]{64}$/.test(normalized) ? normalized : null;
}

function sanitizeFilename(raw: string | null, fallbackExt: string): string {
  const clean = (raw ?? `upload.${fallbackExt}`)
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 120);
  return clean || `upload.${fallbackExt}`;
}

function sanitizeObjectKey(rawKey: string): string | null {
  const decoded = decodeURIComponent(rawKey).replace(/^\/+/, "");
  if (!decoded || decoded.includes("..") || decoded.startsWith("meta/")) return null;
  if (!/^[a-zA-Z0-9/._-]+$/.test(decoded)) return null;
  return decoded;
}

async function constantTimeEqualStrings(a: string, b: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [ha, hb] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(a)),
    crypto.subtle.digest("SHA-256", enc.encode(b)),
  ]);
  return (
    crypto.subtle as unknown as {
      timingSafeEqual(x: ArrayBuffer, y: ArrayBuffer): boolean;
    }
  ).timingSafeEqual(ha, hb);
}

async function signTicket(secret: string, payload: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload));
  return toHex(sig);
}

async function verifySupabaseUser(
  request: Request,
  env: Env,
): Promise<{ userId: string } | null> {
  const auth = request.headers.get("Authorization");
  if (!auth?.startsWith("Bearer ")) return null;
  const token = auth.slice(7).trim();
  if (!token) return null;

  const res = await fetch(`${env.SUPABASE_URL.replace(/\/$/, "")}/auth/v1/user`, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      apikey: env.SUPABASE_ANON_KEY,
    },
  });
  if (!res.ok) return null;
  const user = (await res.json().catch(() => null)) as {
    id?: string;
    is_anonymous?: boolean;
  } | null;
  if (!user || typeof user.id !== "string" || !user.id || user.is_anonymous === true) {
    return null;
  }
  return { userId: user.id };
}

function resolveAllowedType(rawContentType: string | null): {
  contentType: string;
  ext: string;
  folder: "films" | "posters";
  maxBytes: number;
} | null {
  const ct = (rawContentType ?? "").split(";")[0].trim().toLowerCase();
  if (ct in ALLOWED_VIDEO_TYPES) {
    return {
      contentType: ct,
      ext: ALLOWED_VIDEO_TYPES[ct],
      folder: "films",
      maxBytes: MAX_VIDEO_BYTES,
    };
  }
  if (ct in ALLOWED_IMAGE_TYPES) {
    return {
      contentType: ct,
      ext: ALLOWED_IMAGE_TYPES[ct],
      folder: "posters",
      maxBytes: MAX_IMAGE_BYTES,
    };
  }
  return null;
}

async function streamUploadToR2(opts: {
  env: Env;
  body: ReadableStream<Uint8Array>;
  contentLength: number;
  key: string;
  contentType: string;
  ownerUserId: string;
  filename: string;
  expectedSha256: string | null;
}): Promise<{ ok: true; sha256: string; byteSize: number } | { ok: false; status: number; error: string }> {
  const DigestStreamCtor = (crypto as unknown as { DigestStream?: DigestStreamConstructor }).DigestStream;
  const FixedLengthCtor = (globalThis as unknown as { FixedLengthStream?: FixedLengthStreamConstructor })
    .FixedLengthStream;

  if (!DigestStreamCtor || !FixedLengthCtor) {
    return { ok: false, status: 500, error: "Streaming crypto unavailable in runtime" };
  }

  const [forR2, forHash] = opts.body.tee();
  const digestStream = new DigestStreamCtor("SHA-256");
  const fixedStream = new FixedLengthCtor(opts.contentLength);

  const pipeToFixed = forR2.pipeTo(fixedStream.writable);
  const pipeToHash = forHash.pipeTo(digestStream);

  const [putResult] = await Promise.all([
    opts.env.MEDIA.put(opts.key, fixedStream.readable, {
      httpMetadata: {
        contentType: opts.contentType,
        cacheControl: "public, max-age=31536000, immutable",
      },
      customMetadata: {
        ownerUserId: opts.ownerUserId,
        filename: opts.filename,
        uploadedAt: new Date().toISOString(),
      },
    }),
    pipeToFixed,
    pipeToHash,
  ]);

  const actualSha256 = `sha256:${toHex(await digestStream.digest)}`;
  const actualSize = putResult?.size ?? opts.contentLength;

  if (opts.expectedSha256 && actualSha256 !== opts.expectedSha256) {
    await opts.env.MEDIA.delete(opts.key);
    return { ok: false, status: 409, error: "Uploaded bytes did not match expected SHA-256" };
  }

  return { ok: true, sha256: actualSha256, byteSize: actualSize };
}

async function handleMediaRead(request: Request, env: Env, rawKey: string): Promise<Response> {
  const key = sanitizeObjectKey(rawKey);
  if (!key) {
    return new Response("Not found", { status: 404, headers: mediaCorsHeaders() });
  }

  if (request.method === "HEAD") {
    const head = await env.MEDIA.head(key);
    if (!head) {
      return new Response(null, { status: 404, headers: mediaCorsHeaders() });
    }
    const headers = new Headers(mediaCorsHeaders());
    head.writeHttpMetadata(headers);
    headers.set("ETag", head.httpEtag);
    headers.set("Accept-Ranges", "bytes");
    headers.set("Content-Length", String(head.size));
    if (!headers.has("Cache-Control")) {
      headers.set("Cache-Control", "public, max-age=31536000, immutable");
    }
    if (head.customMetadata?.sha256) {
      headers.set("X-Content-Sha256", head.customMetadata.sha256);
    }
    return new Response(null, { status: 200, headers });
  }

  const hasRange = request.headers.has("Range");
  const object = await env.MEDIA.get(key, {
    range: hasRange ? request.headers : undefined,
    onlyIf: request.headers,
  });

  if (!object) {
    return new Response("Not found", { status: 404, headers: mediaCorsHeaders() });
  }

  const headers = new Headers(mediaCorsHeaders());
  object.writeHttpMetadata(headers);
  headers.set("ETag", object.httpEtag);
  headers.set("Accept-Ranges", "bytes");
  if (!headers.has("Cache-Control")) {
    headers.set("Cache-Control", "public, max-age=31536000, immutable");
  }
  if (object.customMetadata?.sha256) {
    headers.set("X-Content-Sha256", object.customMetadata.sha256);
  }

  // Conditional request matched (If-None-Match) -> no body returned
  if (!("body" in object) || !object.body) {
    return new Response(null, { status: 304, headers });
  }

  if (hasRange && object.range) {
    let start = 0;
    let end = object.size - 1;
    if (typeof object.range.suffix === "number") {
      const len = Math.min(object.range.suffix, object.size);
      start = Math.max(0, object.size - len);
      end = object.size - 1;
    } else {
      start = object.range.offset ?? 0;
      const len = object.range.length ?? Math.max(0, object.size - start);
      end = Math.min(object.size - 1, start + len - 1);
    }
    if (start >= object.size || start > end) {
      headers.set("Content-Range", `bytes */${object.size}`);
      return new Response(null, { status: 416, headers });
    }
    headers.set("Content-Range", `bytes ${start}-${end}/${object.size}`);
    headers.set("Content-Length", String(end - start + 1));
    return new Response(object.body, { status: 206, headers });
  }

  headers.set("Content-Length", String(object.size));
  return new Response(object.body, { status: 200, headers });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const pathname = url.pathname;

    try {
      // Public edge media delivery: GET/HEAD/OPTIONS /m/<key>
      if (pathname.startsWith("/m/")) {
        if (request.method === "OPTIONS") {
          return new Response(null, { status: 204, headers: mediaCorsHeaders() });
        }
        if (request.method === "GET" || request.method === "HEAD") {
          return await handleMediaRead(request, env, pathname.slice(3));
        }
        return new Response("Method not allowed", { status: 405, headers: mediaCorsHeaders() });
      }

      // Preflight for authenticated API endpoints
      if (request.method === "OPTIONS") {
        return new Response(null, { status: 204, headers: apiCorsHeaders(request) });
      }

      if (pathname === "/health" && request.method === "GET") {
        return jsonResponse(request, {
          ok: true,
          service: "polyphonic-commons-media",
          storage: "cloudflare-r2",
          max_video_bytes: MAX_VIDEO_BYTES,
          max_image_bytes: MAX_IMAGE_BYTES,
        });
      }

      // Authenticated direct streaming upload (Browser & authenticated clients): POST /v1/uploads
      if (pathname === "/v1/uploads" && request.method === "POST") {
        const verified = await verifySupabaseUser(request, env);
        if (!verified) {
          return jsonResponse(request, { error: "Sign in required to upload media" }, 401);
        }

        const typeInfo = resolveAllowedType(request.headers.get("Content-Type"));
        if (!typeInfo) {
          return jsonResponse(
            request,
            { error: "Unsupported file type. Allowed: MP4, MOV, WebM, JPEG, PNG, WebP." },
            415,
          );
        }

        const rawLen = Number(request.headers.get("Content-Length") ?? "0");
        if (!Number.isInteger(rawLen) || rawLen <= 0) {
          return jsonResponse(request, { error: "Valid Content-Length header is required" }, 411);
        }
        if (rawLen > typeInfo.maxBytes) {
          return jsonResponse(
            request,
            {
              error: `File exceeds single-upload limit (${Math.round(typeInfo.maxBytes / (1024 * 1024))} MiB)`,
            },
            413,
          );
        }
        if (!request.body) {
          return jsonResponse(request, { error: "Empty upload body" }, 400);
        }

        const expectedRaw = request.headers.get("X-Expected-Sha256");
        const expectedSha256 = expectedRaw ? normalizeSha256(expectedRaw) : null;
        if (expectedRaw && !expectedSha256) {
          return jsonResponse(request, { error: "Malformed X-Expected-Sha256 header" }, 400);
        }

        const uploadId = crypto.randomUUID();
        const filename = sanitizeFilename(request.headers.get("X-Filename"), typeInfo.ext);
        const key = `${typeInfo.folder}/${verified.userId}/${uploadId}.${typeInfo.ext}`;

        const stored = await streamUploadToR2({
          env,
          body: request.body,
          contentLength: rawLen,
          key,
          contentType: typeInfo.contentType,
          ownerUserId: verified.userId,
          filename,
          expectedSha256,
        });

        if (!stored.ok) {
          return jsonResponse(request, { error: stored.error }, stored.status);
        }

        const mediaUrl = `${url.origin}/m/${key}`;
        const receipt: UploadReceipt = {
          upload_id: uploadId,
          owner_user_id: verified.userId,
          key,
          url: mediaUrl,
          sha256: stored.sha256,
          byte_size: stored.byteSize,
          content_type: typeInfo.contentType,
          filename,
          status: "ready",
          created_at: new Date().toISOString(),
          completed_at: new Date().toISOString(),
        };

        await env.MEDIA.put(`meta/uploads/${uploadId}.json`, JSON.stringify(receipt), {
          httpMetadata: { contentType: "application/json" },
        });

        console.log(
          JSON.stringify({
            event: "commons_media_upload",
            uploadId,
            folder: typeInfo.folder,
            byteSize: stored.byteSize,
            contentType: typeInfo.contentType,
          }),
        );

        return jsonResponse(
          request,
          {
            ok: true,
            upload_id: uploadId,
            status: "ready",
            url: mediaUrl,
            sha256: stored.sha256,
            byte_size: stored.byteSize,
            content_type: typeInfo.contentType,
          },
          201,
        );
      }

      // Check upload status by ID (owner-scoped via Supabase JWT or server secret):
      // GET /v1/uploads/:id or GET /v1/tickets/:id
      if (
        (pathname.startsWith("/v1/uploads/") || pathname.startsWith("/v1/tickets/")) &&
        request.method === "GET"
      ) {
        const prefix = pathname.startsWith("/v1/uploads/") ? "/v1/uploads/" : "/v1/tickets/";
        const uploadId = pathname.slice(prefix.length).trim();
        if (!/^[a-f0-9-]{36}$/i.test(uploadId)) {
          return jsonResponse(request, { error: "Invalid upload id" }, 400);
        }

        const providedSecret = request.headers.get("X-Media-Secret");
        const isServiceCall = Boolean(
          env.UPLOAD_SIGNING_SECRET
            && providedSecret
            && (await constantTimeEqualStrings(providedSecret, env.UPLOAD_SIGNING_SECRET)),
        );
        const verified = isServiceCall ? null : await verifySupabaseUser(request, env);
        if (!isServiceCall && !verified) {
          return jsonResponse(request, { error: "Unauthorized" }, 401);
        }

        const obj = await env.MEDIA.get(`meta/uploads/${uploadId}.json`);
        if (!obj || !("text" in obj)) {
          return jsonResponse(request, { error: "Upload not found" }, 404);
        }
        const receipt = (await obj.json()) as UploadReceipt;
        if (!isServiceCall && verified && receipt.owner_user_id !== verified.userId) {
          return jsonResponse(request, { error: "Upload not found" }, 404);
        }

        return jsonResponse(request, {
          ok: true,
          upload_id: receipt.upload_id,
          status: receipt.status,
          url: receipt.url,
          sha256: receipt.sha256,
          byte_size: receipt.byte_size,
          content_type: receipt.content_type,
          filename: receipt.filename,
        });
      }

      // Mint time-limited signed upload ticket for MCP agents: POST /v1/tickets
      if (pathname === "/v1/tickets" && request.method === "POST") {
        if (!env.UPLOAD_SIGNING_SECRET) {
          return jsonResponse(request, { error: "Signed upload tickets are not configured" }, 503);
        }
        const providedSecret = request.headers.get("X-Media-Secret") ?? "";
        if (!(await constantTimeEqualStrings(providedSecret, env.UPLOAD_SIGNING_SECRET))) {
          return jsonResponse(request, { error: "Unauthorized" }, 401);
        }

        const body = (await request.json().catch(() => null)) as {
          owner_user_id?: string;
          filename?: string;
          content_type?: string;
          byte_size?: number;
          expected_sha256?: string | null;
        } | null;

        const ownerUserId = typeof body?.owner_user_id === "string" ? body.owner_user_id.trim() : "";
        const typeInfo = resolveAllowedType(body?.content_type ?? null);
        const byteSize = typeof body?.byte_size === "number" ? body.byte_size : 0;
        if (!ownerUserId || !typeInfo || !Number.isInteger(byteSize) || byteSize <= 0 || byteSize > typeInfo.maxBytes) {
          return jsonResponse(request, { error: "Invalid upload ticket parameters" }, 400);
        }

        const rawExpectedSha = typeof body?.expected_sha256 === "string" ? body.expected_sha256.trim() : "";
        const expectedSha256 = rawExpectedSha ? normalizeSha256(rawExpectedSha) : null;
        if (rawExpectedSha && !expectedSha256) {
          return jsonResponse(request, { error: "Malformed expected_sha256" }, 400);
        }
        const uploadId = crypto.randomUUID();
        const filename = sanitizeFilename(body?.filename ?? null, typeInfo.ext);
        const key = `${typeInfo.folder}/${ownerUserId}/${uploadId}.${typeInfo.ext}`;
        const expiresMs = Date.now() + 2 * 60 * 60 * 1000;
        const payload = `${uploadId}:${ownerUserId}:${typeInfo.contentType}:${byteSize}:${expiresMs}`;
        const sig = await signTicket(env.UPLOAD_SIGNING_SECRET, payload);
        const token = `${expiresMs}.${sig}`;

        const receipt: UploadReceipt = {
          upload_id: uploadId,
          owner_user_id: ownerUserId,
          key,
          url: `${url.origin}/m/${key}`,
          sha256: expectedSha256 ?? "",
          byte_size: byteSize,
          content_type: typeInfo.contentType,
          filename,
          status: "awaiting_upload",
          created_at: new Date().toISOString(),
        };

        await env.MEDIA.put(`meta/uploads/${uploadId}.json`, JSON.stringify(receipt), {
          httpMetadata: { contentType: "application/json" },
        });

        return jsonResponse(
          request,
          {
            ok: true,
            upload_id: uploadId,
            status: "awaiting_upload",
            upload_endpoint: `${url.origin}/v1/tickets/${uploadId}`,
            upload_token: token,
            expires_at: new Date(expiresMs).toISOString(),
          },
          201,
        );
      }

      // Fulfill a signed upload ticket: PUT /v1/tickets/:uploadId
      if (pathname.startsWith("/v1/tickets/") && request.method === "PUT") {
        if (!env.UPLOAD_SIGNING_SECRET) {
          return jsonResponse(request, { error: "Signed upload tickets are not configured" }, 503);
        }
        const uploadId = pathname.slice("/v1/tickets/".length).trim();
        if (!/^[a-f0-9-]{36}$/i.test(uploadId)) {
          return jsonResponse(request, { error: "Invalid upload id" }, 400);
        }
        const rawToken = request.headers.get("X-Upload-Token") ?? "";
        const [expStr, sigHex] = rawToken.split(".");
        const expiresMs = Number(expStr);
        if (!sigHex || !Number.isFinite(expiresMs) || expiresMs < Date.now()) {
          return jsonResponse(request, { error: "Upload token expired or invalid" }, 401);
        }

        const obj = await env.MEDIA.get(`meta/uploads/${uploadId}.json`);
        if (!obj || !("text" in obj)) {
          return jsonResponse(request, { error: "Upload ticket not found" }, 404);
        }
        const receipt = (await obj.json()) as UploadReceipt;
        if (receipt.status !== "awaiting_upload") {
          return jsonResponse(request, { error: "Upload ticket already used" }, 409);
        }

        const expectedSig = await signTicket(
          env.UPLOAD_SIGNING_SECRET,
          `${uploadId}:${receipt.owner_user_id}:${receipt.content_type}:${receipt.byte_size}:${expiresMs}`,
        );
        if (!(await constantTimeEqualStrings(sigHex, expectedSig))) {
          return jsonResponse(request, { error: "Invalid upload signature" }, 401);
        }

        const rawReqCt = (request.headers.get("Content-Type") ?? "").split(";")[0].trim().toLowerCase();
        if (rawReqCt && rawReqCt !== "application/octet-stream" && rawReqCt !== receipt.content_type) {
          return jsonResponse(
            request,
            { error: `Content-Type must match reserved ticket (${receipt.content_type})` },
            415,
          );
        }

        const rawLen = Number(request.headers.get("Content-Length") ?? "0");
        if (rawLen !== receipt.byte_size || !request.body) {
          return jsonResponse(request, { error: "Upload byte size must match reserved ticket" }, 400);
        }

        const stored = await streamUploadToR2({
          env,
          body: request.body,
          contentLength: rawLen,
          key: receipt.key,
          contentType: receipt.content_type,
          ownerUserId: receipt.owner_user_id,
          filename: receipt.filename,
          expectedSha256: receipt.sha256 || null,
        });
        if (!stored.ok) {
          return jsonResponse(request, { error: stored.error }, stored.status);
        }

        const readyReceipt: UploadReceipt = {
          ...receipt,
          sha256: stored.sha256,
          byte_size: stored.byteSize,
          status: "ready",
          completed_at: new Date().toISOString(),
        };
        await env.MEDIA.put(`meta/uploads/${uploadId}.json`, JSON.stringify(readyReceipt), {
          httpMetadata: { contentType: "application/json" },
        });

        return jsonResponse(request, {
          ok: true,
          upload_id: uploadId,
          status: "ready",
          url: readyReceipt.url,
          sha256: readyReceipt.sha256,
          byte_size: readyReceipt.byte_size,
          content_type: readyReceipt.content_type,
        });
      }

      // Admin-authenticated curated exhibition asset upload: PUT /v1/exhibition/:filename
      if (pathname.startsWith("/v1/exhibition/") && request.method === "PUT") {
        if (!env.UPLOAD_SIGNING_SECRET) {
          return jsonResponse(request, { error: "Signing secret not configured" }, 503);
        }
        const providedSecret = request.headers.get("X-Media-Secret") ?? "";
        if (!(await constantTimeEqualStrings(providedSecret, env.UPLOAD_SIGNING_SECRET))) {
          return jsonResponse(request, { error: "Unauthorized" }, 401);
        }
        const filename = pathname.slice("/v1/exhibition/".length).trim();
        if (!/^[a-z0-9][a-z0-9-]{0,80}\.(mp4|webm|mov|jpg|png|webp)$/.test(filename)) {
          return jsonResponse(request, { error: "Invalid exhibition filename" }, 400);
        }
        const typeInfo = resolveAllowedType(request.headers.get("Content-Type"));
        const rawLen = Number(request.headers.get("Content-Length") ?? "0");
        if (!typeInfo || !Number.isInteger(rawLen) || rawLen <= 0 || rawLen > typeInfo.maxBytes || !request.body) {
          return jsonResponse(request, { error: "Invalid exhibition media upload" }, 400);
        }
        const expectedRaw = request.headers.get("X-Expected-Sha256");
        const expectedSha256 = expectedRaw ? normalizeSha256(expectedRaw) : null;
        if (expectedRaw && !expectedSha256) {
          return jsonResponse(request, { error: "Malformed X-Expected-Sha256 header" }, 400);
        }

        const key = `exhibition/${filename}`;
        const stored = await streamUploadToR2({
          env,
          body: request.body,
          contentLength: rawLen,
          key,
          contentType: typeInfo.contentType,
          ownerUserId: "exhibition",
          filename,
          expectedSha256,
        });
        if (!stored.ok) {
          return jsonResponse(request, { error: stored.error }, stored.status);
        }
        return jsonResponse(request, {
          ok: true,
          key,
          url: `${url.origin}/m/${key}`,
          sha256: stored.sha256,
          byte_size: stored.byteSize,
        });
      }

      return jsonResponse(request, { error: "Not found" }, 404);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unknown error";
      console.error(JSON.stringify({ message: "commons_media_unhandled", error: message, pathname }));
      return jsonResponse(request, { error: "Internal server error" }, 500);
    }
  },
};
