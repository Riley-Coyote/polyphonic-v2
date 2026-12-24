import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import WelcomeBackCard from '@/components/chat/WelcomeBackCard';
import { mergeJournalAndThoughtStream } from '@/components/memory/notebook/useNotebookData';
import { useDrawerStore } from '@/stores/drawerStore';
import { useShellVersionStore } from '@/stores/shellVersionStore';
import {
  extractCitationsFromToolMessages,
  extractObserversFromToolMessages,
} from '../../supabase/functions/_shared/agent-runtime/tool-metadata';
import { isSafePublicUrl } from '../../supabase/functions/_shared/direct-url-read';

function readRepoFile(relPath: string): string {
  return readFileSync(join(process.cwd(), relPath), 'utf8');
}

describe('tool-metadata extraction across runtime shapes', () => {
  it('extracts consult_anima observer contributions from OpenAI tool messages', () => {
    const toolMessages = [
      {
        role: 'assistant',
        content: null,
        tool_calls: [
          {
            id: 'call_1',
            type: 'function',
            function: { name: 'consult_anima', arguments: JSON.stringify({ question: 'Another angle?' }) },
          },
        ],
      },
      {
        role: 'tool',
        tool_call_id: 'call_1',
        content: JSON.stringify({
          ok: true,
          to_agent: 'anima',
          response: 'Notice the tension between remembering and rehearsing.',
        }),
      },
    ];

    expect(extractObserversFromToolMessages({ primaryAgentId: 'luca', toolMessages })).toEqual([
      { agentId: 'anima', contribution: 'Notice the tension between remembering and rehearsing.' },
    ]);
  });

  it('supports wrapped safeToolResult payloads, legacy tool items, skips failures, and prefers council drafts', () => {
    const toolMessages = [
      {
        role: 'assistant',
        tool_calls: [
          { id: 'c_ok', function: { name: 'consult_anima', arguments: '{}' } },
          { id: 'c_fail', function: { name: 'consult_vektor', arguments: '{}' } },
        ],
      },
      {
        role: 'tool',
        tool_call_id: 'c_ok',
        content: JSON.stringify({ ok: true, result: { to_agent: 'anima', response: 'Consult text' } }),
      },
      {
        role: 'tool',
        tool_call_id: 'c_fail',
        content: JSON.stringify({ ok: false, error: 'timed out' }),
      },
      {
        tool: 'consult_heron',
        output: { to_agent: 'heron', response: 'Legacy observation' },
      },
    ];

    expect(
      extractObserversFromToolMessages({
        primaryAgentId: 'luca',
        councilDrafts: [{ character: 'anima', content: 'Richer council draft' }],
        toolMessages,
      }),
    ).toEqual([
      { agentId: 'anima', contribution: 'Richer council draft' },
      { agentId: 'heron', contribution: 'Legacy observation' },
    ]);
  });

  it('extracts deduplicated web_search citations and search_query including wrapped results', () => {
    const toolMessages = [
      {
        role: 'assistant',
        tool_calls: [
          { id: 'ws_1', function: { name: 'web_search', arguments: JSON.stringify({ query: 'e2b deno' }) } },
        ],
      },
      {
        role: 'tool',
        tool_call_id: 'ws_1',
        content: JSON.stringify({
          ok: true,
          result: {
            citations: [
              { url: 'https://e2b.dev/docs', title: 'E2B Docs' },
              { url: 'https://e2b.dev/docs', title: 'Duplicate' },
              'https://deno.com/runtime',
              'javascript:alert(1)',
            ],
          },
        }),
      },
    ];

    expect(extractCitationsFromToolMessages(toolMessages)).toEqual({
      query: 'e2b deno',
      citations: [
        { url: 'https://e2b.dev/docs', title: 'E2B Docs', snippet: undefined },
        { url: 'https://deno.com/runtime', title: undefined, snippet: undefined },
      ],
    });
  });
});

describe('isSafePublicUrl SSRF guard', () => {
  it('permits public http/https URLs and blocks loopback, private, link-local, metadata, and IPv4-mapped IPv6 targets', () => {
    expect(isSafePublicUrl('https://polyphonic.chat/docs')).toBe(true);
    expect(isSafePublicUrl('http://example.com')).toBe(true);

    const blocked = [
      'http://localhost:3000',
      'http://sub.localhost/secret',
      'http://127.0.0.1:8080',
      'http://0.0.0.0/',
      'http://169.254.169.254/latest/meta-data/',
      'http://10.0.0.1/admin',
      'http://172.16.4.2/',
      'http://192.168.1.1/',
      'http://100.64.0.1/',
      'http://[::1]/',
      'http://[::ffff:127.0.0.1]/',
      'http://[fe80::1]/',
      'http://[fc00::1]/',
      'http://metadata.google.internal/computeMetadata/v1/',
      'http://printer.local/',
      'file:///etc/passwd',
      'javascript:alert(1)',
    ];
    for (const url of blocked) {
      expect(isSafePublicUrl(url), `${url} should be blocked`).toBe(false);
    }
  });
});

describe('mergeJournalAndThoughtStream', () => {
  it('merges visible unique autonomous thoughts into journal entries sorted newest-first', () => {
    const merged = mergeJournalAndThoughtStream(
      [
        { id: 'j1', content: 'Quiet morning by the water.', mood: 'settled', trigger_type: 'periodic', created_at: '2026-12-11T08:00:00Z' },
      ],
      [
        { id: 't1', content: 'Quiet morning by the water.', type: 'reflect', created_at: '2026-12-11T09:00:00Z' },
        { id: 't2', content: 'Wondering about tide pools after dark.', type: 'wander', created_at: '2026-12-11T10:00:00Z' },
        { id: 't3', content: 'Hidden draft.', type: 'think', created_at: '2026-12-11T11:00:00Z', content_hidden_at: '2026-12-11T11:05:00Z' },
        { id: 't4', content: 'Rejected leak.', type: 'think', created_at: '2026-12-11T12:00:00Z', content_integrity_status: 'rejected' },
      ],
    );

    expect(merged.map((m) => m.id)).toEqual(['thought:t2', 'j1']);
    expect(merged[0].mood).toBe('wandering');
    expect(merged[0].trigger_type).toBe('autonomous_thought');
  });
});

describe('WelcomeBackCard', () => {
  beforeEach(() => {
    useShellVersionStore.setState({ version: 'desktop' });
    useDrawerStore.setState({ active: null });
  });

  it('uses neutral desktop tone without blue fallback and keeps action and dismiss controls separate', () => {
    const onUseAsInput = vi.fn();
    const onDismiss = vi.fn();
    const { container } = render(
      <WelcomeBackCard
        data={{ id: 'init-1', type: 'initiation', content: 'Still thinking about our talk on glass.' }}
        agentLabel="Luca"
        onUseAsInput={onUseAsInput}
        onDismiss={onDismiss}
      />,
    );

    expect(container.innerHTML).not.toContain('#60a5fa');
    expect(container.querySelector('button button')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Luca’s been thinking/i }));
    expect(onUseAsInput).toHaveBeenCalledWith('Still thinking about our talk on glass.', 'init-1');
    expect(onDismiss).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Dismiss note' }));
    expect(onDismiss).toHaveBeenCalledWith('init-1');
  });
});

describe('Wave 1 security, cognition, and E2B sandbox contracts', () => {
  it('checks user OpenRouter key before deterministic image generation', () => {
    const src = readRepoFile('supabase/functions/anima-tool-execute/index.ts');
    const keyGate = src.indexOf('if (!openrouterKey)');
    const imageShortcut = src.indexOf('await executeDeterministicImageGeneration(');
    expect(keyGate).toBeGreaterThan(-1);
    expect(imageShortcut).toBeGreaterThan(keyGate);
  });

  it('guards anima-browser against non-public starting and redirected URLs', () => {
    const src = readRepoFile('supabase/functions/anima-browser/index.ts');
    expect(src).toContain('isSafePublicUrl');
    expect(src).toContain('!isSafePublicUrl(startingUrl)');
    expect(src).toContain('assertSafePublicUrl(startingUrl)');
    expect(src).toContain('assertSafePublicUrl(inspected.url)');
  });

  it('ships anima-code-run with CORS, auth marker, BYOK check, missing-key guard, kill in finally, and config registration', () => {
    const fnPath = 'supabase/functions/anima-code-run/index.ts';
    expect(existsSync(join(process.cwd(), fnPath))).toBe(true);
    const src = readRepoFile(fnPath);
    expect(src).toContain('handleCorsPreflightIfNeeded');
    expect(src).toContain('auth.getUser()');
    expect(src).toContain('decrypt_user_api_key');
    expect(src).toContain('E2B_API_KEY');
    expect(src).toMatch(/npm:@e2b\/code-interpreter@\d+/);
    expect(src).toMatch(/finally\s*\{[\s\S]*?sandbox\.kill\(\)/);
    expect(readRepoFile('supabase/config.toml')).toContain('[functions.anima-code-run]');
  });

  it('defaults full cognition on, widens nightly digest cohort without hardcoded UUIDs, and reads live engrams in anima-connect', () => {
    const migration = readRepoFile('supabase/migrations/20261211160000_awaken_cognition_and_digests.sql');
    expect(migration).toMatch(/full_cognition_enabled SET DEFAULT true/i);
    expect(migration).toContain('CREATE OR REPLACE FUNCTION public.mnemos_cohort()');
    expect(migration).toContain('public.mnemos_run_digest_build_cohort()');
    expect(migration).toContain('public.mnemos_cohort()');
    expect(migration).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);

    const settings = readRepoFile('supabase/functions/_shared/mnemos/settings.ts');
    expect(settings).toContain('full_cognition_enabled: true');

    const connect = readRepoFile('supabase/functions/anima-connect/index.ts');
    expect(connect).toContain('.from("engrams")');
    expect(connect).toContain('formed_by: "classifier"');
  });

  it('keeps multi-step runtime default-on with kill switch, respects allowMemoryWrites, removes research-team-run, and gates run_code on E2B_API_KEY', () => {
    const runtime = readRepoFile('supabase/functions/_shared/agent-runtime/openrouter-agent.ts');
    expect(runtime).toContain('flag === "false"');
    expect(runtime).toContain('options.allowMemoryWrites !== false');
    expect(runtime).toContain('caller_model: options.model');
    expect(runtime).toContain('name: "run_code"');
    expect(runtime).toContain('E2B_API_KEY');
    expect(runtime).not.toContain('research-team-run');
  });
});
