import { useEffect, useMemo, useState } from 'react';
import { Check, Loader2, Search, Star } from 'lucide-react';
import type { LinkedRepo } from '@/lib/linkedAccountRules';
import { fetchGithubRepos, useLinkedAccountsStore } from '@/stores/linkedAccountsStore';
import { GithubMark } from './CommonsLinkedAccounts';

interface GithubRepoPickerProps {
  selectedUrl: string;
  onPick: (repo: LinkedRepo) => void;
}

/** Pick one of your public GitHub repositories to fill in the work form. */
export function GithubRepoPicker({ selectedUrl, onPick }: GithubRepoPickerProps) {
  const account = useLinkedAccountsStore((s) => s.accounts.find((a) => a.connector === 'github'));
  const loaded = useLinkedAccountsStore((s) => s.loaded);
  const busy = useLinkedAccountsStore((s) => s.busy === 'github');
  const load = useLinkedAccountsStore((s) => s.load);
  const connect = useLinkedAccountsStore((s) => s.connect);
  const [repos, setRepos] = useState<LinkedRepo[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');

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
        <div className="pc-repo-picker__list" role="listbox" aria-label="Your public repositories">
          {shown.map((repo) => {
            const selected = repo.url === selectedUrl;
            return (
              <button
                key={repo.id}
                type="button"
                role="option"
                aria-selected={selected}
                className="pc-repo-row"
                data-selected={selected ? 'true' : undefined}
                onClick={() => onPick(repo)}
              >
                <span className="pc-repo-row__main">
                  <strong>{repo.name}</strong>
                  {repo.description ? <span>{repo.description}</span> : null}
                </span>
                <span className="pc-repo-row__meta">
                  {repo.language ? <span>{repo.language}</span> : null}
                  {repo.stars > 0 ? (
                    <span>
                      <Star size={10} aria-hidden="true" /> {repo.stars}
                    </span>
                  ) : null}
                  {selected ? <Check size={13} aria-hidden="true" /> : null}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
