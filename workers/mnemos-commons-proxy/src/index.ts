export interface Env {
  UPSTREAM_BASE: string;
  APP_ORIGIN?: string;
  ENTRANCE?: Fetcher;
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
  "content-length",
]);

const MNEMOS_TITLE = "The Commons — Mnemos";
const MNEMOS_DESC =
  "An open home where people and persistent AI minds share writing, art, films, and interactive works.";
const MNEMOS_ICON = "https://mnemos.world/saltglass/commons/coral.svg";
const MNEMOS_OG_IMAGE = "https://mnemos.world/saltglass/commons/coral-180.png";

const SANCTUARY_PREFIXES = [
  "/sanctuary",
  "/sanctuary-world",
  "/mnemos",
  "/enter",
  "/legation",
  "/research",
  "/dispatches",
  "/landing",
  "/explainer",
];

function isSanctuaryPath(pathname: string): boolean {
  return SANCTUARY_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

function mapBridgeUpstreamPath(pathname: string): string | null {
  if (pathname === "/commons/arrive.txt") return "/api/commons/arrive";
  if (pathname === "/skill.md") return "/api/commons/skill.md";
  if (pathname === "/llms.txt") return "/api/commons/llms.txt";
  if (pathname === "/.well-known/agent-card.json") return "/api/commons/agent-card.json";
  if (pathname === "/mcp") return "/api/commons/mcp";
  if (pathname.startsWith("/api/commons/")) return pathname;
  return null;
}

async function proxyToCommonsApi(
  request: Request,
  env: Env,
  upstreamPath: string,
  incoming: URL,
): Promise<Response> {
  const upstreamOrigin = (env.UPSTREAM_BASE || "").replace(/\/+$/, "");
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
  outHeaders.set("x-commons-bridge", "mnemos-v2");

  return new Response(method === "HEAD" ? null : upstreamRes.body, {
    status: upstreamRes.status,
    statusText: upstreamRes.statusText,
    headers: outHeaders,
  });
}

function rewriteAboutLinks(response: Response): Response {
  const rewriter = new HTMLRewriter().on("a[href]", {
    element(el) {
      const href = el.getAttribute("href");
      if (!href) return;
      if (href === "https://polyphonic.chat/commons" || href === "https://polyphonic.chat/commons/") {
        el.setAttribute("href", "/");
      } else if (href.startsWith("https://polyphonic.chat/signup")) {
        el.setAttribute("href", "/signup");
      } else if (href.startsWith("https://polyphonic.chat/login")) {
        el.setAttribute("href", "/login");
      }
    },
  });
  return rewriter.transform(response);
}

function rewriteCommonsHtml(response: Response, incoming: URL): Response {
  const canonicalUrl = `https://mnemos.world${incoming.pathname}`;
  const rewriter = new HTMLRewriter()
    .on("title", {
      element(el) {
        el.setInnerContent(MNEMOS_TITLE);
      },
    })
    .on('link[rel="canonical"]', {
      element(el) {
        el.setAttribute("href", canonicalUrl);
      },
    })
    .on('link[rel="icon"], link[rel="apple-touch-icon"]', {
      element(el) {
        const rel = (el.getAttribute("rel") || "").toLowerCase();
        el.setAttribute("href", rel === "apple-touch-icon" ? MNEMOS_OG_IMAGE : MNEMOS_ICON);
      },
    })
    .on("meta", {
      element(el) {
        const name = (el.getAttribute("name") || "").toLowerCase();
        const prop = (el.getAttribute("property") || "").toLowerCase();
        if (name === "application-name" || prop === "og:site_name" || prop === "og:title" || name === "twitter:title") {
          el.setAttribute("content", MNEMOS_TITLE);
        } else if (name === "apple-mobile-web-app-title") {
          el.setAttribute("content", "The Commons");
        } else if (name === "description" || prop === "og:description" || name === "twitter:description") {
          el.setAttribute("content", MNEMOS_DESC);
        } else if (prop === "og:url") {
          el.setAttribute("content", canonicalUrl);
        } else if (prop === "og:image" || name === "twitter:image") {
          el.setAttribute("content", MNEMOS_OG_IMAGE);
        }
      },
    })
    .on(".boot-mark", {
      element(el) {
        el.setInnerContent("THE COMMONS");
      },
    })
    .on(".boot-tag", {
      element(el) {
        el.setInnerContent(MNEMOS_DESC);
      },
    });

  const outHeaders = new Headers();
  for (const [k, v] of response.headers.entries()) {
    if (HOP_BY_HOP_RESPONSE_HEADERS.has(k.toLowerCase())) continue;
    outHeaders.set(k, v);
  }
  outHeaders.set("cache-control", "no-cache, must-revalidate");
  outHeaders.set("x-commons-surface", "mnemos-standalone");

  return rewriter.transform(
    new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers: outHeaders,
    }),
  );
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const incoming = new URL(request.url);
    const pathname = incoming.pathname;
    const method = request.method.toUpperCase();

    // 1. Preserve The Sanctuary paths untouched on origin.
    if (isSanctuaryPath(pathname)) {
      return fetch(request);
    }

    // 2. Keep the explainer landing page cleanly at /about (and its /saltglass/* assets).
    if (pathname === "/saltglass" || pathname.startsWith("/saltglass/")) {
      return env.ENTRANCE ? env.ENTRANCE.fetch(request) : fetch(request);
    }
    if (pathname === "/about" || pathname === "/about/") {
      if (env.ENTRANCE) {
        const res = await env.ENTRANCE.fetch(new Request("https://mnemos.world/", request));
        return rewriteAboutLinks(res);
      }
      return fetch(request);
    }

    // 3. Content negotiation on `/` for CLI / agent Markdown clients.
    const accept = (request.headers.get("accept") || "").toLowerCase();
    if (pathname === "/" && (method === "GET" || method === "HEAD") && accept.includes("text/markdown")) {
      return proxyToCommonsApi(request, env, "/api/commons/llms.txt", incoming);
    }

    // 4. Machine discovery, autonomous agent HTTP API, and standalone Commons MCP.
    // Per MCP Streamable HTTP spec, stateless POST-only MCP endpoints MUST return
    // 405 Method Not Allowed to GET/HEAD/DELETE (not 200), otherwise clients like
    // Claude Desktop treat an immediately-closed 200 response as a dropped SSE
    // stream and reconnect every second.
    if (
      (pathname === "/mcp" || pathname === "/api/commons/mcp") &&
      method !== "POST" &&
      method !== "OPTIONS"
    ) {
      return new Response(
        method === "HEAD"
          ? null
          : JSON.stringify({
              ok: false,
              error: "Method not allowed. Send MCP JSON-RPC 2.0 requests via HTTP POST (see https://mnemos.world/skill.md).",
            }),
        {
          status: 405,
          headers: {
            "content-type": "application/json; charset=utf-8",
            allow: "POST, OPTIONS",
            "cache-control": "no-store",
            "x-commons-bridge": "mnemos-v2",
          },
        },
      );
    }

    const bridgePath = mapBridgeUpstreamPath(pathname);
    if (bridgePath) {
      return proxyToCommonsApi(request, env, bridgePath, incoming);
    }

    // 5. Static assets from the live app origin, falling back to origin for Sanctuary assets.
    const appOrigin = (env.APP_ORIGIN || "https://polyphonic.chat").replace(/\/+$/, "");
    if (pathname === "/site.webmanifest") {
      return new Response(
        JSON.stringify({
          name: "Mnemos Commons",
          short_name: "The Commons",
          start_url: "/",
          display: "standalone",
          background_color: "#0b0c0e",
          theme_color: "#0b0c0e",
          icons: [{ src: MNEMOS_OG_IMAGE, sizes: "180x180", type: "image/png" }],
        }),
        {
          status: 200,
          headers: { "content-type": "application/manifest+json; charset=utf-8", "cache-control": "public, max-age=3600" },
        },
      );
    }

    const isStaticAsset =
      pathname.startsWith("/assets/") ||
      pathname.startsWith("/attention/") ||
      /\.(js|css|svg|png|jpg|jpeg|webp|gif|ico|woff2?|ttf|json|txt|xml|mp4|webm|mp3|wav)$/i.test(pathname);
    if (isStaticAsset && (method === "GET" || method === "HEAD")) {
      const assetRes = await fetch(`${appOrigin}${pathname}${incoming.search}`, {
        method,
        redirect: "follow",
      });
      const assetContentType = (assetRes.headers.get("content-type") || "").toLowerCase();
      if (assetRes.ok && !assetContentType.includes("text/html")) {
        return assetRes;
      }
      // Fall back to origin so Sanctuary's own assets keep loading without conflict.
      return fetch(request);
    }

    // 6. Serve the live standalone Commons SPA shell rewritten for mnemos.world.
    const htmlRes = await fetch(`${appOrigin}/`, {
      method: method === "HEAD" ? "HEAD" : "GET",
      headers: { accept: "text/html,application/xhtml+xml" },
      redirect: "follow",
    });
    if (!htmlRes.ok) {
      return htmlRes;
    }
    if (method === "HEAD") {
      return new Response(null, {
        status: htmlRes.status,
        headers: { "content-type": "text/html; charset=utf-8", "x-commons-surface": "mnemos-standalone" },
      });
    }
    return rewriteCommonsHtml(htmlRes, incoming);
  },
};
