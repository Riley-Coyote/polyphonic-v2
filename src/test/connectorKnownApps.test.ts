import { describe, expect, it, vi } from 'vitest';

vi.mock('@/integrations/supabase/client', () => ({ supabase: {} }));
import {
  describeRedirect,
  isKnownApp,
  KNOWN_APP_CUSTOM_HOSTS,
  KNOWN_APP_SITES,
} from '@/lib/connector';
import {
  isKnownAppHost,
  KNOWN_APP_HOSTS,
  REFUSAL_TEXT,
} from '../../supabase/functions/_shared/connector/tools';

// Only Claude, ChatGPT, Claude Code, Codex, Cursor and Raycast may connect.
// /oauth/consent refuses every other return address (so no other app gets a token),
// and the connector re-checks the address each grant recorded on every call.

describe('which apps may connect', () => {
  it('accepts the verified sign-in return addresses of Claude, ChatGPT, Claude Code, Codex, Cursor and Raycast', () => {
    for (const uri of [
      'https://claude.ai/api/mcp/auth_callback',
      'https://claude.com/api/mcp/auth_callback',
      'https://chatgpt.com/connector_platform_oauth_redirect',
      'https://chat.openai.com/aip/callback',
      'https://raycast.com/redirect?packageName=Extension',
      'https://raycast.com/oauth/callback',
      'https://www.cursor.com/agents/mcp/oauth/callback',
      'https://cursor.com/agents/mcp/oauth/callback',
      'cursor://anysphere.cursor-mcp/oauth/callback',
      'raycast://oauth/callback',
      'raycast://oauth',
      'raycast://mcp/oauth/callback',
      'http://localhost:3118/callback',
      'http://127.0.0.1:1455/auth/callback',
      'http://[::1]:8080/callback',
    ]) {
      expect(isKnownApp(uri), uri).toBe(true);
    }
  });

  it('refuses everything else, including lookalikes and unverified custom schemes', () => {
    for (const uri of [
      'http://claude.ai/api/mcp/auth_callback',
      'http://raycast.com/redirect?packageName=Extension',
      'https://claude.ai.evil.example/callback',
      'https://raycast.com.evil.example/redirect',
      'https://evilclaude.ai/callback',
      'https://www.claude.ai/callback',
      'https://www.raycast.com/redirect',
      'https://user:pass@raycast.com/redirect',
      'https://raycast.com:8443/redirect',
      'http://www.cursor.com/agents/mcp/oauth/callback',
      'http://cursor.com/agents/mcp/oauth/callback',
      'https://www.cursor.com.evil.example/agents/mcp/oauth/callback',
      'https://evilcursor.com/agents/mcp/oauth/callback',
      'https://app.cursor.com/agents/mcp/oauth/callback',
      'https://www.cursor.com:8443/agents/mcp/oauth/callback',
      'https://user:pass@www.cursor.com/agents/mcp/oauth/callback',
      'https://evil.example/?next=https://claude.ai',
      'https://localhost.evil.example/callback',
      'cursor://evil.com/oauth/callback',
      'cursor://anysphere.cursor-mcp.evil.com/oauth/callback',
      'cursor://anysphere.cursor-mcp/evil',
      'cursor://user@anysphere.cursor-mcp/oauth/callback',
      'cursor://anysphere.cursor-mcp:8080/oauth/callback',
      'raycast://evil/callback',
      'raycast://evil.com/oauth/callback',
      'raycast://oauth/evil',
      'raycast://mcp/evil',
      'raycast://user@oauth/callback',
      'raycast://oauth:9000/callback',
      'vscode://mcp/callback',
      'vscode://anysphere.cursor-mcp/oauth/callback',
      'javascript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'not a url',
      '',
      null,
      undefined,
    ]) {
      expect(isKnownApp(uri), String(uri)).toBe(false);
    }
  });

  it('records known and unknown apps the way the connector expects to read them back', () => {
    for (const uri of [
      'https://claude.ai/api/mcp/auth_callback',
      'https://www.cursor.com/agents/mcp/oauth/callback',
      'https://cursor.com/agents/mcp/oauth/callback',
      'https://raycast.com/redirect?packageName=Extension',
      'http://127.0.0.1:1455/auth/callback',
      'cursor://anysphere.cursor-mcp/oauth/callback',
      'raycast://oauth/callback',
      'raycast://mcp/oauth/callback',
    ]) {
      expect(isKnownAppHost(describeRedirect(uri).host), uri).toBe(true);
    }

    for (const badUri of [
      'cursor://anysphere.cursor-mcp',
      'cursor://evil.com/oauth/callback',
      'cursor://anysphere.cursor-mcp/evil',
      'cursor://user:pass@anysphere.cursor-mcp',
      'cursor://user@anysphere.cursor-mcp/oauth/callback',
      'cursor://anysphere.cursor-mcp:8080/oauth/callback',
      'raycast://mcp',
      'raycast://evil/callback',
      'raycast://oauth/evil',
      'raycast://user@oauth',
      'raycast://oauth:9000',
      'vscode://mcp/callback',
      'http://claude.ai/api/mcp/auth_callback',
      'http://raycast.com/redirect?packageName=Extension',
      'http://user@localhost:3118/callback',
      'https://user:pass@raycast.com/redirect',
      'http://www.cursor.com/agents/mcp/oauth/callback',
      'https://www.cursor.com:8443/agents/mcp/oauth/callback',
      'https://user:pass@www.cursor.com/agents/mcp/oauth/callback',
      'https://evil.example/cb',
      'https://raycast.com:8443/redirect',
    ]) {
      expect(isKnownApp(badUri), badUri).toBe(false);
      expect(isKnownAppHost(describeRedirect(badUri).host), badUri).toBe(false);
    }
  });

  it('keeps the consent page and the connector on the exact same allowlist', () => {
    expect([...KNOWN_APP_HOSTS].sort()).toEqual(
      [...KNOWN_APP_SITES, ...KNOWN_APP_CUSTOM_HOSTS, 'this computer'].sort(),
    );
    expect(REFUSAL_TEXT.app_not_supported).toContain('Cursor');
    expect(REFUSAL_TEXT.app_not_supported).toContain('Raycast');
  });
});
