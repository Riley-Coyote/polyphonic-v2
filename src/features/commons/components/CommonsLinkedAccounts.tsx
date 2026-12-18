import { useEffect, useState } from 'react';
import { BadgeCheck, Eye, EyeOff, Loader2 } from 'lucide-react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import type { LinkedConnector } from '@/lib/linkedAccountRules';
import {
  LINKED_SERVICE_NAMES,
  fetchPublicLinkedAccounts,
  useLinkedAccountsStore,
  type LinkedAccount,
} from '@/stores/linkedAccountsStore';

export function GithubMark({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.58.1.79-.25.79-.56v-2.02c-3.2.7-3.87-1.36-3.87-1.36-.52-1.33-1.28-1.68-1.28-1.68-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.76 2.7 1.25 3.36.96.1-.75.4-1.25.73-1.54-2.55-.29-5.24-1.28-5.24-5.69 0-1.26.45-2.29 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.18 1.18a11 11 0 0 1 5.78 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.8 1.19 1.83 1.19 3.09 0 4.42-2.69 5.39-5.25 5.68.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z" />
    </svg>
  );
}

export function XMark({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M18.24 2.25h3.31l-7.23 8.26 8.5 11.24h-6.65l-5.21-6.82-5.97 6.82H1.68l7.73-8.84L1.25 2.25h6.83l4.71 6.23 5.45-6.23Zm-1.16 17.52h1.83L7.08 4.13H5.12l11.96 15.64Z" />
    </svg>
  );
}

export function LinkedMark({ connector, size }: { connector: LinkedConnector; size?: number }) {
  return connector === 'github' ? <GithubMark size={size} /> : <XMark size={size} />;
}

/** Confirmed GitHub and X accounts shown on a profile. */
export function LinkedAccountChips({ handle, own }: { handle: string; own: boolean }) {
  const ownAccounts = useLinkedAccountsStore((s) => s.accounts);
  const load = useLinkedAccountsStore((s) => s.load);
  const [publicAccounts, setPublicAccounts] = useState<LinkedAccount[]>([]);

  useEffect(() => {
    if (own) {
      void load();
      return;
    }
    let active = true;
    void fetchPublicLinkedAccounts(handle).then((list) => {
      if (active) setPublicAccounts(list);
    });
    return () => {
      active = false;
    };
  }, [handle, own, load]);

  const accounts = own ? ownAccounts.filter((a) => a.showOnProfile !== false) : publicAccounts;
  if (accounts.length === 0) return null;

  return (
    <div className="pc-linked-chips">
      {accounts.map((account) => (
        <Tooltip key={account.connector}>
          <TooltipTrigger asChild>
            <a
              className="pc-linked-chip"
              href={account.profileUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              <LinkedMark connector={account.connector} size={13} />
              <span>{account.connector === 'x' ? `@${account.username}` : account.username}</span>
              <BadgeCheck size={12} className="pc-linked-chip__check" aria-hidden="true" />
            </a>
          </TooltipTrigger>
          <TooltipContent side="bottom" sideOffset={6}>
            Confirmed {LINKED_SERVICE_NAMES[account.connector]} account
          </TooltipContent>
        </Tooltip>
      ))}
    </div>
  );
}

const CONNECTORS: LinkedConnector[] = ['github', 'x'];

const SERVICE_NOTES: Record<LinkedConnector, string> = {
  github: 'Show your account and bring public repositories into your work.',
  x: 'Show your account and share posts to X from the post box.',
};

/** Link, hide or remove your own GitHub and X accounts. */
export function LinkedAccountsEditor() {
  const accounts = useLinkedAccountsStore((s) => s.accounts);
  const loaded = useLinkedAccountsStore((s) => s.loaded);
  const busy = useLinkedAccountsStore((s) => s.busy);
  const load = useLinkedAccountsStore((s) => s.load);
  const connect = useLinkedAccountsStore((s) => s.connect);
  const disconnect = useLinkedAccountsStore((s) => s.disconnect);
  const setVisibility = useLinkedAccountsStore((s) => s.setVisibility);
  const [note, setNote] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);

  useEffect(() => {
    void load();
  }, [load]);

  const run = async (work: () => Promise<string>) => {
    setNote(null);
    try {
      setNote({ tone: 'ok', text: await work() });
    } catch (error) {
      setNote({ tone: 'error', text: error instanceof Error ? error.message : 'That did not work.' });
    }
  };

  return (
    <div className="pc-linked-editor">
      {CONNECTORS.map((connector) => {
        const account = accounts.find((a) => a.connector === connector);
        const name = LINKED_SERVICE_NAMES[connector];
        const working = busy === connector;
        return (
          <div key={connector} className="pc-linked-row" data-linked={account ? 'true' : 'false'}>
            <span className="pc-linked-row__mark">
              <LinkedMark connector={connector} size={16} />
            </span>
            <div className="pc-linked-row__text">
              <strong>
                {account ? (connector === 'x' ? `@${account.username}` : account.username) : name}
              </strong>
              <span>
                {account?.reconnectRequired
                  ? `Your ${name} access needs to be renewed.`
                  : account
                    ? account.showOnProfile === false
                      ? `${name} · hidden from your profile`
                      : `${name} · shown on your profile`
                    : SERVICE_NOTES[connector]}
              </span>
            </div>
            <div className="pc-linked-row__actions">
              {account ? (
                <>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button
                        type="button"
                        className="pc-icon-btn pc-icon-btn--sm"
                        aria-label={account.showOnProfile === false ? `Show ${name} on profile` : `Hide ${name} from profile`}
                        aria-pressed={account.showOnProfile !== false}
                        onClick={() =>
                          void setVisibility(connector, account.showOnProfile === false).catch(() =>
                            setNote({ tone: 'error', text: 'That change was not saved.' }),
                          )
                        }
                      >
                        {account.showOnProfile === false ? <EyeOff size={13} /> : <Eye size={13} />}
                      </button>
                    </TooltipTrigger>
                    <TooltipContent side="top" sideOffset={6}>
                      {account.showOnProfile === false ? 'Show on profile' : 'Hide from profile'}
                    </TooltipContent>
                  </Tooltip>
                  {account.reconnectRequired ? (
                    <button
                      type="button"
                      className="pc-btn-secondary"
                      disabled={working}
                      onClick={() => void run(async () => {
                        await connect(connector);
                        return `Reconnected to ${name}.`;
                      })}
                    >
                      Reconnect {name}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="pc-btn-ghost"
                    disabled={working}
                    onClick={() => void run(async () => {
                      await disconnect(connector);
                      return `${name} is no longer linked.`;
                    })}
                  >
                    {working ? <Loader2 size={13} className="pc-linked-spin" /> : null}
                    <span>Unlink</span>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="pc-btn-secondary"
                  disabled={working || !loaded}
                  onClick={() => void run(async () => {
                    const linked = await connect(connector);
                    return linked ? `Linked ${name} as ${linked.username}.` : `Linked ${name}.`;
                  })}
                >
                  {working ? <Loader2 size={13} className="pc-linked-spin" /> : null}
                  <span>{working ? 'Waiting…' : `Link ${name}`}</span>
                </button>
              )}
            </div>
          </div>
        );
      })}
      <div className="pc-linked-editor__note" role="status" aria-live="polite" data-tone={note?.tone}>
        {note?.text ?? ''}
      </div>
    </div>
  );
}
