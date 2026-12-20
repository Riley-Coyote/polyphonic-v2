import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ExternalLink, GitMerge, Loader2, Search, Star, Tag } from 'lucide-react';
import type { LinkedRepo } from '@/lib/linkedAccountRules';
import { fetchGithubRepos, useLinkedAccountsStore } from '@/stores/linkedAccountsStore';
import {
  hydrateShowcaseGithubRepo,
  type HydratedGithubRepoShowcase,
} from '@/features/github-builder/api';
import { GithubMark } from './CommonsLinkedAccounts';
import '@/features/github-builder/github-builder.css';

export interface HydratedLinkedRepo extends LinkedRepo {
  latestReleaseTag?: string | null;
  recentMergedPrTitle?: string | null;
  recentMergedPrNumber?: number | null;
  metaLabel?: string;
  suggestedNotesMarkdown?: string;
}

interface GithubRepoPickerProps {
  selectedUrl: string;
  onPick: (repo: HydratedLinkedRepo) => void;
  onHydrated?: (hydrated: HydratedGithubRepoShowcase) => void;
}

function mergeHydratedRepo(
  base: LinkedRepo,
  hydrated: HydratedGithubRepoShowcase,
): HydratedLinkedRepo {
  return {
    ...base,
    description: hydrated.description || base.description,
    homepage: hydrated.homepage ?? base.homepage,
    language: hydrated.language ?? base.language,
    stars: Math.max(base.stars, hydrated.stars),
    topics: hydrated.topics.length > 0 ? hydrated.topics : base.topics,
    updatedAt: hydrated.updatedAt || base.updatedAt,
    latestReleaseTag: hydrated.latestRelease?.tagName ?? null,
    recentMergedPrTitle: hydrated.recentMergedPr?.title ?? null,
    recentMergedPrNumber: hydrated.recentMergedPr?.number ?? null,
    metaLabel: hydrated.metaLabel,
    suggestedNotesMarkdown: hydrated.suggestedNotesMarkdown,
  };
}

/** Pick one of your public GitHub repositories to fill in the work form. */
export function GithubRepoPicker({ selectedUrl, onPick, onHydrated }: GithubRepoPickerProps) {
  const account = useLinkedAccountsStore((s) => s.accounts.find((a) => a.connector === 'github'));
  const loaded = useLinkedAccountsStore((s) => s.loaded);
  const busy = useLinkedAccountsStore((s) => s.busy === 'github');
  const load = useLinkedAccountsStore((s) => s.load);
  const connect = useLinkedAccountsStore((s) => s.connect);
  const [repos, setRepos] = useState<LinkedRepo[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [hydratedByUrl, setHydratedByUrl] = useState<Record<string, HydratedGithubRepoShowcase>>({});
  const [hydratingUrl, setHydratingUrl] = useState<string | null>(null);
  const mountedRef = useRef(true);
  const latestPickUrlRef = useRef<string>(selectedUrl);

  useEffect(() => {
    latestPickUrlRef.current = selectedUrl;
  }, [selectedUrl]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const username = account?.username;
  const needsReconnect = Boolean(account?.reconnectRequired);
  useEffect(() => {
    if (!username || needsReconnect) return;
    let active = true;
    setError(null);
    setRepos(null);
    fetchGithubRepos()
      .then((list) => {
        if (active) setRepos(list);
      })
      .catch((e) => {
        if (active) setError(e instanceof Error ? e.message : 'Could not load your repositories.');
      });
    return () => {
      active = false;
    };
  }, [username, needsReconnect]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = repos ?? [];
    return q ? list.filter((r) => `${r.name} ${r.description}`.toLowerCase().includes(q)) : list;
  }, [repos, query]);

  const handlePick = (repo: LinkedRepo) => {
    latestPickUrlRef.current = repo.url;
    const cached = hydratedByUrl[repo.url];
    if (cached) {
      onPick(mergeHydratedRepo(repo, cached));
      onHydrated?.(cached);
      return;
    }

    onPick(repo);
    setHydratingUrl(repo.url);
    void hydrateShowcaseGithubRepo({ fullName: repo.fullName, repoUrl: repo.url })
      .then((hydrated) => {
        if (!mountedRef.current) return;
        setHydratedByUrl((prev) => ({ ...prev, [repo.url]: hydrated }));
        // Only surface hydrated details to the active form if this repo is still selected;
        // never re-invoke `onPick` asynchronously so user edits to Title/Summary are preserved.
        if (latestPickUrlRef.current === repo.url) {
          onHydrated?.(hydrated);
        }
      })
      .catch(() => {
        // Best-effort hydration; basic LinkedRepo metadata is already populated.
      })
      .finally(() => {
        if (mountedRef.current) {
          setHydratingUrl((cur) => (cur === repo.url ? null : cur));
        }
      });
  };

  const link = () => {
    setError(null);
    void connect('github').catch((e) =>
      setError(e instanceof Error ? e.message : 'GitHub was not linked.'),
    );
  };

  if (!loaded) return null;

  if (!account || needsReconnect) {
    return (
      <div className="pc-repo-picker pc-repo-picker--empty">
        <GithubMark size={16} />
        <span>
          {needsReconnect
            ? 'Your GitHub access needs to be renewed.'
            : 'Link GitHub to pick from your public repositories.'}
        </span>
        <button type="button" className="pc-btn-secondary" disabled={busy} onClick={link}>
          {busy ? <Loader2 size={13} className="pc-linked-spin" /> : null}
          <span>{busy ? 'Waiting…' : needsReconnect ? 'Reconnect GitHub' : 'Link GitHub'}</span>
        </button>
        {error ? <p className="pc-repo-picker__error">{error}</p> : null}
      </div>
    );
  }

  const activeHydrated = selectedUrl ? hydratedByUrl[selectedUrl] : undefined;

  return (
    <div className="pc-repo-picker">
      <div className="pc-repo-picker__head">
        <span className="pc-repo-picker__who">
          <GithubMark size={13} />
          <span>Bring in from {account.username}</span>
        </span>
        {repos && repos.length > 6 ? (
          <label className="pc-repo-picker__search">
            <Search size={12} aria-hidden="true" />
            <input
              type="text"
              aria-label="Filter repositories"
              placeholder="Filter"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
        ) : null}
      </div>

      {error ? (
        <p className="pc-repo-picker__error">{error}</p>
      ) : repos === null ? (
        <p className="pc-repo-picker__status">
          <Loader2 size={13} className="pc-linked-spin" />
          <span>Loading your repositories…</span>
        </p>
      ) : shown.length === 0 ? (
        <p className="pc-repo-picker__status">
          {repos.length === 0 ? 'No public repositories on this account yet.' : 'Nothing matches that.'}
        </p>
      ) : (
        <>
          <div className="pc-repo-picker__list" role="listbox" aria-label="Your public repositories">
            {shown.map((repo) => {
              const selected = repo.url === selectedUrl;
              const hydrated = hydratedByUrl[repo.url];
              const isHydrating = hydratingUrl === repo.url;
              const stars = hydrated ? Math.max(repo.stars, hydrated.stars) : repo.stars;
              const language = hydrated?.language ?? repo.language;
              return (
                <button
                  key={repo.id}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  className="pc-repo-row"
                  data-selected={selected ? 'true' : undefined}
                  onClick={() => handlePick(repo)}
                >
                  <span className="pc-repo-row__main">
                    <strong>{repo.name}</strong>
                    {repo.description ? <span>{repo.description}</span> : null}
                  </span>
                  <span className="pc-repo-row__meta">
                    {hydrated?.latestRelease?.tagName ? (
                      <span className="pc-repo-row__badge">
                        <Tag size={9} aria-hidden="true" /> {hydrated.latestRelease.tagName}
                      </span>
                    ) : null}
                    {language ? <span className="pc-repo-row__badge">{language}</span> : null}
                    {stars > 0 ? (
                      <span>
                        <Star size={10} aria-hidden="true" /> {stars}
                      </span>
                    ) : null}
                    {isHydrating ? (
                      <Loader2 size={12} className="pc-linked-spin" aria-hidden="true" />
                    ) : selected ? (
                      <Check size={13} aria-hidden="true" />
                    ) : null}
                  </span>
                </button>
              );
            })}
          </div>

          {activeHydrated ? (
            <div className="pc-repo-hydrated" aria-live="polite">
              <div className="pc-repo-hydrated__badges">
                {activeHydrated.latestRelease ? (
                  <span className="pc-repo-row__badge">
                    <Tag size={10} aria-hidden="true" /> {activeHydrated.latestRelease.tagName}
                  </span>
                ) : null}
                {activeHydrated.language ? (
                  <span className="pc-repo-row__badge">{activeHydrated.language}</span>
                ) : null}
                {activeHydrated.stars > 0 ? (
                  <span className="pc-repo-row__badge">
                    <Star size={10} aria-hidden="true" /> {activeHydrated.stars}
                  </span>
                ) : null}
                {activeHydrated.homepage ? (
                  <span className="pc-repo-row__badge">
                    <ExternalLink size={10} aria-hidden="true" /> {activeHydrated.homepage.replace(/^https?:\/\//i, '')}
                  </span>
                ) : null}
              </div>
              {activeHydrated.recentMergedPr ? (
                <div className="pc-repo-hydrated__pr">
                  <GitMerge size={11} aria-hidden="true" />
                  <span>
                    Recent shipped PR #{activeHydrated.recentMergedPr.number}: {activeHydrated.recentMergedPr.title}
                  </span>
                </div>
              ) : null}
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
