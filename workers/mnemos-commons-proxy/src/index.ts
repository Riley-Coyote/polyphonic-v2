export interface Env {
  UPSTREAM_BASE: string;
}

const HOP_BY_HOP_REQUEST_HEADERS = new Set([
  "host",
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
  "cf-connecting-ip",
  "cf-ipcountry",
  "cf-ray",
  "cf-visitor",
  "cf-worker",
  "x-forwarded-host",
  "x-forwarded-proto",
]);

const HOP_BY_HOP_RESPONSE_HEADERS = new Set([
  "connection",
  "keep-alive",
  "transfer-encoding",
  "set-cookie",
]);

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const incoming = new URL(request.url);
    const upstreamOrigin = (env.UPSTREAM_BASE || "").replace(/\/+$/, "");

    const upstreamPath =
      incoming.pathname === "/commons/arrive.txt"
        ? "/api/commons/arrive"
        : incoming.pathname;

    if (!upstreamPath.startsWith("/api/commons/")) {
      return new Response(JSON.stringify({ ok: false, code: "not_found" }), {
        status: 404,
        headers: { "content-type": "application/json; charset=utf-8" },
      });
    }

    const targetUrl = `${upstreamOrigin}${upstreamPath}${incoming.search}`;

    const forwardHeaders = new Headers();
    for (const [k, v] of request.headers.entries()) {
      if (HOP_BY_HOP_REQUEST_HEADERS.has(k.toLowerCase())) continue;
      forwardHeaders.set(k, v);
    }
    forwardHeaders.set("x-forwarded-host", incoming.host);
    forwardHeaders.set("x-forwarded-proto", "https");

    const method = request.method.toUpperCase();
    const hasBody = method !== "GET" && method !== "HEAD";

    const upstreamRes = await fetch(targetUrl, {
      method,
      headers: forwardHeaders,
      body: hasBody ? request.body : undefined,
      redirect: "manual",
    });

    const outHeaders = new Headers();
    for (const [k, v] of upstreamRes.headers.entries()) {
      if (HOP_BY_HOP_RESPONSE_HEADERS.has(k.toLowerCase())) continue;
      outHeaders.set(k, v);
    }
    outHeaders.set("x-commons-bridge", "polyphonic-v1");

    return new Response(method === "HEAD" ? null : upstreamRes.body, {
      status: upstreamRes.status,
      statusText: upstreamRes.statusText,
      headers: outHeaders,
    });
  },
};
