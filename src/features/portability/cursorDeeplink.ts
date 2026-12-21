import { CONNECTOR_URL } from '@/lib/connector';

export const QUICK_CAPTURE_ENDPOINT = (() => {
  const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined) || '';
  const clean = supabaseUrl.replace(/\/+$/, '');
  return clean ? `${clean}/functions/v1/quick-capture` : 'https://polyphonic.chat/functions/v1/quick-capture';
})();

function encodeBase64Utf8(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/**
 * Builds Cursor's verified 1-click MCP install deeplink:
 * `cursor://anysphere.cursor-mcp/mcp/install?name=polyphonic&config=<base64>`
 */
export function buildCursorMcpDeeplink(
  connectorUrl = CONNECTOR_URL,
  serverName = 'polyphonic',
): string {
  const cleanUrl = connectorUrl.replace(/\/+$/, '');
  const safeName = serverName.trim().replace(/[^a-zA-Z0-9_-]/g, '') || 'polyphonic';
  const configJson = JSON.stringify({ url: cleanUrl });
  const encodedConfig = encodeBase64Utf8(configJson);
  const params = new URLSearchParams({
    name: safeName,
    config: encodedConfig,
  });
  return `cursor://anysphere.cursor-mcp/mcp/install?${params.toString()}`;
}

/** Copyable `.cursor/mcp.json` snippet for Cursor workspaces or `~/.cursor/mcp.json`. */
export function buildCursorMcpJson(connectorUrl = CONNECTOR_URL): string {
  const cleanUrl = connectorUrl.replace(/\/+$/, '');
  return JSON.stringify(
    {
      mcpServers: {
        polyphonic: {
          url: cleanUrl,
        },
      },
    },
    null,
    2,
  );
}

/** Copyable Streamable HTTP MCP JSON snippet for local & custom MCP clients. */
export function buildLocalMcpJson(connectorUrl = CONNECTOR_URL): string {
  return buildCursorMcpJson(connectorUrl);
}

/** Copyable Claude Code CLI command to register the Polyphonic remote MCP connector. */
export function buildClaudeCodeMcpCommand(connectorUrl = CONNECTOR_URL): string {
  const cleanUrl = connectorUrl.replace(/\/+$/, '');
  return `claude mcp add --transport http --scope user polyphonic ${cleanUrl}`;
}

/** Copyable Codex CLI commands to register and sign in to the Polyphonic MCP connector. */
export function buildCodexMcpCommands(connectorUrl = CONNECTOR_URL): [string, string] {
  const cleanUrl = connectorUrl.replace(/\/+$/, '');
  return [`codex mcp add polyphonic --url ${cleanUrl}`, 'codex mcp login polyphonic'];
}

/** Copyable Raycast MCP server configuration snippet. */
export function buildRaycastMcpConfig(connectorUrl = CONNECTOR_URL): string {
  const cleanUrl = connectorUrl.replace(/\/+$/, '');
  return JSON.stringify(
    {
      name: 'Polyphonic',
      transport: 'http',
      url: cleanUrl,
      auth: 'oauth',
    },
    null,
    2,
  );
}

/** Copyable Apple Shortcuts JSON body template for Lock-Screen Quick Capture. */
export function buildAppleShortcutJsonBody(mode: 'capture' | 'ask' = 'capture'): string {
  return JSON.stringify(
    {
      mode,
      text: '<Shortcut Input / Dictated Text>',
      url: '<Optional Shared URL>',
      tags: ['iphone'],
    },
    null,
    2,
  );
}

/** Copyable curl test snippet for Apple Shortcuts / Action Button verification. */
export function buildQuickCaptureCurlSnippet(
  endpoint = QUICK_CAPTURE_ENDPOINT,
  tokenPlaceholder = 'pc_cap_YOUR_KEY_HERE',
): string {
  return [
    `curl -X POST "${endpoint}" \\`,
    `  -H "Authorization: Bearer ${tokenPlaceholder}" \\`,
    `  -H "Content-Type: application/json" \\`,
    `  -d '{"mode":"capture","text":"Captured from Lock Screen","tags":["iphone"]}'`,
  ].join('\n');
}
