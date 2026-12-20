import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { sanitizeGuideReply, useLucaGuideStore } from '../stores/lucaGuideStore';
import { guidePath, routeInfo, sanitizeGuideAction } from '../lib/lucaGuide';
import { commonsDestinations } from '../features/commons/home/layout';

import { commonsAccount } from '@/features/commons/session';

const invoke = vi.hoisted(() => vi.fn());
vi.mock('@/integrations/supabase/client', () => ({ supabase: { functions: { invoke } } }));

function readRepoFile(path: string): string {
  return readFileSync(join(process.cwd(), path), 'utf8');
}

describe('global Polyphonic Guide overlay', () => {
  it('describes Commons pages and limits guide actions to top-level destinations', () => {
    const server = readRepoFile('supabase/functions/luca-app-guide/index.ts');
    for (const { id, label } of commonsDestinations) {
      expect(routeInfo(id)).toMatchObject({ routeFamily: 'commons', pageTitle: label });
      expect(sanitizeGuideAction({ type: 'navigate', target: id })?.target).toBe(id);
      expect(server).toContain(JSON.stringify(id));
    }
    expect(sanitizeGuideAction({ type: 'navigate', target: '/commons/inbox/private-id' })).toBeNull();
  });
  it('reduces Commons locations to an area before asking the Guide for help', () => {
    expect(guidePath('/commons/inbox/private-id')).toBe('/commons/inbox');
    expect(guidePath('/commons/post/article-id')).toBe('/commons/library');
    expect(guidePath('/commons/who/someone')).toBe('/commons/people');
    expect(guidePath('/settings/models')).toBe('/settings/models');
    expect(routeInfo('/agents')).toMatchObject({ pageTitle: 'Agents' });
  });

  it('uses one window for agents and the Guide, leaving the launcher to other app pages', () => {
    const app = readRepoFile('src/App.tsx');
    const overlay = readRepoFile('src/components/guide/LucaGuideOverlay.tsx');

    const frame = readRepoFile('src/features/commons/home/CommonsFrame.tsx');
    const chat = readRepoFile('src/features/commons/home/AgentChat.tsx');
    expect(app).toMatch(/!commons && <Suspense[^>]+><LucaGuideOverlay/);
    expect(frame).toContain('<GuideWindow controls={controls} workspace>');
    expect(chat).toMatch(/<GuideChat\s+controls=/);
    expect(overlay).toContain('<GuideWindow controls={controls}>');
    expect(app).toContain('<LucaGuideOverlay />');
    expect(overlay).toContain('data-guide-id="luca-guide-launcher"');
    expect(overlay).toContain('luca-guide-mark');
    expect(overlay).toContain('luca-guide-shortcuts-trigger');
    expect(overlay.replace(/\s+/g, ' ')).toContain("pathname === '/chat' || pathname.startsWith('/chat/')");
    expect(overlay).toContain("get('guide') === '1'");
    expect(overlay).toContain('if (hiddenOnChatRoute) return null');
    expect(overlay).toContain('guidePath(location.pathname)');
    expect(overlay).toContain('interfaceModeInstruction: modePolicy.guideInstruction');
    expect(overlay).toContain('availableTargets: targetsForPath(path)');
  });

  it('keeps account changes and in-flight replies out of the next reader’s Guide', async () => {
    const guide = useLucaGuideStore.getState;
    commonsAccount.setState('reader-a');
    let finish: (data: unknown) => void;
    invoke.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    guide().setOpen(true);
    const waiting = guide().send('Where are rooms?', {
      path: '/commons/inbox/private-room',
      search: '?to=private-member',
      currentThreadId: 'private-id',
      activeAgentName: 'private-name',
      activeAgentId: 'private-agent',
      summary: 'private-reading',
    });
    const sent = invoke.mock.calls.at(-1)?.[1].body;
    expect(sent.context).toMatchObject({ path: '/commons/inbox', search: '', currentThreadId: null });
    expect(JSON.stringify(sent)).not.toContain('private-');
    guide().edit('Unsent question');
    commonsAccount.setState('reader-b');
    finish({ data: { reply: 'Old response' } });
    await waiting;
    expect(guide()).toMatchObject({ messages: [], open: false, draft: '', sending: false });
    commonsAccount.setState(null);
  });

  it('passes current app context to a schema-free guide edge function', () => {
    const store = readRepoFile('src/stores/lucaGuideStore.ts');
    const edge = readRepoFile('supabase/functions/luca-app-guide/index.ts');
    const config = readRepoFile('supabase/config.toml');

    expect(store).toContain("supabase.functions.invoke('luca-app-guide'");
    expect(store).toContain('context');
    expect(config).toMatch(/\[functions\.luca-app-guide\]\s+verify_jwt = false/);
    expect(edge).toContain('You are Polyphonic Guide, the app-help assistant inside Polyphonic.');
    expect(edge).toContain('You are not Luca, not a custom agent');
    expect(edge).toContain('warm in-app guide presence');
    expect(edge).toContain('Respond to meaning, not exact phrases');
    expect(edge).toContain('ask one natural question');
    expect(edge).toContain('Never say "I\'m Luca"');
    expect(edge).toContain('Do not restart onboarding or give a generic welcome every time');
    expect(edge).toContain('GUIDE_MODEL_TIMEOUT_MS');
    expect(edge).toContain('fallbackGuideResponse');
    expect(edge).toContain('fallback: true');
    expect(edge).toContain('interface mode summary');
    expect(edge).toContain("Respect the user's interface mode");
    expect(edge).toContain('"/settings/appearance"');
    expect(edge).toContain('Allowed navigation targets');
    expect(edge).toContain('Output JSON only');
    expect(store).toContain("draft: ''");
    expect(store).toContain('messages: []');
    expect(store).toContain('GUIDE_RESPONSE_TIMEOUT_MS');
    expect(store).toContain('localGuideFallback');
  });

  it('guards the client against accidental Luca self-identification from the guide model', () => {
    expect(
      sanitizeGuideReply("Hey there! I'm Luca, your guide inside Polyphonic. Right now you're on Chat."),
    ).toBe("Hey there! I'm the Polyphonic Guide. Right now you're on Chat.");
    expect(sanitizeGuideReply('Welcome to Polyphonic. You’re currently in Chat.')).toBe(
      'You’re currently in Chat.',
    );
  });

  it('keeps app actions constrained to navigation, drawers, and guide highlights', () => {
    const lib = readRepoFile('src/lib/lucaGuide.ts');
    const overlay = readRepoFile('src/components/guide/LucaGuideOverlay.tsx');
    const edge = readRepoFile('supabase/functions/luca-app-guide/index.ts');
    const rail = readRepoFile('src/components/Rail.tsx');
    const section = readRepoFile('src/components/settings/Section.tsx');
    const guide = readRepoFile('src/pages/settings/HelpGuide.tsx');

    expect(lib).toContain(
      "export type LucaGuideActionType = 'navigate' | 'highlight' | 'scroll_to' | 'open_drawer' | 'set_interface_mode'",
    );
    expect(lib).toContain('sanitizeGuideAction');
    expect(lib).toContain("'/settings/models'");
    expect(lib).toContain("'/settings/appearance'");
    expect(lib).toContain("'rail-agents'");
    expect(lib).toContain("'rail-help'");
    expect(edge).toContain('Allowed interface-mode controls');
    expect(edge).toContain('set_interface_mode');
    expect(overlay).toContain('runAction');
    expect(overlay).toContain('openDrawer(action.target');
    expect(overlay).toContain('setInterfaceMode(mode)');
    expect(rail).toContain('data-guide-id={guideId}');
    expect(section).toContain('guideId?: string');
    expect(guide).toContain('guideId="help-profile-section"');
  });
});
