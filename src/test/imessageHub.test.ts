import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    auth: {
      getSession: vi.fn(async () => ({ data: { session: null } })),
    },
  },
}));

import { resolveShellPlace } from '@/stores/shellStore';
import {
  BILLING_MESSAGES_NUMBER,
  IMESSAGE_API_ORIGIN,
  IMESSAGE_HOME_URL,
  IMESSAGE_WEB_ROUTE,
  imessageHomeUrl,
  imessageWebUrl,
  messagesConnectUrl,
  messagesLinkUrl,
  messagesOpenUrl,
} from '@/lib/imessageBilling';
import {
  PENDING_COMPOSER_PREFILL_KEY,
  buildDiscussInChatPrompt,
  consumeQueuedChatPrefill,
  isSafeIMessageMediaPath,
  normalizeDropRoutine,
  normalizeIMessageTab,
  queueChatPrefill,
  resolveIMessagePublicUrl,
} from '@/lib/imessageHub';

describe('imessageBilling URL helpers', () => {
  it('builds standalone Home section URLs cleanly', () => {
    expect(IMESSAGE_WEB_ROUTE).toBe('/imessage');
    expect(IMESSAGE_HOME_URL).toBe(`${IMESSAGE_API_ORIGIN}/home`);
    expect(imessageHomeUrl()).toBe(`${IMESSAGE_API_ORIGIN}/home`);
    expect(imessageHomeUrl('keys')).toBe(`${IMESSAGE_API_ORIGIN}/home#keys`);
    expect(imessageHomeUrl('plan')).toBe(`${IMESSAGE_API_ORIGIN}/home#plan`);
  });

  it('builds native web hub URLs cleanly', () => {
    expect(imessageWebUrl()).toBe('/imessage');
    expect(imessageWebUrl('overview')).toBe('/imessage');
    expect(imessageWebUrl('library')).toBe('/imessage?tab=library');
    expect(imessageWebUrl('routines')).toBe('/imessage?tab=routines');
    expect(imessageWebUrl('setup')).toBe('/imessage?tab=setup');
  });

  it('builds sms deep links using the canonical Messages number', () => {
    expect(BILLING_MESSAGES_NUMBER).toBe('+14158234581');
    expect(messagesConnectUrl()).toBe('sms:+14158234581?&body=CONNECT');
    expect(messagesLinkUrl()).toBe('sms:+14158234581?&body=LINK');
    expect(messagesOpenUrl()).toBe('sms:+14158234581');
  });
});

describe('normalizeIMessageTab', () => {
  it('accepts canonical tabs, strips hash/query prefixes, and maps legacy aliases', () => {
    expect(normalizeIMessageTab('overview')).toBe('overview');
    expect(normalizeIMessageTab('#library')).toBe('library');
    expect(normalizeIMessageTab('ROUTINES')).toBe('routines');
    expect(normalizeIMessageTab('setup')).toBe('setup');
    expect(normalizeIMessageTab('#keys')).toBe('setup');
    expect(normalizeIMessageTab('plan')).toBe('setup');
    expect(normalizeIMessageTab('drops')).toBe('routines');
    expect(normalizeIMessageTab('notes')).toBe('library');
    expect(normalizeIMessageTab('unknown')).toBe('overview');
    expect(normalizeIMessageTab(null)).toBe('overview');
    expect(normalizeIMessageTab(undefined)).toBe('overview');
  });
});

describe('buildDiscussInChatPrompt', () => {
  it('formats a text note with title, handle, and full body', () => {
    const prompt = buildDiscussInChatPrompt({
      id: 'note_1',
      source: 'note',
      kind: 'note',
      title: 'Reading queue',
      agentHandle: 'anima',
      body: 'Start with chapter three tonight.\nCompare notes with Friday draft.',
    });
    expect(prompt).toContain('"Reading queue" (@anima)');
    expect(prompt).toContain('Start with chapter three tonight.\nCompare notes with Friday draft.');
  });

  it('formats a checklist with markdown checkbox markers', () => {
    const prompt = buildDiscussInChatPrompt({
      id: 'note_2',
      source: 'note',
      kind: 'list',
      title: 'Cabin packing',
      agentHandle: 'luca',
      items: [
        { text: 'Rain shell', done: true },
        { text: 'Field recorder', done: false },
      ],
    });
    expect(prompt).toContain('"Cabin packing" (@luca)');
    expect(prompt).toContain('- [x] Rain shell');
    expect(prompt).toContain('- [ ] Field recorder');
  });

  it('resolves public /p/ artifact links against IMESSAGE_API_ORIGIN', () => {
    const prompt = buildDiscussInChatPrompt({
      id: 'art_123',
      source: 'artifact',
      kind: 'artifact',
      title: 'Apollo 11 Guidance Brief',
      agentHandle: 'vektor',
      visualNote: 'Concise timeline of the 1202 alarm.',
      openUrl: '/p/art_123_abcdef',
    });
    expect(prompt).toContain('"Apollo 11 Guidance Brief" (@vektor)');
    expect(prompt).toContain('Concise timeline of the 1202 alarm.');
    expect(prompt).toContain(`Link: ${IMESSAGE_API_ORIGIN}/p/art_123_abcdef`);
  });

  it('never leaks auth-only /api/home/media/ paths as links when no public sourceUrl exists', () => {
    const prompt = buildDiscussInChatPrompt({
      id: 'lib_456',
      source: 'library',
      kind: 'photo',
      title: 'Pillars of Creation',
      agentHandle: 'luca',
      visualNote: 'High-contrast dust columns lit by young stars.',
      credit: 'NASA / ESA',
      previewUrl: '/api/home/media/pillars_secret.png',
      openUrl: '/api/home/media/pillars_secret.png',
      sourceUrl: null,
    });
    expect(prompt).toContain('"Pillars of Creation" (@luca)');
    expect(prompt).toContain('High-contrast dust columns lit by young stars.');
    expect(prompt).toContain('Credit: NASA / ESA');
    expect(prompt).not.toContain('/api/home/media/');
    expect(prompt).not.toContain('Link:');
  });

  it('keeps an external https sourceUrl on an auth-only media item without exposing the private media route', () => {
    const prompt = buildDiscussInChatPrompt({
      id: 'lib_789',
      source: 'library',
      kind: 'photo',
      title: 'Pale Blue Dot',
      agentHandle: 'luca',
      openUrl: '/api/home/media/pale_blue_dot.png',
      sourceUrl: 'https://science.nasa.gov/resource/voyager-1s-pale-blue-dot/',
    });
    expect(prompt).not.toContain('/api/home/media/');
    expect(prompt).toContain('Link: https://science.nasa.gov/resource/voyager-1s-pale-blue-dot/');
  });
});

describe('composer prefill queue', () => {
  beforeEach(() => {
    sessionStorage.clear();
  });

  it('stores, returns once, and clears pending composer text', () => {
    expect(consumeQueuedChatPrefill()).toBeNull();
    queueChatPrefill('From my iMessage library: "Sketch 4"');
    expect(sessionStorage.getItem(PENDING_COMPOSER_PREFILL_KEY)).toBe(
      'From my iMessage library: "Sketch 4"',
    );
    expect(consumeQueuedChatPrefill()).toBe('From my iMessage library: "Sketch 4"');
    expect(consumeQueuedChatPrefill()).toBeNull();
    expect(sessionStorage.getItem(PENDING_COMPOSER_PREFILL_KEY)).toBeNull();
  });
});

describe('media path safety, URL resolution, drop normalization, and shell routing', () => {
  it('allows only flat safe /api/home/media/ and /brand/ relative paths', () => {
    expect(isSafeIMessageMediaPath('/api/home/media/photo_1.png')).toBe(true);
    expect(isSafeIMessageMediaPath('/brand/halo.png')).toBe(true);
    expect(isSafeIMessageMediaPath('/api/home/media/../secret.db')).toBe(false);
    expect(isSafeIMessageMediaPath('//evil.example/a.png')).toBe(false);
    expect(isSafeIMessageMediaPath('javascript:alert(1)')).toBe(false);
    expect(isSafeIMessageMediaPath('/p/art_1_tok')).toBe(false);
  });

  it('resolves safe relative and http(s) URLs while rejecting unsafe schemes', () => {
    expect(resolveIMessagePublicUrl('/p/art_1_tok')).toBe(`${IMESSAGE_API_ORIGIN}/p/art_1_tok`);
    expect(resolveIMessagePublicUrl('/sketch/skp_1_tok')).toBe(`${IMESSAGE_API_ORIGIN}/sketch/skp_1_tok`);
    expect(resolveIMessagePublicUrl('https://example.com/page')).toBe('https://example.com/page');
    expect(resolveIMessagePublicUrl('//evil.example/page')).toBeNull();
    expect(resolveIMessagePublicUrl('javascript:alert(1)')).toBeNull();
    expect(resolveIMessagePublicUrl('data:text/html,hi')).toBeNull();
  });

  it('normalizes snake_case visual drop rows returned by home-api', () => {
    const drop = normalizeDropRoutine({
      id: 'drp_1',
      title: 'Morning Archives',
      agent_handle: 'vektor',
      cadence: 'weekdays',
      preferred_hour: 9,
      preferred_minute: 30,
      media_mix: 'scans',
      themes: ['declassified', 'space'],
      enabled: 1,
      last_sent_at: '2026-12-10T15:30:00.000Z',
      total_sent: 4,
    });
    expect(drop).toEqual({
      id: 'drp_1',
      title: 'Morning Archives',
      agentHandle: 'vektor',
      cadence: 'weekdays',
      cadenceLabel: undefined,
      preferredHour: 9,
      preferredMinute: 30,
      intervalHours: null,
      themes: ['declassified', 'space'],
      mediaMix: 'scans',
      enabled: true,
      lastSentAt: '2026-12-10T15:30:00.000Z',
      nextDueAt: null,
      totalSent: 4,
    });
  });

  it('maps /imessage routes under the agents shell place', () => {
    expect(resolveShellPlace('/imessage')).toBe('agents');
    expect(resolveShellPlace('/imessage/library')).toBe('agents');
  });
});
