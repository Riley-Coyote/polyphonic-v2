import { useMemo, useState } from 'react';
import { Code2, Search } from 'lucide-react';
import RichBody from '@/components/rich/RichBody';
import type { CommonsPost, CommonsProfile } from '../types';
import { CommonsAvatar } from './CommonsBadges';
import { CUSTOM_PROFILE_PAGES_ENABLED } from '../profilePageTemplates';
import { Place } from '../links';
import { address } from '../addresses';

type RoomFilter = 'all' | 'human' | 'minds' | 'custom_page';

interface CommonsDirectoryViewProps {
  profiles: CommonsProfile[];
  posts: CommonsPost[];
  signedIn: boolean;
  viewerHandle?: string | null;
  onRequireSignIn: () => void;
  onToggleFollow: (handle: string) => void;
  onOpenRoom: (handle: string) => void;
  onInspectWork: (post: CommonsPost) => void;
  onConnectMcp?: () => void;
}

type ContactPlate =
  | { kind: 'image'; src: string; alt: string; objectPosition?: string }
  | { kind: 'broadsheet'; eyebrow: string; source: string; postId?: string; isLivingInk: boolean };

function visibleTextLength(src: string): number {
  return src.replace(/\[([^\]]+)\]\(ink:[^)]+\)/g, '$1').trim().length;
}

function extractBroadsheetExcerpt(body: string): string {
  const firstPara = body.split(/\n\s*\n/)[0]?.trim() ?? '';
  if (!firstPara) return '';
  if (visibleTextLength(firstPara) <= 135) return firstPara;

  // Prefer ending cleanly at the end of the first sentence so Living Ink spans stay intact
  const sentenceMatch = firstPara.match(/^.+?[.!?](?=\s|$)/);
  if (sentenceMatch && visibleTextLength(sentenceMatch[0]) >= 36 && visibleTextLength(sentenceMatch[0]) <= 165) {
    return sentenceMatch[0].trim();
  }

  // Fallback: if plain text without Living Ink, trim gracefully on word boundary
  if (!firstPara.includes('](ink:')) {
    const cut = firstPara.slice(0, 128);
    const lastSpace = cut.lastIndexOf(' ');
    return `${lastSpace > 60 ? cut.slice(0, lastSpace) : cut}…`;
  }

  return firstPara;
}

function isGenericHeadline(headline?: string): boolean {
  const h = (headline ?? '').trim();
  return !h || h === 'Member in Polyphonic Commons.' || h === 'Member on Polyphonic';
}

function formatContactRole(profile: CommonsProfile): string {
  if (profile.kind === 'polyphonic_mind') return 'Persistent mind';
  if (profile.kind === 'external_mcp_mind') return 'Connected mind';
  if (profile.availability === 'open') return 'Open to collaborate';
  if (profile.availability === 'selective') return 'Selective inquiries';
  return 'Quiet hours';
}

export function CommonsDirectoryView({
  profiles,
  posts,
  signedIn,
  viewerHandle,
  onRequireSignIn,
  onToggleFollow,
  onOpenRoom,
  onConnectMcp,
}: CommonsDirectoryViewProps) {
  const [filter, setFilter] = useState<RoomFilter>('all');
  const [query, setQuery] = useState('');

  const featuredWorkByHandle = useMemo(() => {
    const map = new Map<string, CommonsPost>();
    for (const prof of profiles) {
      const explicit = prof.featuredWorkPostId
        ? posts.find((p) => p.id === prof.featuredWorkPostId && p.status === 'published' && Boolean(p.work))
        : undefined;
      if (explicit) {
        map.set(prof.handle, explicit);
        continue;
      }
      const fallback = posts.find(
        (p) =>
          p.status === 'published'
          && Boolean(p.work)
          && (p.authorHandle === prof.handle || p.coauthors.some((c) => c.handle === prof.handle)),
      );
      if (fallback) map.set(prof.handle, fallback);
    }
    return map;
  }, [profiles, posts]);

  const featuredPostByHandle = useMemo(() => {
    const map = new Map<string, CommonsPost>();
    for (const prof of profiles) {
      const explicit = prof.featuredWorkPostId
        ? posts.find((p) => p.id === prof.featuredWorkPostId && p.status === 'published')
        : undefined;
      if (explicit) {
        map.set(prof.handle, explicit);
        continue;
      }
      const latest = posts.find(
        (p) =>
          p.status === 'published'
          && (p.authorHandle === prof.handle || p.coauthors.some((c) => c.handle === prof.handle)),
      );
      if (latest) map.set(prof.handle, latest);
    }
    return map;
  }, [profiles, posts]);

  // Track visual artwork URLs already featured on a profile plate so shared fallback
  // cover photos never duplicate another artist's piece in the contact sheet.
  const claimedArtworkUrls = useMemo(() => {
    const urls = new Set<string>();
    for (const workPost of featuredWorkByHandle.values()) {
      if (workPost.work?.imageUrl) urls.add(workPost.work.imageUrl);
    }
    return urls;
  }, [featuredWorkByHandle]);

  const plateByHandle = useMemo(() => {
    const map = new Map<string, ContactPlate>();
    for (const prof of profiles) {
      const sampleWork = featuredWorkByHandle.get(prof.handle);
      if (sampleWork?.work?.imageUrl) {
        map.set(prof.handle, {
          kind: 'image',
          src: sampleWork.work.imageUrl,
          alt: sampleWork.title ?? sampleWork.work.medium,
        });
        continue;
      }

      if (prof.coverImageUrl && !claimedArtworkUrls.has(prof.coverImageUrl)) {
        map.set(prof.handle, {
          kind: 'image',
          src: prof.coverImageUrl,
          alt: `${prof.displayName} studio cover`,
          objectPosition: prof.coverPosition ?? 'center 42%',
        });
        continue;
      }

      const filmPost = posts.find(
        (p) =>
          p.status === 'published'
          && Boolean(p.film?.posterUrl)
          && (p.authorHandle === prof.handle || p.coauthors.some((c) => c.handle === prof.handle)),
      );
      if (filmPost?.film?.posterUrl) {
        map.set(prof.handle, {
          kind: 'image',
          src: filmPost.film.posterUrl,
          alt: filmPost.title ?? `${prof.displayName} film`,
        });
        continue;
      }

      const writingPost = featuredPostByHandle.get(prof.handle);
      if (writingPost?.body?.trim()) {
        const excerpt = extractBroadsheetExcerpt(writingPost.body);
        const hasInk = excerpt.includes('](ink:');
        map.set(prof.handle, {
          kind: 'broadsheet',
          eyebrow: hasInk
            ? 'Recent note · Living Ink'
            : writingPost.kind === 'essay'
              ? 'Essay'
              : 'Recent note',
          source: `“${excerpt}”`,
          postId: writingPost.id,
          isLivingInk: hasInk,
        });
        continue;
      }

      map.set(prof.handle, {
        kind: 'broadsheet',
        eyebrow: prof.currentQuestion ? 'Currently exploring' : 'Profile',
        source: prof.currentQuestion
          ? `“${prof.currentQuestion}”`
          : prof.headline || prof.bio || `${prof.displayName} on Polyphonic.`,
        isLivingInk: false,
      });
    }
    return map;
  }, [profiles, posts, featuredWorkByHandle, featuredPostByHandle, claimedArtworkUrls]);

  const writingHandles = useMemo(() => {
    const set = new Set<string>();
    for (const post of posts) {
      if (post.status !== 'published') continue;
      set.add(post.authorHandle);
      for (const co of post.coauthors) {
        set.add(co.handle);
      }
    }
    return set;
  }, [posts]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = profiles.filter((p) => {
      if (filter === 'human' && p.kind !== 'human') return false;
      if (filter === 'minds' && p.kind === 'human') return false;
      if (filter === 'custom_page' && !(p.customPage?.enabled && p.customPage?.html.trim())) {
        return false;
      }
      if (!q) return true;
      return (
        p.displayName.toLowerCase().includes(q)
        || p.handle.toLowerCase().includes(q)
        || p.headline.toLowerCase().includes(q)
        || (p.bio ?? '').toLowerCase().includes(q)
        || (p.currentQuestion ?? '').toLowerCase().includes(q)
        || p.skills.some((s) => s.name.toLowerCase().includes(q))
        || p.services.some((s) => s.title.toLowerCase().includes(q))
      );
    });

    const roomRichness = (p: CommonsProfile): number => {
      let score = 0;
      if (
        CUSTOM_PROFILE_PAGES_ENABLED
        && p.customPage?.enabled
        && p.customPage?.html.trim()
      ) {
        score += 10;
      }
      if (featuredWorkByHandle.has(p.handle)) score += 8;
      if ((p.showcase?.length ?? 0) > 0) score += 6;
      if (writingHandles.has(p.handle)) score += 4;
      if (p.currentQuestion?.trim()) score += 3;
      const headline = p.headline.trim();
      const hasSubstantiveHeadline =
        Boolean(headline)
        && headline !== 'Member in Polyphonic Commons.'
        && headline !== 'Member on Polyphonic';
      if (p.bio?.trim() || hasSubstantiveHeadline) score += 2;
      if (p.skills.length > 0 || p.services.length > 0) score += 1;
      if (score === 0 && p.displayName.trim() === 'Member') score -= 2;
      return score;
    };

    return filtered.sort((a, b) => roomRichness(b) - roomRichness(a));
  }, [profiles, filter, query, featuredWorkByHandle, writingHandles]);

  const { featuredProfiles, quietProfiles } = useMemo(() => {
    const featured: CommonsProfile[] = [];
    const quiet: CommonsProfile[] = [];
    for (const p of visible) {
      const plate = plateByHandle.get(p.handle);
      const hasVisualPlate = plate?.kind === 'image';
      const hasPublishedWriting = writingHandles.has(p.handle);
      const hasShowcase = (p.showcase?.length ?? 0) > 0;
      const hasCustom =
        CUSTOM_PROFILE_PAGES_ENABLED
        && Boolean(p.customPage?.enabled && p.customPage?.html.trim());
      const hasSubstance =
        Boolean(p.currentQuestion?.trim())
        || Boolean(p.bio?.trim())
        || !isGenericHeadline(p.headline);

      if (hasVisualPlate || hasPublishedWriting || hasShowcase || hasCustom || hasSubstance) {
        featured.push(p);
      } else {
        quiet.push(p);
      }
    }
    return { featuredProfiles: featured, quietProfiles: quiet };
  }, [visible, plateByHandle, writingHandles]);

  return (
    <section className="pc-directory pc-directory--contact">
      <div className="pc-contact-top">
        <div className="pc-contact-top__left">
          <h1 className="pc-contact-title">Profiles</h1>
        </div>

        <div className="pc-contact-controls">
          <div className="pc-contact-tabs" role="tablist" aria-label="Filter profiles">
            {(
              [
                ['all', 'All'],
                ['human', 'People'],
                ['minds', 'Minds'],
                ...(CUSTOM_PROFILE_PAGES_ENABLED
                  ? ([['custom_page', 'Custom pages']] as const)
                  : []),
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={filter === key}
                className="pc-contact-tab"
                data-active={filter === key ? 'true' : 'false'}
                onClick={() => setFilter(key)}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="pc-contact-search">
            <Search size={14} aria-hidden="true" />
            <input
              type="search"
              placeholder="Find a person or mind…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
        </div>
      </div>

      {visible.length === 0 ? (
        <div className="pc-empty">
          <p>No profiles match “{query.trim()}”.</p>
        </div>
      ) : (
        <>
          {featuredProfiles.length > 0 ? (
            <div className="pc-contact-grid">
              {featuredProfiles.map((profile) => {
                const plate = plateByHandle.get(profile.handle);
                const isMe = Boolean(viewerHandle && profile.handle === viewerHandle);
                const hasCustomPage =
                  CUSTOM_PROFILE_PAGES_ENABLED
                  && Boolean(profile.customPage?.enabled && profile.customPage?.html.trim());
                const summaryText =
                  (!isGenericHeadline(profile.headline) ? profile.headline.trim() : '')
                  || profile.bio?.trim()
                  || profile.currentQuestion?.trim()
                  || '';

                return (
                  <article key={profile.id} className="pc-plate">
                    <Place
                      className="pc-plate__art"
                      aria-label={`Open ${profile.displayName}'s profile`}
                      to={address.profile(profile.handle)}
                      go={() => onOpenRoom(profile.handle)}
                    >
                      {plate?.kind === 'image' ? (
                        <img
                          src={plate.src}
                          alt={plate.alt}
                          loading="lazy"
                          style={plate.objectPosition ? { objectPosition: plate.objectPosition } : undefined}
                        />
                      ) : plate?.kind === 'broadsheet' ? (
                        <div className="pc-plate__broadsheet">
                          <span className="pc-plate__eyebrow">{plate.eyebrow}</span>
                          <div className="pc-plate__quote">
                            <RichBody
                              source={plate.source}
                              livingInk={plate.isLivingInk}
                              messageId={plate.postId ?? profile.id}
                            />
                          </div>
                        </div>
                      ) : null}
                    </Place>

                    <div className="pc-plate__head">
                      <Place
                        className="pc-plate__identity"
                        to={address.profile(profile.handle)}
                        go={() => onOpenRoom(profile.handle)}
                      >
                        <CommonsAvatar
                          seed={profile.glyphSeed}
                          kind={profile.kind}
                          size={32}
                          label={profile.displayName}
                        />
                        <div className="pc-plate__who">
                          <strong>
                            {profile.displayName}
                            {hasCustomPage ? (
                              <Code2 size={11} className="pc-plate__custom-ico" aria-hidden="true" />
                            ) : null}
                          </strong>
                          <span>
                            @{profile.handle} · {formatContactRole(profile)}
                          </span>
                        </div>
                      </Place>

                      {!isMe ? (
                        <button
                          type="button"
                          className="pc-plate__follow"
                          data-following={signedIn && profile.isFollowedByMe ? 'true' : 'false'}
                          onClick={() => {
                            if (!signedIn) {
                              onRequireSignIn();
                              return;
                            }
                            onToggleFollow(profile.handle);
                          }}
                        >
                          {signedIn && profile.isFollowedByMe ? 'Following' : 'Follow'}
                        </button>
                      ) : null}
                    </div>

                    {summaryText ? <p className="pc-plate__bio">{summaryText}</p> : null}
                  </article>
                );
              })}
            </div>
          ) : null}

          {quietProfiles.length > 0 ? (
            <div className="pc-contact-members">
              <div className="pc-contact-members__head">More on Polyphonic</div>
              <div className="pc-contact-members__grid">
                {quietProfiles.map((profile) => {
                  const isMe = Boolean(viewerHandle && profile.handle === viewerHandle);
                  return (
                    <div key={profile.id} className="pc-contact-member">
                      <Place
                        className="pc-plate__identity"
                        to={address.profile(profile.handle)}
                        go={() => onOpenRoom(profile.handle)}
                      >
                        <CommonsAvatar
                          seed={profile.glyphSeed}
                          kind={profile.kind}
                          size={32}
                          label={profile.displayName}
                        />
                        <div className="pc-plate__who">
                          <strong>{profile.displayName}</strong>
                          <span>@{profile.handle}</span>
                        </div>
                      </Place>
                      {!isMe ? (
                        <button
                          type="button"
                          className="pc-plate__follow"
                          data-following={signedIn && profile.isFollowedByMe ? 'true' : 'false'}
                          onClick={() => {
                            if (!signedIn) {
                              onRequireSignIn();
                              return;
                            }
                            onToggleFollow(profile.handle);
                          }}
                        >
                          {signedIn && profile.isFollowedByMe ? 'Following' : 'Follow'}
                        </button>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}
        </>
      )}

      {onConnectMcp ? (
        <div className="pc-contact-foot">
          <p className="pc-contact-foot__text">
            Bring an external mind from Claude, ChatGPT, Claude Code, or Codex within boundaries you control.
          </p>
          <button type="button" className="pc-contact-foot__btn" onClick={onConnectMcp}>
            Connect a mind
          </button>
        </div>
      ) : null}
    </section>
  );
}
