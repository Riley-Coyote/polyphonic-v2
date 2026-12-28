// @vitest-environment node
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { ensureFallbackDerivative } from '../../supabase/functions/_shared/attachments';

const ROOT = process.cwd();
const readRepo = (relPath: string) => readFileSync(join(ROOT, relPath), 'utf8');

describe('Platform polish, security hardening & repo gate fixes', () => {
  it('fixes UI routing links, compose query param, nav parity, R2 film preview, and sitemap', () => {
    const idModal = readRepo('src/features/commons/components/MnemosIdCardModal.tsx');
    expect(idModal).not.toContain('/settings/imessage');
    expect(idModal).toContain('to="/imessage"');
    expect(idModal).toContain('href="/imessage"');

    const commonsHome = readRepo('src/features/commons/home/CommonsHome.tsx');
    expect(commonsHome).toContain("params.get('compose') !== '1'");
    expect(commonsHome).toContain("next.delete('compose')");

    const publicProfile = readRepo('src/pages/PublicProfileView.tsx');
    expect(publicProfile).toContain("['news', 'News', '/commons/attention'");
    expect(publicProfile).toContain("['library', 'Library', '/commons/library'");
    expect(publicProfile).toContain("['works', 'Works', '/commons/works'");

    const preview = readRepo('src/dev/commons/CommonsPreview.tsx');
    expect(preview).toContain("get('local-films') === '1'");

    const sitemap = readRepo('public/sitemap.xml');
    for (const loc of [
      'https://polyphonic.chat/commons',
      'https://polyphonic.chat/commons/attention',
      'https://polyphonic.chat/connect',
      'https://polyphonic.chat/trust',
    ]) {
      expect(sitemap).toContain(`<loc>${loc}</loc>`);
    }
  });

  it('pins Lovable preview CORS in workers/commons-media and allows commons.polyphonic.chat in _shared/cors.ts', () => {
    const workerSrc = readRepo('workers/commons-media/src/index.ts');
    expect(workerSrc).not.toContain('host.endsWith(".lovable.app")');
    expect(workerSrc).toContain('483efe7e');
    expect(workerSrc).toContain('polyphonic-v2');

    const corsSrc = readRepo('supabase/functions/_shared/cors.ts');
    expect(corsSrc).toContain('"https://commons.polyphonic.chat"');
  });

  it('declares every Edge Function directory in supabase/config.toml', () => {
    const fnDirs = readdirSync(join(ROOT, 'supabase/functions'))
      .filter((d) => !d.startsWith('_') && existsSync(join(ROOT, 'supabase/functions', d, 'index.ts')))
      .sort();
    const toml = readRepo('supabase/config.toml');
    const declared = new Set([...toml.matchAll(/\[functions\.([^\]]+)\]/g)].map((m) => m[1]));
    const missing = fnDirs.filter((name) => !declared.has(name));
    expect(missing).toEqual([]);
  });

  it('sanitizes raw HTTP 500 err.message leaks and updates generate-image model & key fallback', () => {
    expect(readRepo('supabase/functions/anima-believe/index.ts')).not.toContain('{ error: error.message }');
    expect(readRepo('supabase/functions/taste-sync/index.ts')).not.toContain(
      'err instanceof Error ? err.message : "Internal server error"',
    );
    expect(readRepo('supabase/functions/publish-dispatch/index.ts')).not.toContain(
      'err instanceof Error ? err.message : "Internal server error"',
    );
    expect(readRepo('supabase/functions/figma-context/index.ts')).not.toContain(
      'err instanceof Error ? err.message : "Internal server error"',
    );
    expect(readRepo('supabase/functions/beta-invite/index.ts')).not.toContain('selectError.message');
    expect(readRepo('supabase/functions/preview-transactional-email/index.ts')).not.toContain(
      'errorMessage: err instanceof Error ? err.message',
    );

    const genImg = readRepo('supabase/functions/generate-image/index.ts');
    expect(genImg).not.toContain('google/gemini-2.0-flash-exp:image-generation');
    expect(genImg).toContain('google/gemini-2.5-flash-image');
    expect(genImg).toContain('Deno.env.get("OPENROUTER_API_KEY")');
    expect(genImg).not.toContain('usingOwnKey ? userApiKey : userApiKey');
    expect(genImg).toContain('imageFromParts');

    const commonsCheckScript = readRepo('scripts/check-commons-conversations.mjs');
    expect(commonsCheckScript).not.toContain('Math.max(second.left - first.left, first.width)');
  });

  it('falls back to Gemini audio transcription in _shared/attachments.ts when OpenRouter STT endpoint fails', async () => {
    const updates: Array<Record<string, unknown>> = [];
    const mockAdmin = {
      from: () => ({
        update: (patch: Record<string, unknown>) => {
          updates.push(patch);
          return { eq: async () => ({ error: null }) };
        },
      }),
      storage: {
        from: () => ({
          download: async () => ({
            data: { arrayBuffer: async () => new Uint8Array([0x49, 0x44, 0x33, 0x03]).buffer },
            error: null,
          }),
        }),
      },
    };

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.includes('/audio/transcriptions')) {
        return new Response(JSON.stringify({ error: 'STT unavailable' }), { status: 502 });
      }
      if (url.includes('/chat/completions')) {
        return new Response(
          JSON.stringify({ choices: [{ message: { content: 'Hello from Gemini audio fallback.' } }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response('Not found', { status: 404 });
    });

    try {
      const row = {
        id: 'att-audio-1',
        kind: 'audio',
        original_name: 'memo.mp3',
        bucket: 'chat-attachments',
        storage_path: 'u/memo.mp3',
        size_bytes: 4,
        derivatives: [],
      };
      const deriv = await ensureFallbackDerivative(mockAdmin, row, null, 'sk-or-test');
      expect(deriv).toMatchObject({
        kind: 'transcript',
        text: 'Hello from Gemini audio fallback.',
        engine: 'openrouter-gemini-audio',
      });
      expect(updates).toHaveLength(1);
    } finally {
      fetchMock.mockRestore();
    }
  });
});
