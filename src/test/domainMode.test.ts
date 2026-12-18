import { describe, expect, it } from 'vitest';
import {
  buildAuthDestination,
  buildConnectDestination,
  commonsHomePath,
  isMnemosHost,
  POLYPHONIC_ORIGIN,
  resolveSurfaceModeFromLocation,
} from '@/lib/domainMode';

describe('domainMode — dual-home routing for polyphonic.chat and mnemos.world', () => {
  it('recognizes mnemos.world and subdomains cleanly', () => {
    expect(isMnemosHost('mnemos.world')).toBe(true);
    expect(isMnemosHost('www.mnemos.world')).toBe(true);
    expect(isMnemosHost('commons.mnemos.world')).toBe(true);
    expect(isMnemosHost('MNEMOS.WORLD.')).toBe(true);
    expect(isMnemosHost('polyphonic.chat')).toBe(false);
    expect(isMnemosHost('localhost')).toBe(false);
    expect(isMnemosHost('evilmnemos.world')).toBe(false);
  });

  it('resolves mnemos surface on mnemos.world or explicit ?surface=mnemos preview', () => {
    expect(resolveSurfaceModeFromLocation('mnemos.world', '')).toBe('mnemos');
    expect(resolveSurfaceModeFromLocation('localhost', '?surface=mnemos')).toBe('mnemos');
    expect(resolveSurfaceModeFromLocation('localhost', '', 'mnemos')).toBe('mnemos');
    expect(resolveSurfaceModeFromLocation('localhost', '?surface=polyphonic', 'mnemos')).toBe('polyphonic');
    expect(resolveSurfaceModeFromLocation('polyphonic.chat', '')).toBe('polyphonic');
  });

  it('routes Sign in and Join from real mnemos.world directly to polyphonic.chat', () => {
    const login = buildAuthDestination('login', '/commons/rooms', {
      hostname: 'mnemos.world',
      surface: 'mnemos',
    });
    expect(login.external).toBe(true);
    expect(login.url).toBe(`${POLYPHONIC_ORIGIN}/auth/login?from=mnemos&next=%2Fcommons%2Frooms`);

    const signup = buildAuthDestination('signup', undefined, {
      hostname: 'www.mnemos.world',
      surface: 'mnemos',
    });
    expect(signup.external).toBe(true);
    expect(signup.url).toBe(`${POLYPHONIC_ORIGIN}/auth/signup?from=mnemos`);
  });

  it('keeps same-origin auth paths on polyphonic.chat and local preview', () => {
    const localMnemos = buildAuthDestination('login', '/commons', {
      hostname: 'localhost',
      surface: 'mnemos',
    });
    expect(localMnemos.external).toBe(false);
    expect(localMnemos.url).toBe('/auth/login?from=mnemos&next=%2Fcommons');

    const polyphonic = buildAuthDestination('signup', undefined, {
      hostname: 'polyphonic.chat',
      surface: 'polyphonic',
    });
    expect(polyphonic.external).toBe(false);
    expect(polyphonic.url).toBe('/auth/signup');
  });

  it('rejects protocol-relative next paths', () => {
    const res = buildAuthDestination('login', '//evil.example/steal', {
      hostname: 'mnemos.world',
      surface: 'mnemos',
    });
    expect(res.url).toBe(`${POLYPHONIC_ORIGIN}/auth/login?from=mnemos`);
  });

  it('maps home paths per surface', () => {
    expect(commonsHomePath('mnemos')).toBe('/');
    expect(commonsHomePath('polyphonic')).toBe('/commons');
  });

  it('routes Bring a mind connect links cleanly per host', () => {
    expect(buildConnectDestination({ hostname: 'mnemos.world' })).toEqual({
      external: true,
      url: `${POLYPHONIC_ORIGIN}/connect`,
    });
    expect(buildConnectDestination({ hostname: 'polyphonic.chat' })).toEqual({
      external: false,
      url: '/connect',
    });
  });
});
