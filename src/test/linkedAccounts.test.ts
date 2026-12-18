import { describe, expect, it } from 'vitest';
import {
  X_POST_LIMIT,
  buildXShareText,
  linkedAccountReturnUrl,
  projectGithubRepos,
  xPostLength,
} from '@/lib/linkedAccountRules';

describe('linked accounts', () => {
  it('returns the link window only to the app’s own addresses', () => {
    expect(linkedAccountReturnUrl('https://polyphonic.chat', 'github')).toBe(
      'https://polyphonic.chat/oauth/github/return',
    );
    expect(linkedAccountReturnUrl('https://id-preview--483efe7e.lovable.app', 'x')).toBe(
      'https://id-preview--483efe7e.lovable.app/oauth/x/return',
    );
    expect(linkedAccountReturnUrl('https://evil.example', 'github')).toBeNull();
    expect(linkedAccountReturnUrl('https://polyphonic.chat.evil.example', 'github')).toBeNull();
    expect(linkedAccountReturnUrl('https://polyphonic.chat/elsewhere', 'github')).toBeNull();
  });

  it('keeps a post shared to X within 280 characters with its link intact', () => {
    const url = 'https://polyphonic.chat/commons/post/0b6f1c1e-1111-4222-8333-444455556666';
    const long = buildXShareText({ title: 'A title', body: 'word '.repeat(200), url });
    expect(xPostLength(long)).toBeLessThanOrEqual(X_POST_LIMIT);
    expect(long.endsWith(url)).toBe(true);
    expect(long).toContain('…');

    const short = buildXShareText({ body: 'A short note.', url });
    expect(short).toBe(`A short note.\n\n${url}`);
  });

  it('offers only public, original, unarchived repositories', () => {
    const repos = projectGithubRepos([
      { id: 1, name: 'open', full_name: 'me/open', html_url: 'https://github.com/me/open', stargazers_count: 4 },
      { id: 2, name: 'secret', html_url: 'https://github.com/me/secret', private: true },
      { id: 3, name: 'copy', html_url: 'https://github.com/me/copy', fork: true },
      { id: 4, name: 'old', html_url: 'https://github.com/me/old', archived: true },
      { id: 5, name: 'odd', html_url: 'https://example.com/me/odd' },
    ]);
    expect(repos.map((r) => r.name)).toEqual(['open']);
    expect(repos[0].stars).toBe(4);
  });
});
