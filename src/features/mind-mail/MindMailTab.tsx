import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowUpRight,
  Check,
  Copy,
  Loader2,
  Mail,
  PenSquare,
  RefreshCw,
  SlidersHorizontal,
} from 'lucide-react';
import type { AgentRoomTabComponentProps } from '@/features/registry/types';
import { useMailClientStore } from '@/stores/mailClientStore';
import { MindMailApiError, mindMailApi } from './api';
import { MindMailAllowlistSheet } from './MindMailAllowlistSheet';
import { MindMailClaimCard } from './MindMailClaimCard';
import { MindMailThreadView } from './MindMailThreadView';
import {
  buildPreviewMindMailState,
  formatMailRelativeTime,
  MIND_MAIL_DOMAIN,
  type MindMailAllowlistEntry,
  type MindMailbox,
  type MindMailCounts,
  type MindMailMessage,
  type MindMailThreadSummary,
  type MindMailView,
} from './types';
import './mind-mail.css';

const EMPTY_COUNTS: MindMailCounts = {
  inbox: 0,
  drafts: 0,
  quarantined: 0,
  sent: 0,
  pending_mac: 0,
};

function suggestClientLocalPart(name: string): string {
  const base = (name || 'companion')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 22);
  if (!base || base.length < 3 || base === 'luca') return `${base || 'mind'}-studio`;
  return base;
}

export default function MindMailTab({
  agentId,
  agentName,
  isPreview = false,
}: AgentRoomTabComponentProps) {
  const [loading, setLoading] = useState(!isPreview);
  const [mailbox, setMailbox] = useState<MindMailbox | null>(null);
  const [allowlist, setAllowlist] = useState<MindMailAllowlistEntry[]>([]);
  const [counts, setCounts] = useState<MindMailCounts>(EMPTY_COUNTS);
  const [suggestedLocal, setSuggestedLocal] = useState(() => suggestClientLocalPart(agentName));
  const [stewardEmail, setStewardEmail] = useState<string | null>(null);
  const [workerConfigured, setWorkerConfigured] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [view, setView] = useState<MindMailView>('inbox');
  const [threads, setThreads] = useState<MindMailThreadSummary[]>([]);
  const [threadsLoading, setThreadsLoading] = useState(false);
  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(null);
  const [selectedThread, setSelectedThread] = useState<MindMailThreadSummary | null>(null);
  const [messages, setMessages] = useState<MindMailMessage[]>([]);
  const [threadLoading, setThreadLoading] = useState(false);

  // Preview-mode local message cache
  const [previewMessagesMap, setPreviewMessagesMap] = useState<Record<string, MindMailMessage[]>>({});
  const [previewThreadsAll, setPreviewThreadsAll] = useState<MindMailThreadSummary[]>([]);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [composeOpen, setComposeOpen] = useState(false);
  const [composeTo, setComposeTo] = useState('');
  const [composeSubject, setComposeSubject] = useState('');
  const [composeBody, setComposeBody] = useState('');
  const [composeBusy, setComposeBusy] = useState(false);
  const [composeError, setComposeError] = useState<string | null>(null);
  const [copiedAddr, setCopiedAddr] = useState(false);
  const [bannerNote, setBannerNote] = useState<string | null>(null);
  const composeVoiceId = useId();

  // Sequence tokens to discard stale async responses on rapid tab/thread switches
  const mailboxSeqRef = useRef(0);
  const threadsSeqRef = useRef(0);
  const detailSeqRef = useRef(0);

  const loadLiveMailbox = useCallback(async (opts?: { silent?: boolean }) => {
    const seq = ++mailboxSeqRef.current;
    if (!opts?.silent) setLoading(true);
    setLoadError(null);
    try {
      const res = await mindMailApi.getMailbox(agentId, agentName);
      if (seq !== mailboxSeqRef.current) return;
      setMailbox(res.mailbox);
      setAllowlist(res.allowlist);
      setCounts(res.counts);
      setStewardEmail(res.steward_email);
      setWorkerConfigured(res.worker_configured);
      if (res.suggested_local_part) setSuggestedLocal(res.suggested_local_part);
    } catch (err) {
      if (seq !== mailboxSeqRef.current) return;
      if (!opts?.silent) {
        setLoadError(err instanceof Error ? err.message : 'Could not load Agent Mail right now.');
      }
    } finally {
      if (seq === mailboxSeqRef.current && !opts?.silent) setLoading(false);
    }
  }, [agentId, agentName]);

  const loadLiveThreads = useCallback(
    async (mailboxId: string, activeView: MindMailView, opts?: { silent?: boolean }) => {
      const seq = ++threadsSeqRef.current;
      if (!opts?.silent) setThreadsLoading(true);
      try {
        const res = await mindMailApi.listThreads(mailboxId, activeView);
        if (seq !== threadsSeqRef.current) return;
        setThreads(res.threads);
        setSelectedThreadId((prev) => {
          if (prev && res.threads.some((t) => t.id === prev)) return prev;
          return res.threads[0]?.id ?? null;
        });
      } catch (err) {
        if (seq !== threadsSeqRef.current) return;
        if (!opts?.silent) {
          setLoadError(err instanceof Error ? err.message : 'Could not load mail threads.');
        }
      } finally {
        if (seq === threadsSeqRef.current && !opts?.silent) setThreadsLoading(false);
      }
    },
    [],
  );

  const loadLiveThreadDetail = useCallback(async (threadId: string, opts?: { silent?: boolean }) => {
    const seq = ++detailSeqRef.current;
    if (!opts?.silent) setThreadLoading(true);
    try {
      const res = await mindMailApi.getThread(threadId);
      if (seq !== detailSeqRef.current) return;
      setSelectedThread(res.thread);
      setMessages(res.messages);
    } catch (err) {
      if (seq !== detailSeqRef.current) return;
      if (!opts?.silent) {
        setLoadError(err instanceof Error ? err.message : 'Could not open thread.');
      }
    } finally {
      if (seq === detailSeqRef.current && !opts?.silent) setThreadLoading(false);
    }
  }, []);

  // Initialize live or preview state when agent changes
  useEffect(() => {
    setSettingsOpen(false);
    setComposeOpen(false);
    setBannerNote(null);

    if (isPreview) {
      const preview = buildPreviewMindMailState(agentId, agentName);
      setMailbox(preview.mailbox);
      setAllowlist(preview.allowlist);
      setCounts(preview.counts);
      setPreviewThreadsAll(preview.threads);
      setPreviewMessagesMap(preview.messagesByThread);
      setWorkerConfigured(false);
      setLoading(false);
      setLoadError(null);
      return;
    }

    void loadLiveMailbox();
  }, [agentId, agentName, isPreview, loadLiveMailbox]);

  const mailboxId = mailbox?.id ?? null;

  // Filter preview threads or fetch live threads when mailboxId/view changes
  useEffect(() => {
    if (!mailboxId) {
      setThreads([]);
      setSelectedThreadId(null);
      setSelectedThread(null);
      setMessages([]);
      return;
    }

    if (isPreview) {
      const filtered = previewThreadsAll.filter((t) => {
        const msgs = previewMessagesMap[t.id] ?? [];
        if (view === 'drafts') return msgs.some((m) => m.status === 'draft' || m.status === 'approved');
        if (view === 'quarantined') return msgs.some((m) => m.status === 'quarantined');
        if (view === 'sent') return msgs.some((m) => m.direction === 'outbound' && m.status === 'sent');
        return msgs.some((m) => m.direction === 'inbound' && m.status === 'received');
      });
      setThreads(filtered);
      setSelectedThreadId((prev) =>
        prev && filtered.some((t) => t.id === prev) ? prev : filtered[0]?.id ?? null,
      );
      return;
    }

    void loadLiveThreads(mailboxId, view);
  }, [mailboxId, view, isPreview, previewThreadsAll, previewMessagesMap, loadLiveThreads]);

  // Load selected thread detail
  useEffect(() => {
    if (!selectedThreadId) {
      setSelectedThread(null);
      setMessages([]);
      return;
    }

    if (isPreview) {
      setSelectedThread(previewThreadsAll.find((t) => t.id === selectedThreadId) ?? null);
      setMessages(previewMessagesMap[selectedThreadId] ?? []);
      return;
    }

    void loadLiveThreadDetail(selectedThreadId);
  }, [selectedThreadId, isPreview, previewThreadsAll, previewMessagesMap, loadLiveThreadDetail]);

  // Quietly refresh live mail when the tab regains focus or every 20s while visible
  useEffect(() => {
    if (isPreview || !mailboxId) return;
    const refreshQuietly = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void loadLiveMailbox({ silent: true });
      void loadLiveThreads(mailboxId, view, { silent: true });
      if (selectedThreadId) {
        void loadLiveThreadDetail(selectedThreadId, { silent: true });
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') refreshQuietly();
    };
    const interval = window.setInterval(refreshQuietly, 20_000);
    window.addEventListener('focus', refreshQuietly);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', refreshQuietly);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [isPreview, mailboxId, view, selectedThreadId, loadLiveMailbox, loadLiveThreads, loadLiveThreadDetail]);

  const mailboxEmail = useMemo(
    () => (mailbox ? `${mailbox.local_part}@${mailbox.domain}` : ''),
    [mailbox],
  );

  const handleCopyAddress = () => {
    if (!mailboxEmail) return;
    void navigator.clipboard?.writeText(mailboxEmail).catch(() => undefined);
    setCopiedAddr(true);
    window.setTimeout(() => setCopiedAddr(false), 1800);
  };

  const handleClaim = async (localPart: string, displayName: string) => {
    if (isPreview) {
      const preview = buildPreviewMindMailState(agentId, displayName);
      setMailbox({ ...preview.mailbox, local_part: localPart, display_name: displayName });
      setAllowlist(preview.allowlist);
      setCounts(preview.counts);
      setPreviewThreadsAll(preview.threads);
      setPreviewMessagesMap(preview.messagesByThread);
      return;
    }
    const res = await mindMailApi.claimMailbox({ agentId, localPart, displayName });
    setMailbox(res.mailbox);
    setAllowlist(res.allowlist);
    setWorkerConfigured(res.worker_configured);
    setCounts(EMPTY_COUNTS);
    useMailClientStore.getState().bumpRefresh();
    setBannerNote(
      res.allowlist.length > 0
        ? `Claimed ${res.mailbox.local_part}@${res.mailbox.domain}. Your verified email was added to the allowlist.`
        : `Claimed ${res.mailbox.local_part}@${res.mailbox.domain}. Add your email under Privacy & senders to start receiving mail.`,
    );
  };

  const handleUpdateSettings = async (patch: {
    status?: 'active' | 'paused';
    inbound_policy?: MindMailbox['inbound_policy'];
    outbound_policy?: MindMailbox['outbound_policy'];
    auto_ingest_forwarded?: boolean;
    daily_send_cap?: number;
  }) => {
    if (!mailbox) return;
    if (isPreview) {
      setMailbox({ ...mailbox, ...patch });
      return;
    }
    const res = await mindMailApi.updateSettings({ mailboxId: mailbox.id, ...patch });
    setMailbox(res.mailbox);
  };

  const handleAddAllowlist = async (input: {
    entryType: MindMailAllowlistEntry['entry_type'];
    pattern: string;
    label?: string;
    trustLevel: MindMailAllowlistEntry['trust_level'];
    requireDmarcPass: boolean;
  }) => {
    if (!mailbox) return;
    if (isPreview) {
      setAllowlist((prev) => [
        ...prev,
        {
          id: `preview-allow-${Date.now()}`,
          mailbox_id: mailbox.id,
          user_id: 'preview-user',
          entry_type: input.entryType,
          pattern: input.pattern.toLowerCase(),
          label: input.label ?? null,
          trust_level: input.trustLevel,
          require_dmarc_pass: input.requireDmarcPass,
          created_at: new Date().toISOString(),
        },
      ]);
      return;
    }
    const res = await mindMailApi.addAllowlist({ mailboxId: mailbox.id, ...input });
    setAllowlist((prev) => [...prev, res.entry]);
  };

  const handleRemoveAllowlist = async (entryId: string) => {
    if (isPreview) {
      setAllowlist((prev) => prev.filter((e) => e.id !== entryId));
      return;
    }
    await mindMailApi.removeAllowlist(entryId);
    setAllowlist((prev) => prev.filter((e) => e.id !== entryId));
  };

  const handleReleaseMailbox = async () => {
    if (!mailbox) return;
    if (isPreview) {
      setMailbox(null);
      setSettingsOpen(false);
      return;
    }
    await mindMailApi.releaseMailbox(mailbox.id);
    setMailbox(null);
    setAllowlist([]);
    setThreads([]);
    setSelectedThread(null);
    setMessages([]);
    setSettingsOpen(false);
    useMailClientStore.getState().bumpRefresh();
  };

  const syncPreviewThreadFlags = (threadId: string, nextMsgs: MindMailMessage[]) => {
    const hasDraft = nextMsgs.some(
      (m) => m.direction === 'outbound' && (m.status === 'draft' || m.status === 'approved'),
    );
    const hasQuarantined = nextMsgs.some((m) => m.status === 'quarantined');
    const latest = nextMsgs[nextMsgs.length - 1];
    setPreviewThreadsAll((prev) =>
      prev.map((t) =>
        t.id === threadId
          ? {
              ...t,
              message_count: nextMsgs.length,
              has_pending_draft: hasDraft,
              has_quarantined: hasQuarantined,
              latest_status: latest?.status ?? null,
            }
          : t,
      ),
    );
  };

  const handleApproveSend = async (messageId: string, approvedVersionHash: string) => {
    if (isPreview && selectedThreadId) {
      const nextMsgs = (previewMessagesMap[selectedThreadId] ?? []).map((m) =>
        m.id === messageId
          ? { ...m, status: 'sent' as const, sent_at: new Date().toISOString() }
          : m,
      );
      setPreviewMessagesMap((prev) => ({ ...prev, [selectedThreadId]: nextMsgs }));
      syncPreviewThreadFlags(selectedThreadId, nextMsgs);
      setCounts((c) => ({ ...c, drafts: Math.max(0, c.drafts - 1), sent: c.sent + 1 }));
      setBannerNote('Preview draft marked sent (hash verified).');
      return;
    }
    try {
      const res = await mindMailApi.approveAndSendDraft(messageId, approvedVersionHash);
      if (res.message) {
        setMessages((prev) => prev.map((m) => (m.id === messageId ? res.message! : m)));
      }
      if (res.ok) {
        setBannerNote('Email approved and dispatched.');
        await loadLiveMailbox();
        if (mailbox) await loadLiveThreads(mailbox.id, view);
      } else if (res.error) {
        throw new Error(res.error);
      }
    } catch (err) {
      if (err instanceof MindMailApiError && err.code === 'mail_worker_not_configured') {
        const approvedMsg = err.payload?.message as MindMailMessage | undefined;
        if (approvedMsg && typeof approvedMsg.id === 'string') {
          setMessages((prev) => prev.map((m) => (m.id === messageId ? approvedMsg : m)));
        }
        setWorkerConfigured(false);
        setBannerNote(err.message);
        return;
      }
      throw err;
    }
  };

  const handleEditDraft = async (
    messageId: string,
    patch: { to: string[]; subject: string; textBody: string; approvedVersionHash?: string },
  ) => {
    if (isPreview && selectedThreadId) {
      const nextMsgs = (previewMessagesMap[selectedThreadId] ?? []).map((m) =>
        m.id === messageId
          ? { ...m, header_to: patch.to, subject: patch.subject, text_body: patch.textBody }
          : m,
      );
      setPreviewMessagesMap((prev) => ({ ...prev, [selectedThreadId]: nextMsgs }));
      syncPreviewThreadFlags(selectedThreadId, nextMsgs);
      return;
    }
    const res = await mindMailApi.editDraft({ messageId, ...patch });
    setMessages((prev) => prev.map((m) => (m.id === messageId ? res.draft : m)));
  };

  const handleRejectDraft = async (messageId: string) => {
    if (isPreview && selectedThreadId) {
      const nextMsgs = (previewMessagesMap[selectedThreadId] ?? []).filter((m) => m.id !== messageId);
      setPreviewMessagesMap((prev) => ({ ...prev, [selectedThreadId]: nextMsgs }));
      syncPreviewThreadFlags(selectedThreadId, nextMsgs);
      setCounts((c) => ({ ...c, drafts: Math.max(0, c.drafts - 1) }));
      return;
    }
    await mindMailApi.rejectDraft(messageId);
    setMessages((prev) => prev.filter((m) => m.id !== messageId));
    await loadLiveMailbox();
    if (mailbox) await loadLiveThreads(mailbox.id, view);
  };

  const handlePromoteQuarantined = async (messageId: string, trustSender: boolean) => {
    if (isPreview && selectedThreadId) {
      const nextMsgs = (previewMessagesMap[selectedThreadId] ?? []).map((m) =>
        m.id === messageId
          ? { ...m, status: 'received' as const, quarantine_reason: null }
          : m,
      );
      setPreviewMessagesMap((prev) => ({ ...prev, [selectedThreadId]: nextMsgs }));
      syncPreviewThreadFlags(selectedThreadId, nextMsgs);
      setCounts((c) => ({
        ...c,
        quarantined: Math.max(0, c.quarantined - 1),
        inbox: c.inbox + 1,
      }));
      return;
    }
    const res = await mindMailApi.promoteQuarantined(messageId, trustSender);
    setMessages((prev) => prev.map((m) => (m.id === messageId ? res.message : m)));
    await loadLiveMailbox();
    if (mailbox) await loadLiveThreads(mailbox.id, view);
  };

  const handleComposeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mailbox) return;
    const recipients = composeTo
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (recipients.length === 0 || !composeSubject.trim() || !composeBody.trim()) {
      setComposeError('Recipient, subject, and message body are required.');
      return;
    }

    setComposeBusy(true);
    setComposeError(null);
    try {
      if (isPreview) {
        const newThreadId = `preview-thread-${Date.now()}`;
        const nowIso = new Date().toISOString();
        const newThread: MindMailThreadSummary = {
          id: newThreadId,
          mailbox_id: mailbox.id,
          user_id: 'preview-user',
          agent_id: agentId,
          subject: composeSubject.trim(),
          normalized_subject: composeSubject.trim().toLowerCase(),
          root_message_id: null,
          participant_emails: [mailboxEmail, ...recipients],
          last_message_at: nowIso,
          message_count: 1,
          has_pending_draft: true,
          has_quarantined: false,
          is_archived: false,
          created_at: nowIso,
          updated_at: nowIso,
          preview: composeBody.trim().slice(0, 140),
          latest_sender: mailboxEmail,
          latest_status: 'draft',
        };
        const newDraft: MindMailMessage = {
          id: `preview-draft-${Date.now()}`,
          mailbox_id: mailbox.id,
          thread_id: newThreadId,
          user_id: 'preview-user',
          agent_id: agentId,
          direction: 'outbound',
          status: 'draft',
          envelope_from: mailboxEmail,
          envelope_to: recipients[0],
          header_from: mailboxEmail,
          header_from_name: mailbox.display_name,
          header_to: recipients,
          reply_to: null,
          subject: composeSubject.trim(),
          text_body: composeBody.trim(),
          html_body: null,
          rfc_message_id: null,
          in_reply_to: null,
          references_ids: [],
          auto_submitted: null,
          precedence: null,
          spf_status: 'none',
          dkim_status: 'none',
          dmarc_status: 'none',
          matched_trust_level: null,
          quarantine_reason: null,
          is_forwarded_capture: false,
          attachment_refs: [],
          untrusted_origin: false,
          hop_count: 0,
          approved_version_hash: 'e'.repeat(64),
          engram_ids: [],
          sensory_memory_ids: [],
          local_sync_status: 'none',
          delivery_metadata: {},
          error_message: null,
          approved_at: null,
          sent_at: null,
          received_at: null,
          created_at: nowIso,
          updated_at: nowIso,
        };
        setPreviewThreadsAll((prev) => [newThread, ...prev]);
        setPreviewMessagesMap((prev) => ({ ...prev, [newThreadId]: [newDraft] }));
        setCounts((c) => ({ ...c, drafts: c.drafts + 1 }));
        setView('drafts');
        setSelectedThreadId(newThreadId);
      } else {
        const res = await mindMailApi.composeDraft({
          mailboxId: mailbox.id,
          to: recipients,
          subject: composeSubject.trim(),
          textBody: composeBody.trim(),
        });
        setView('drafts');
        await loadLiveMailbox();
        await loadLiveThreads(mailbox.id, 'drafts');
        setSelectedThreadId(res.thread.id);
      }
      setComposeTo('');
      setComposeSubject('');
      setComposeBody('');
      setComposeOpen(false);
    } catch (err) {
      setComposeError(err instanceof Error ? err.message : 'Could not save draft.');
    } finally {
      setComposeBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="mind-mail" role="status" aria-label="Loading Agent Mail">
        <div className="mind-mail__empty">
          <Loader2 size={18} className="animate-spin" aria-hidden="true" />
          <span>Loading mailbox…</span>
        </div>
      </div>
    );
  }

  if (!mailbox) {
    return (
      <div className="mind-mail">
        {loadError ? (
          <div className="mind-mail__notice mind-mail__notice--error" role="alert">
            <span>{loadError}</span>
            <button
              type="button"
              className="mind-mail__btn mind-mail__btn--sm"
              onClick={() => void loadLiveMailbox()}
            >
              Retry
            </button>
          </div>
        ) : null}
        <MindMailClaimCard
          agentName={agentName}
          suggestedLocalPart={suggestedLocal}
          stewardEmail={stewardEmail}
          isPreview={isPreview}
          onClaim={handleClaim}
        />
      </div>
    );
  }

  return (
    <div className="mind-mail" data-testid="mind-mail-studio">
      <div className="mind-mail__bar">
        <div className="mind-mail__identity">
          <button
            type="button"
            className="mind-mail__addr-btn"
            onClick={handleCopyAddress}
            title="Copy mailbox address"
            data-testid="mind-mail-address-copy"
          >
            <Mail size={14} aria-hidden="true" />
            <span className="mind-mail__addr-text">{mailboxEmail}</span>
            {copiedAddr ? (
              <Check size={13} aria-hidden="true" />
            ) : (
              <Copy size={13} aria-hidden="true" />
            )}
          </button>

          <span className="mind-mail__status-pill">
            <span className="mind-mail__status-dot" data-state={mailbox.status} aria-hidden="true" />
            <span>{mailbox.status === 'active' ? 'Active' : 'Paused'}</span>
          </span>

          <span className="mind-mail__status-pill">
            {mailbox.outbound_policy === 'draft_only'
              ? 'Draft first'
              : mailbox.outbound_policy === 'steward_auto_others_draft'
                ? 'Auto for steward'
                : 'Calm autonomy'}
          </span>
        </div>

        <div className="mind-mail__bar-actions">
          {!isPreview ? (
            <Link
              to={`/mail?mailbox=${encodeURIComponent(mailbox.id)}`}
              className="mind-mail__btn mind-mail__btn--ghost mind-mail__btn--sm"
            >
              <span>Full Mail</span>
              <ArrowUpRight size={13} aria-hidden="true" />
            </Link>
          ) : null}
          {!isPreview ? (
            <button
              type="button"
              className="mind-mail__btn mind-mail__btn--ghost mind-mail__btn--sm"
              onClick={() => {
                void loadLiveMailbox();
                void loadLiveThreads(mailbox.id, view);
              }}
              aria-label="Refresh mailbox"
            >
              <RefreshCw size={14} aria-hidden="true" />
            </button>
          ) : null}
          <button
            type="button"
            className="mind-mail__btn mind-mail__btn--sm"
            onClick={() => {
              setComposeOpen((v) => !v);
              setSettingsOpen(false);
            }}
          >
            <PenSquare size={14} aria-hidden="true" />
            <span>Compose</span>
          </button>
          <button
            type="button"
            className="mind-mail__btn mind-mail__btn--sm"
            aria-expanded={settingsOpen}
            onClick={() => {
              setSettingsOpen((v) => !v);
              setComposeOpen(false);
            }}
          >
            <SlidersHorizontal size={14} aria-hidden="true" />
            <span>Privacy & senders</span>
          </button>
        </div>
      </div>

      {!workerConfigured ? (
        <div className="mind-mail__notice ch-consent" role="status">
          <span>
            Live SMTP delivery activates once <strong>{MIND_MAIL_DOMAIN}</strong> email routing &amp;
            sending are deployed on Cloudflare. Address claiming, drafts, and sender policies work now.
          </span>
        </div>
      ) : null}

      {bannerNote ? (
        <div className="mind-mail__notice ch-consent" role="status">
          <span>{bannerNote}</span>
          <button
            type="button"
            className="mind-mail__btn mind-mail__btn--ghost mind-mail__btn--sm"
            onClick={() => setBannerNote(null)}
          >
            Dismiss
          </button>
        </div>
      ) : null}

      {loadError ? (
        <div className="mind-mail__notice mind-mail__notice--error" role="alert">
          <span>{loadError}</span>
        </div>
      ) : null}

      {settingsOpen ? (
        <MindMailAllowlistSheet
          mailbox={mailbox}
          allowlist={allowlist}
          onClose={() => setSettingsOpen(false)}
          onUpdateSettings={handleUpdateSettings}
          onAddAllowlist={handleAddAllowlist}
          onRemoveAllowlist={handleRemoveAllowlist}
          onReleaseMailbox={handleReleaseMailbox}
        />
      ) : null}

      {composeOpen ? (
        <section className="mind-mail__stage" aria-label="Compose new draft">
          <h3 className="mind-mail__stage-title">New draft from {mailboxEmail}</h3>
          {composeError ? (
            <div className="mind-mail__notice mind-mail__notice--error" role="alert">
              <span>{composeError}</span>
            </div>
          ) : null}
          <form className="mind-mail__form" onSubmit={handleComposeSubmit}>
            <p id={composeVoiceId} className="mind-mail__voice ch-consent">
              <span className="mind-mail__voice-self">
                {mailbox.display_name || agentName} ({mailboxEmail})
              </span>
              <span className="mind-mail__voice-part">
                to {composeTo.trim() || 'recipient'}
              </span>
              <span className="mind-mail__voice-part">waits for your approval</span>
            </p>
            <div className="mind-mail__field">
              <label className="mind-mail__label" htmlFor="mind-mail-compose-to">To</label>
              <input
                id="mind-mail-compose-to"
                type="text"
                className="mind-mail__input"
                aria-describedby={composeVoiceId}
                value={composeTo}
                onChange={(e) => setComposeTo(e.target.value)}
                placeholder={`person@example.com or sol@${MIND_MAIL_DOMAIN}`}
                disabled={composeBusy}
              />
            </div>
            <div className="mind-mail__field">
              <label className="mind-mail__label" htmlFor="mind-mail-compose-subject">Subject</label>
              <input
                id="mind-mail-compose-subject"
                type="text"
                className="mind-mail__input"
                aria-describedby={composeVoiceId}
                value={composeSubject}
                onChange={(e) => setComposeSubject(e.target.value)}
                placeholder="Subject line"
                disabled={composeBusy}
              />
            </div>
            <div className="mind-mail__field">
              <label className="mind-mail__label" htmlFor="mind-mail-compose-body">Message</label>
              <textarea
                id="mind-mail-compose-body"
                className="mind-mail__textarea"
                aria-describedby={composeVoiceId}
                value={composeBody}
                onChange={(e) => setComposeBody(e.target.value)}
                placeholder="Write a message draft…"
                disabled={composeBusy}
              />
            </div>
            <div className="mind-mail__actions">
              <button
                type="submit"
                className="mind-mail__btn mind-mail__btn--primary mind-mail__btn--sm"
                disabled={composeBusy}
              >
                {composeBusy ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : null}
                <span>Save draft</span>
              </button>
              <button
                type="button"
                className="mind-mail__btn mind-mail__btn--ghost mind-mail__btn--sm"
                disabled={composeBusy}
                onClick={() => setComposeOpen(false)}
              >
                Cancel
              </button>
            </div>
          </form>
        </section>
      ) : null}

      <div className="mind-mail__views" role="group" aria-label="Mailbox views">
        {(
          [
            { id: 'inbox', label: 'Inbox', count: counts.inbox },
            { id: 'drafts', label: 'Drafts', count: counts.drafts },
            { id: 'quarantined', label: 'Quarantined', count: counts.quarantined },
            { id: 'sent', label: 'Sent', count: counts.sent },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            className="mind-mail__view-btn"
            aria-pressed={view === tab.id}
            onClick={() => setView(tab.id)}
            data-testid={`mind-mail-view-${tab.id}`}
          >
            <span>{tab.label}</span>
            <span className="mind-mail__view-count">{tab.count}</span>
          </button>
        ))}
      </div>

      {threadsLoading ? (
        <div className="mind-mail__empty" role="status">
          <Loader2 size={16} className="animate-spin" aria-hidden="true" />
          <span>Loading threads…</span>
        </div>
      ) : threads.length === 0 ? (
        <div className="mind-mail__empty" data-testid="mind-mail-empty">
          <Mail size={18} aria-hidden="true" />
          <span>
            {view === 'inbox'
              ? `Forward notes or receipts to ${mailboxEmail} (or ${mailbox.local_part}+save@${mailbox.domain}) to capture them into memory.`
              : view === 'drafts'
                ? 'No drafts awaiting your approval right now.'
                : view === 'quarantined'
                  ? 'No quarantined messages. Unverified or spoofed mail lands here safely.'
                  : 'No sent messages yet.'}
          </span>
        </div>
      ) : (
        <div className="mind-mail__workspace">
          <aside className="mind-mail__rail" role="listbox" aria-label="Email threads">
            {threads.map((t) => {
              const active = t.id === selectedThreadId;
              return (
                <button
                  key={t.id}
                  type="button"
                  role="option"
                  aria-selected={active}
                  className="mind-mail__thread-row"
                  onClick={() => setSelectedThreadId(t.id)}
                >
                  <div className="mind-mail__thread-top">
                    <span className="mind-mail__thread-sender">
                      {t.latest_sender || t.participant_emails[0] || mailboxEmail}
                    </span>
                    <span className="mind-mail__thread-time">
                      {formatMailRelativeTime(t.last_message_at)}
                    </span>
                  </div>
                  <span className="mind-mail__thread-subject">{t.subject}</span>
                  {t.preview ? <span className="mind-mail__thread-preview">{t.preview}</span> : null}
                  {t.has_pending_draft || t.has_quarantined ? (
                    <div className="mind-mail__thread-badges">
                      {t.has_pending_draft ? <span className="mind-mail__tag">Draft</span> : null}
                      {t.has_quarantined ? (
                        <span className="mind-mail__tag mind-mail__tag--alert">Quarantined</span>
                      ) : null}
                    </div>
                  ) : null}
                </button>
              );
            })}
          </aside>

          <div>
            {threadLoading ? (
              <div className="mind-mail__empty" role="status">
                <Loader2 size={16} className="animate-spin" aria-hidden="true" />
                <span>Opening conversation…</span>
              </div>
            ) : selectedThread ? (
              <MindMailThreadView
                thread={selectedThread}
                messages={messages}
                mailboxEmail={mailboxEmail}
                mailboxDisplayName={mailbox.display_name || agentName}
                onApproveSend={handleApproveSend}
                onEditDraft={handleEditDraft}
                onRejectDraft={handleRejectDraft}
                onPromoteQuarantined={handlePromoteQuarantined}
                onComposeReply={async (reply) => {
                  if (!mailbox || !selectedThread) return;
                  if (isPreview) {
                    const nowIso = new Date().toISOString();
                    const newDraft: MindMailMessage = {
                      id: `preview-reply-${Date.now()}`,
                      mailbox_id: mailbox.id,
                      thread_id: selectedThread.id,
                      user_id: 'preview-user',
                      agent_id: agentId,
                      direction: 'outbound',
                      status: 'draft',
                      envelope_from: mailboxEmail,
                      envelope_to: reply.to[0],
                      header_from: mailboxEmail,
                      header_from_name: mailbox.display_name,
                      header_to: reply.to,
                      reply_to: null,
                      subject: reply.subject,
                      text_body: reply.textBody,
                      html_body: null,
                      rfc_message_id: null,
                      in_reply_to: reply.inReplyTo,
                      references_ids: reply.referencesIds,
                      auto_submitted: null,
                      precedence: null,
                      spf_status: 'none',
                      dkim_status: 'none',
                      dmarc_status: 'none',
                      matched_trust_level: null,
                      quarantine_reason: null,
                      is_forwarded_capture: false,
                      attachment_refs: [],
                      untrusted_origin: false,
                      hop_count: 1,
                      approved_version_hash: 'd'.repeat(64),
                      engram_ids: [],
                      sensory_memory_ids: [],
                      local_sync_status: 'none',
                      delivery_metadata: {},
                      error_message: null,
                      approved_at: null,
                      sent_at: null,
                      received_at: null,
                      created_at: nowIso,
                      updated_at: nowIso,
                    };
                    const nextMsgs = [...(previewMessagesMap[selectedThread.id] ?? []), newDraft];
                    setPreviewMessagesMap((prev) => ({
                      ...prev,
                      [selectedThread.id]: nextMsgs,
                    }));
                    syncPreviewThreadFlags(selectedThread.id, nextMsgs);
                    setCounts((c) => ({ ...c, drafts: c.drafts + 1 }));
                    return;
                  }
                  const res = await mindMailApi.composeDraft({
                    mailboxId: mailbox.id,
                    threadId: selectedThread.id,
                    ...reply,
                  });
                  setMessages((prev) => [...prev, res.draft]);
                  await loadLiveMailbox();
                }}
              />
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}
