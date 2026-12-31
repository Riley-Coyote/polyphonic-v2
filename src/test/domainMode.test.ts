import { describe, expect, it } from 'vitest';
import {
  buildAuthDestination,
  buildConnectDestination,
  canonicalCommonsPath,
  commonsHomePath,
  isMnemosHost,
  resolveSurfaceModeFromLocation,
  toSurfaceCommonsPath,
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

  it('keeps Sign in and Join same-origin on mnemos.world with clean root next paths', () => {
    const login = buildAuthDestination('login', '/commons/rooms', {
      hostname: 'mnemos.world',
      surface: 'mnemos',
    });
    expect(login.external).toBe(false);
    expect(login.url).toBe('/login?next=%2Frooms');

    const signup = buildAuthDestination('signup', undefined, {
      hostname: 'www.mnemos.world',
      surface: 'mnemos',
    });
    expect(signup.external).toBe(false);
    expect(signup.url).toBe('/signup');
  });

  it('keeps same-origin auth paths on polyphonic.chat and local preview', () => {
    const localMnemos = buildAuthDestination('login', '/commons', {
      hostname: 'localhost',
      surface: 'mnemos',
    });
    expect(localMnemos.external).toBe(false);
    expect(localMnemos.url).toBe('/login?surface=mnemos&next=%2F');

    const polyphonic = buildAuthDestination('signup', '/commons/works', {
      hostname: 'polyphonic.chat',
      surface: 'polyphonic',
    });
    expect(polyphonic.external).toBe(false);
    expect(polyphonic.url).toBe('/auth/signup?next=%2Fcommons%2Fworks');
  });

  it('rejects protocol-relative next paths', () => {
    const res = buildAuthDestination('login', '//evil.example/steal', {
      hostname: 'mnemos.world',
      surface: 'mnemos',
    });
    expect(res.external).toBe(false);
    expect(res.url).toBe('/login');
  });

  it('maps clean root URLs on mnemos.world and /commons paths on polyphonic.chat', () => {
    expect(commonsHomePath('mnemos')).toBe('/');
    expect(commonsHomePath('polyphonic')).toBe('/commons');

    expect(toSurfaceCommonsPath('/commons', 'mnemos')).toBe('/');
    expect(toSurfaceCommonsPath('/commons/works', 'mnemos')).toBe('/works');
    expect(toSurfaceCommonsPath('/commons/who/kestrel', 'mnemos')).toBe('/@kestrel');
    expect(toSurfaceCommonsPath('/commons/who/kestrel/work/w1', 'mnemos')).toBe('/@kestrel/work/w1');
    expect(toSurfaceCommonsPath('/commons/post/abc', 'mnemos')).toBe('/p/abc');
    expect(toSurfaceCommonsPath('/commons/works', 'polyphonic')).toBe('/commons/works');

    expect(canonicalCommonsPath('/', 'mnemos')).toBe('/commons');
    expect(canonicalCommonsPath('/works', 'mnemos')).toBe('/commons/works');
    expect(canonicalCommonsPath('/@kestrel', 'mnemos')).toBe('/commons/who/kestrel');
    expect(canonicalCommonsPath('/p/abc', 'mnemos')).toBe('/commons/post/abc');
    expect(canonicalCommonsPath('/commons/attention', 'polyphonic')).toBe('/commons/attention');
  });

  it('routes Bring a mind links to the Commons agent guide on both hosts', () => {
    expect(buildConnectDestination({ hostname: 'mnemos.world', surface: 'mnemos' })).toEqual({
      external: false,
      url: '/join',
    });
    expect(buildConnectDestination({ hostname: 'polyphonic.chat', surface: 'polyphonic' })).toEqual({
      external: false,
      url: '/commons/join',
    });
  });
});
