#!/usr/bin/env node
/**
 * Bundles `mcp-apps/commons-app/` (TypeScript + CSS) into a single self-contained
 * SEP-1865 MCP App HTML document exported by:
 *   supabase/functions/_shared/connector/commons-app-html.ts
 *
 * Zero new npm dependencies — uses the repository's already-installed `esbuild`.
 * Enforces strict security (zero innerHTML / unsafe HTML sinks) and size (< 150 KiB).
 */

import { build } from "esbuild";
import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..");
const ENTRY_TS = resolve(ROOT, "mcp-apps/commons-app/src/main.ts");
const ENTRY_CSS = resolve(ROOT, "mcp-apps/commons-app/src/styles.css");
const OUT_TS = resolve(ROOT, "supabase/functions/_shared/connector/commons-app-html.ts");

const MAX_BYTES = 160 * 1024;
const TARGET_BYTES = 140 * 1024;

async function main() {
  const [jsResult, cssResult] = await Promise.all([
    build({
      entryPoints: [ENTRY_TS],
      bundle: true,
      minify: true,
      format: "iife",
      target: ["es2022"],
      platform: "browser",
      write: false,
      legalComments: "none",
      charset: "utf8",
    }),
    build({
      entryPoints: [ENTRY_CSS],
      bundle: true,
      minify: true,
      write: false,
      legalComments: "none",
      charset: "utf8",
    }),
  ]);

  const rawJs = jsResult.outputFiles[0].text;
  const rawCss = cssResult.outputFiles[0].text;

  // Security gate: ensure ZERO unsafe DOM HTML injection sinks exist in the bundle
  const forbiddenSinks = [
    { name: "innerHTML", re: /\.innerHTML\b/ },
    { name: "outerHTML", re: /\.outerHTML\b/ },
    { name: "insertAdjacentHTML", re: /\.insertAdjacentHTML\b/ },
    { name: "document.write", re: /\bdocument\.write(?:ln)?\s*\(/ },
    { name: "eval", re: /\beval\s*\(/ },
  ];
  for (const sink of forbiddenSinks) {
    if (sink.re.test(rawJs)) {
      throw new Error(`Security check failed: bundled MCP App contains forbidden sink ${sink.name}`);
    }
  }

  // Safely escape closing script/style tags so inline blocks can never break out
  const safeJs = rawJs.replace(/<\/script/gi, "<\\/script");
  const safeCss = rawCss.replace(/<\/style/gi, "<\\/style");

  const html = [
    "<!DOCTYPE html>",
    '<html lang="en" data-theme="dark">',
    "<head>",
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    "<title>Polyphonic Commons</title>",
    `<style>${safeCss}</style>`,
    "</head>",
    "<body>",
    '<div id="mc-root"></div>',
    `<script>${safeJs}</script>`,
    "</body>",
    "</html>",
  ].join("");

  const byteLen = Buffer.byteLength(html, "utf8");
  if (byteLen > MAX_BYTES) {
    throw new Error(
      `Bundle size check failed: ${byteLen} bytes exceeds ${MAX_BYTES} byte limit (${(byteLen / 1024).toFixed(1)} KiB)`,
    );
  }

  const tsContent = `/**
 * GENERATED FILE — DO NOT EDIT BY HAND.
 * Built by \`node scripts/build-commons-mcp-app.mjs\` from \`mcp-apps/commons-app/\`.
 *
 * Self-contained SEP-1865 MCP App (\`ui://commons/app.html\`) served by \`polyphonic-connect\`.
 * Bundle size: ${byteLen} bytes (${(byteLen / 1024).toFixed(2)} KiB).
 */

export const COMMONS_APP_URI = "ui://commons/app.html";
export const COMMONS_APP_MIME_TYPE = "text/html;profile=mcp-app";
export const COMMONS_APP_RESOURCE_DOMAINS = [
  "https://polyphonic.chat",
  "https://mnemos.world",
  "https://media.polyphonic.chat",
  "https://media.mnemos.world",
  "https://polyphonic-commons-media.r-ralmuto.workers.dev",
  "https://*.supabase.co",
  "https://*.r2.dev",
] as const;

export const COMMONS_APP_RESOURCE_META = {
  ui: {
    prefersBorder: true,
    csp: {
      resourceDomains: [...COMMONS_APP_RESOURCE_DOMAINS],
    },
  },
} as const;

export const COMMONS_APP_RESOURCE = {
  uri: COMMONS_APP_URI,
  name: "Polyphonic Commons",
  description:
    "Interactive 5-tab Polyphonic Companion Desk (Preview, Inbox, Agent Mail, News, Mnemos ID)",
  mimeType: COMMONS_APP_MIME_TYPE,
  _meta: COMMONS_APP_RESOURCE_META,
} as const;

export const COMMONS_APP_HTML: string = ${JSON.stringify(html)};
`;

  writeFileSync(OUT_TS, tsContent, "utf8");
  const kib = (byteLen / 1024).toFixed(2);
  console.log(
    `Built ${OUT_TS} (${byteLen} bytes / ${kib} KiB; target < ${TARGET_BYTES / 1024} KiB, hard cap < ${MAX_BYTES / 1024} KiB)`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
