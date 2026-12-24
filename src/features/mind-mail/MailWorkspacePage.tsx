import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  Check,
  Copy,
  Download,
  Edit3,
  Inbox,
  Loader2,
  Mail,
  MailOpen,
  MessageSquare,
  Paperclip,
  PenSquare,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAuthStore } from '@/stores/authStore';
import { useAgentScopeStore } from '@/stores/agentScopeStore';
import { useMailClientStore } from '@/stores/mailClientStore';
import { queueChatPrefill } from '@/lib/imessageHub';
import { isSafeRasterImageMime, normalizeMimeType } from '@/lib/safeUrl';
import { useDialogFocus } from '@/hooks/useDialogFocus';
import { toast } from '@/hooks/use-toast';
import { mindMailApi } from './api';
import { MindMailAllowlistSheet } from './MindMailAllowlistSheet';
import { MindMailClaimCard } from './MindMailClaimCard';
import { MailComposeDrawer } from './MailComposeDrawer';
import { MailHtmlView } from './MailHtmlView';
import {
  formatBytesCompact,
  formatMailRelativeTime,
  MIND_MAIL_DOMAIN,
  resolveSafeReplyTarget,
  type MindMailAllowlistEntry,
  type MindMailbox,
  type MindMailMessage,
  type MindMailThreadSummary,
  type MindMailView,
} from './types';
import './mind-mail.css';
import './mail-client.css';

const VIEW_LABELS: Record<MindMailView, string> = {
  inbox: 'Inbox',
  drafts: 'Needs Approval',
  starred: 'Starred',
  quarantined: 'Quarantined',
  sent: 'Sent',
  archive: 'Archive',
};

function formatFullTimestamp(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function getSenderInitial(nameOrEmail: string): string {
  const cleaned = (nameOrEmail || '?').replace(/^[^a-zA-Z0-9]+/, '');
  return (cleaned[0] || '?').toUpperCase();
}

function base64ToBlob(base64: string, mimeType: string): Blob {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType || 'application/octet-stream' });
}

/**
 * Full-height, flagship three-pane desktop Mind Mail client (`/mail`).
 * Pairs cleanly with `MailRail` in the shell's context sidebar.
 */
export default function MailWorkspacePage() {
  const location = useLocation();
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const setActiveAgent = useAgentScopeStore((s) => s.setActiveAgent);

  const mailboxes = useMailClientStore((s) => s.mailboxes);
  const loadedMailboxes = useMailClientStore((s) => s.loaded);
  const setMailboxes = useMailClientStore((s) => s.setMailboxes);
  const bumpRefresh = useMailClientStore((s) => s.bumpRefresh);
  const composeOpen = useMailClientStore((s) => s.composeOpen);
  const composePreset = useMailClientStore((s) => s.composePreset);
  const openCompose = useMailClientStore((s) => s.openCompose);
  const closeCompose = useMailClientStore((s) => s.closeCompose);

  const params = useMemo(() => new URLSearchParams(location.search), [location.search]);
  const activeMailboxId = params.get('mailbox') || null;
  const claimAgentId = params.get('claim') || null;
  const claimAgentName = params.get('name') || claimAgentId || 'Luca';
  const requestedThreadId = params.get('thread') || null;
  const rawView = (params.get('view') || 'inbox').toLowerCase();
  const activeView: MindMailView =
    rawView === 'drafts' ||
    rawView === 'starred' ||
    rawView === 'quarantined' ||
    rawView === 'sent' ||
    rawView === 'archive'
      ? rawView
      : 'inbox';

  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [unreadOnly, setUnreadOnly] = useState(false);

  const [mailboxesError, setMailboxesError] = useState<string | null>(null);
  const [threads, setThreads] = useState<MindMailThreadSummary[]>([]);
  const [threadsLoading, setThreadsLoading] = useState(true);
  const [threadsError, setThreadsError] = useState<string | null>(null);

  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(requestedThreadId);
  const [selectedThread, setSelectedThread] = useState<MindMailThreadSummary | null>(null);
  const [messages, setMessages] = useState<MindMailMessage[]>([]);
  const [detailLoading, setDetailLoading] = useState(false);
  const [mobileShowReader, setMobileShowReader] = useState(Boolean(requestedThreadId));

  // Settings / Allowlist overlay for active mailbox
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [allowlist, setAllowlist] = useState<MindMailAllowlistEntry[]>([]);
  const [copiedAddr, setCopiedAddr] = useState(false);

  // Per-message interactive state
  const [busyId, setBusyId] = useState<string | null>(null);
  const [editingDraftId, setEditingDraftId] = useState<string | null>(null);
  const [editTo, setEditTo] = useState('');
  const [editSubject, setEditSubject] = useState('');
  const [editBody, setEditBody] = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const [securityOpenIds, setSecurityOpenIds] = useState<Record<string, boolean>>({});
  const [previewAttachment, setPreviewAttachment] = useState<{
    filename: string;
    mimeType: string;
    objectUrl: string;
    downloadUrl: string;
  } | null>(null);
  const [loadingAttKey, setLoadingAttKey] = useState<string | null>(null);

  // Bottom reply & AI draft dock
  const [replyMode, setReplyMode] = useState<'ai' | 'manual'>('ai');
  const [aiInstruction, setAiInstruction] = useState('');
  const [aiDrafting, setAiDrafting] = useState(false);
  const [replyBody, setReplyBody] = useState('');
  const [replyBusy, setReplyBusy] = useState(false);
  const pendingReplyDraftRef = useRef<{
    threadId: string;
    mailboxId: string;
    draft: MindMailMessage;
    target: string;
    subject: string;
    body: string;
  } | null>(null);

  const searchRef = useRef<HTMLInputElement>(null);
  const previewModalRef = useRef<HTMLDivElement>(null);
  const threadsSeqRef = useRef(0);
  const detailSeqRef = useRef(0);

  useDialogFocus({
    active: Boolean(previewAttachment),
    containerRef: previewModalRef,
    onEscape: () => setPreviewAttachment(null),
  });

  // Revoke object URLs when closing image preview
  useEffect(() => {
    return () => {
      if (typeof URL.revokeObjectURL !== 'function') return;
      if (previewAttachment?.objectUrl) {
        URL.revokeObjectURL(previewAttachment.objectUrl);
      }
      if (previewAttachment?.downloadUrl) {
        URL.revokeObjectURL(previewAttachment.downloadUrl);
      }
    };
  }, [previewAttachment]);

  // Debounce search query
  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedSearch(searchInput.trim()), 220);
    return () => window.clearTimeout(t);
  }, [searchInput]);

  const loadMailboxes = useCallback(async () => {
    if (!user?.id) return;
    setMailboxesError(null);
    try {
      const res = await mindMailApi.listMailboxes();
      setMailboxes(Array.isArray(res.mailboxes) ? res.mailboxes : [], res.worker_configured);
    } catch (err) {
      setMailboxesError(err instanceof Error ? err.message : 'Could not load mailboxes.');
    }
  }, [user?.id, setMailboxes]);

  const loadThreads = useCallback(
    async (opts?: { silent?: boolean }) => {
      if (!user?.id) return;
      const seq = ++threadsSeqRef.current;
      if (!opts?.silent) setThreadsLoading(true);
      setThreadsError(null);
      try {
        const res = await mindMailApi.listAllThreads({
          mailboxId: activeMailboxId,
          view: activeView,
          search: debouncedSearch,
          unreadOnly,
        });
        if (seq !== threadsSeqRef.current) return;
        setThreads(res.threads);
        setSelectedThreadId((prev) => {
          if (requestedThreadId && res.threads.some((t) => t.id === requestedThreadId)) {
            return requestedThreadId;
          }
          if (prev && res.threads.some((t) => t.id === prev)) return prev;
          return res.threads[0]?.id ?? null;
        });
      } catch (err) {
        if (seq !== threadsSeqRef.current) return;
        if (!opts?.silent) {
          setThreadsError(err instanceof Error ? err.message : 'Could not load mail threads.');
        }
      } finally {
        if (seq === threadsSeqRef.current && !opts?.silent) setThreadsLoading(false);
      }
    },
    [user?.id, activeMailboxId, activeView, debouncedSearch, unreadOnly, requestedThreadId],
  );

  const loadThreadDetail = useCallback(
    async (threadId: string, opts?: { silent?: boolean }) => {
      const seq = ++detailSeqRef.current;
      if (!opts?.silent) setDetailLoading(true);
      try {
        const res = await mindMailApi.getThread(threadId);
        if (seq !== detailSeqRef.current) return;
        setSelectedThread(res.thread);
        setMessages(res.messages);
        // Auto-mark thread read when opened
        if (res.thread.is_read === false) {
          setThreads((prev) =>
            prev.map((t) => (t.id === threadId ? { ...t, is_read: true } : t)),
          );
          void mindMailApi
            .setThreadFlags({ threadId, isRead: true })
            .then(() => loadMailboxes())
            .catch(() => undefined);
        }
      } catch {
        if (seq !== detailSeqRef.current) return;
      } finally {
        if (seq === detailSeqRef.current && !opts?.silent) setDetailLoading(false);
      }
    },
    [loadMailboxes],
  );

  useEffect(() => {
    void loadMailboxes();
  }, [loadMailboxes]);

  useEffect(() => {
    if (claimAgentId) return;
    void loadThreads();
  }, [claimAgentId, loadThreads]);

  useEffect(() => {
    if (requestedThreadId) {
      setSelectedThreadId(requestedThreadId);
      setMobileShowReader(true);
    }
  }, [requestedThreadId]);

  useEffect(() => {
    pendingReplyDraftRef.current = null;
    if (!selectedThreadId || claimAgentId) {
      setSelectedThread(null);
      setMessages([]);
      return;
    }
    setEditingDraftId(null);
    setEditError(null);
    void loadThreadDetail(selectedThreadId);
  }, [selectedThreadId, claimAgentId, loadThreadDetail]);

  // Live Supabase Realtime subscription for instant mail updates + quiet focus refresh
  useEffect(() => {
    if (!user?.id) return;
    const refreshAll = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void loadMailboxes();
      void loadThreads({ silent: true });
      if (selectedThreadId) {
        void loadThreadDetail(selectedThreadId, { silent: true });
      }
    };

    const channel = supabase
      .channel(`mind-mail-live-${user.id}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'mind_mail_threads', filter: `user_id=eq.${user.id}` },
        () => refreshAll(),
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'mind_mail_messages', filter: `user_id=eq.${user.id}` },
        () => refreshAll(),
      )
      .subscribe();

    const onVisibility = () => {
      if (document.visibilityState === 'visible') refreshAll();
    };
    window.addEventListener('focus', refreshAll);
    document.addEventListener('visibilitychange', onVisibility);
    const timer = window.setInterval(refreshAll, 25_000);

    return () => {
      void supabase.removeChannel(channel);
      window.removeEventListener('focus', refreshAll);
      document.removeEventListener('visibilitychange', onVisibility);
      window.clearInterval(timer);
    };
  }, [user?.id, selectedThreadId, loadMailboxes, loadThreads, loadThreadDetail]);

  const activeMailbox: MindMailbox | null = useMemo(() => {
    if (activeMailboxId) {
      return mailboxes.find((m) => m.id === activeMailboxId) ?? null;
    }
    if (selectedThread) {
      return mailboxes.find((m) => m.id === selectedThread.mailbox_id) ?? mailboxes[0] ?? null;
    }
    return mailboxes[0] ?? null;
  }, [activeMailboxId, selectedThread, mailboxes]);

  // Load allowlist whenever Privacy & Senders sheet opens
  useEffect(() => {
    if (!settingsOpen || !activeMailbox) return;
    let cancelled = false;
    void mindMailApi
      .getMailbox(activeMailbox.agent_id, activeMailbox.display_name)
      .then((res) => {
        if (!cancelled) setAllowlist(res.allowlist);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [settingsOpen, activeMailbox]);

  const activeMailboxEmail = activeMailbox
    ? `${activeMailbox.local_part}@${activeMailbox.domain}`
    : '';

  const latestInbound = useMemo(
    () => [...messages].reverse().find((m) => m.direction === 'inbound') ?? null,
    [messages],
  );

  const replyTarget = useMemo(
    () =>
      selectedThread
        ? resolveSafeReplyTarget(latestInbound, selectedThread.participant_emails, activeMailboxEmail)
        : null,
    [selectedThread, latestInbound, activeMailboxEmail],
  );

  const handleToggleFlag = useCallback(
    async (
      thread: MindMailThreadSummary,
      patch: { isRead?: boolean; isStarred?: boolean; isArchived?: boolean },
    ) => {
      setThreads((prev) => {
        if (patch.isArchived === true && activeView !== 'archive') {
          return prev.filter((t) => t.id !== thread.id);
        }
        if (patch.isArchived === false && activeView === 'archive') {
          return prev.filter((t) => t.id !== thread.id);
        }
        return prev.map((t) =>
          t.id === thread.id
            ? {
                ...t,
                ...(patch.isRead !== undefined ? { is_read: patch.isRead } : {}),
                ...(patch.isStarred !== undefined ? { is_starred: patch.isStarred } : {}),
                ...(patch.isArchived !== undefined ? { is_archived: patch.isArchived } : {}),
              }
            : t,
        );
      });
      if (selectedThread?.id === thread.id) {
        setSelectedThread((prev) =>
          prev
            ? {
                ...prev,
                ...(patch.isRead !== undefined ? { is_read: patch.isRead } : {}),
                ...(patch.isStarred !== undefined ? { is_starred: patch.isStarred } : {}),
                ...(patch.isArchived !== undefined ? { is_archived: patch.isArchived } : {}),
              }
            : null,
        );
      }

      try {
        await mindMailApi.setThreadFlags({ threadId: thread.id, ...patch });
        void loadMailboxes();
        if (patch.isArchived !== undefined) {
          toast({
            title: patch.isArchived ? 'Archived' : 'Moved to Inbox',
          });
        }
      } catch (err) {
        toast({
          title: 'Could not update thread',
          description: err instanceof Error ? err.message : 'Please try again.',
          variant: 'destructive',
        });
        void loadThreads({ silent: true });
      }
    },
    [activeView, selectedThread?.id, loadMailboxes, loadThreads],
  );

  // Keyboard shortcuts (Superhuman / Apple Mail feel)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (inInput) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === '/') {
        e.preventDefault();
        searchRef.current?.focus();
        return;
      }
      if (e.key === 'c' && mailboxes.length > 0) {
        e.preventDefault();
        openCompose(activeMailbox ? { mailboxId: activeMailbox.id } : undefined);
        return;
      }
      if ((e.key === 'j' || e.key === 'ArrowDown') && threads.length > 0) {
        e.preventDefault();
        const idx = threads.findIndex((t) => t.id === selectedThreadId);
        const next = threads[Math.min(threads.length - 1, idx + 1)] ?? threads[0];
        if (next) setSelectedThreadId(next.id);
        return;
      }
      if ((e.key === 'k' || e.key === 'ArrowUp') && threads.length > 0) {
        e.preventDefault();
        const idx = threads.findIndex((t) => t.id === selectedThreadId);
        const prev = threads[Math.max(0, idx - 1)] ?? threads[0];
        if (prev) setSelectedThreadId(prev.id);
        return;
      }
      if (e.key === 'e' && selectedThread) {
        e.preventDefault();
        void handleToggleFlag(selectedThread, { isArchived: !selectedThread.is_archived });
        return;
      }
      if (e.key === 's' && selectedThread) {
        e.preventDefault();
        void handleToggleFlag(selectedThread, { isStarred: !selectedThread.is_starred });
        return;
      }
      if (e.key === 'u' && selectedThread) {
        e.preventDefault();
        void handleToggleFlag(selectedThread, { isRead: selectedThread.is_read === false });
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mailboxes.length, activeMailbox, threads, selectedThreadId, selectedThread, openCompose, handleToggleFlag]);

  const handleCopyAddress = () => {
    if (!activeMailboxEmail) return;
    void navigator.clipboard?.writeText(activeMailboxEmail).catch(() => undefined);
    setCopiedAddr(true);
    window.setTimeout(() => setCopiedAddr(false), 1800);
  };

  const handleClaim = async (localPart: string, displayName: string) => {
    const targetAgentId = claimAgentId || 'luca';
    const res = await mindMailApi.claimMailbox({
      agentId: targetAgentId,
      localPart,
      displayName,
    });
    await loadMailboxes();
    bumpRefresh();
    toast({
      title: `Claimed ${res.mailbox.local_part}@${res.mailbox.domain}`,
      description: 'Your verified email was added to their trusted senders list.',
    });
    navigate(`/mail?mailbox=${encodeURIComponent(res.mailbox.id)}`, { replace: true });
  };

  const handleApproveSend = async (msg: MindMailMessage) => {
    if (!msg.approved_version_hash) return;
    setBusyId(msg.id);
    try {
      const res = await mindMailApi.approveAndSendDraft(msg.id, msg.approved_version_hash);
      if (!res.ok) throw new Error(res.error || 'Could not send email.');
      setMessages((prev) =>
        prev.map((m) => (m.id === msg.id ? (res.message ?? { ...m, status: 'sent' }) : m)),
      );
      toast({
        title: 'Email sent',
        description: `Delivered to ${msg.header_to.join(', ')}`,
      });
      void loadMailboxes();
      void loadThreads({ silent: true });
    } catch (err) {
      toast({
        title: 'Could not send email',
        description: err instanceof Error ? err.message : 'Please try again.',
        variant: 'destructive',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveDraftEdit = async (msg: MindMailMessage) => {
    const recipients = editTo
      .split(/[,\n;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const cleanSubject = editSubject.trim();
    const cleanBody = editBody.trim();
    if (recipients.length === 0) {
      setEditError('Enter at least one recipient email address.');
      return;
    }
    if (!cleanSubject) {
      setEditError('Subject cannot be empty.');
      return;
    }
    if (!cleanBody) {
      setEditError('Message body cannot be empty.');
      return;
    }
    setEditError(null);
    setBusyId(msg.id);
    try {
      const res = await mindMailApi.editDraft({
        messageId: msg.id,
        to: recipients,
        subject: cleanSubject,
        textBody: cleanBody,
        approvedVersionHash: msg.approved_version_hash ?? undefined,
      });
      setMessages((prev) => prev.map((m) => (m.id === msg.id ? res.draft : m)));
      setEditingDraftId(null);
      toast({ title: 'Draft updated' });
    } catch (err) {
      toast({
        title: 'Could not save draft changes',
        description: err instanceof Error ? err.message : 'Please try again.',
        variant: 'destructive',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleDiscardDraft = async (msg: MindMailMessage) => {
    setBusyId(msg.id);
    try {
      const res = await mindMailApi.rejectDraft(msg.id);
      setMessages((prev) => prev.map((m) => (m.id === msg.id ? res.message : m)));
      void loadMailboxes();
      void loadThreads({ silent: true });
    } catch (err) {
      toast({
        title: 'Could not discard draft',
        description: err instanceof Error ? err.message : 'Please try again.',
        variant: 'destructive',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handlePromoteQuarantined = async (msg: MindMailMessage, trustSender: boolean) => {
    setBusyId(msg.id);
    try {
      const res = await mindMailApi.promoteQuarantined(msg.id, trustSender);
      setMessages((prev) => prev.map((m) => (m.id === msg.id ? res.message : m)));
      void loadMailboxes();
      void loadThreads({ silent: true });
      toast({
        title: trustSender ? 'Sender trusted and moved to Inbox' : 'Moved to Inbox',
      });
    } catch (err) {
      toast({
        title: 'Could not move message',
        description: err instanceof Error ? err.message : 'Please try again.',
        variant: 'destructive',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleAiDraftInThread = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedThread || !activeMailbox) return;
    setAiDrafting(true);
    try {
      const res = await mindMailApi.aiDraftReply({
        mailboxId: selectedThread.mailbox_id,
        threadId: selectedThread.id,
        instruction: aiInstruction.trim() || undefined,
      });
      if (res.draft) {
        setMessages((prev) => [...prev, res.draft!]);
        setAiInstruction('');
        void loadMailboxes();
        void loadThreads({ silent: true });
        toast({ title: `${activeMailbox.display_name} drafted a reply` });
      }
    } catch (err) {
      toast({
        title: 'Could not draft reply',
        description: err instanceof Error ? err.message : 'Please try again.',
        variant: 'destructive',
      });
    } finally {
      setAiDrafting(false);
    }
  };

  const handleManualReply = async (sendImmediately: boolean) => {
    if (!selectedThread || !activeMailbox || !replyBody.trim()) return;
    const target = replyTarget;
    if (!target) {
      toast({ title: 'No reply address found for this thread', variant: 'destructive' });
      return;
    }
    setReplyBusy(true);
    const cleanBody = replyBody.trim();
    const subject = /^re\s*:/i.test(selectedThread.subject)
      ? selectedThread.subject
      : `Re: ${selectedThread.subject}`;
    const upsertMessage = (nextMsg: MindMailMessage) => {
      setMessages((prev) =>
        prev.some((m) => m.id === nextMsg.id)
          ? prev.map((m) => (m.id === nextMsg.id ? nextMsg : m))
          : [...prev, nextMsg],
      );
    };
    try {
      let draft: MindMailMessage;
      const existing = pendingReplyDraftRef.current;

      if (
        existing &&
        existing.threadId === selectedThread.id &&
        existing.mailboxId === selectedThread.mailbox_id
      ) {
        if (existing.body !== cleanBody || existing.target !== target || existing.subject !== subject) {
          const edited = await mindMailApi.editDraft({
            messageId: existing.draft.id,
            to: [target],
            subject,
            textBody: cleanBody,
            approvedVersionHash: existing.draft.approved_version_hash ?? undefined,
          });
          draft = edited.draft;
          pendingReplyDraftRef.current = {
            ...existing,
            draft,
            target,
            subject,
            body: cleanBody,
          };
          upsertMessage(draft);
        } else {
          draft = existing.draft;
        }
      } else {
        const refs = Array.from(
          new Set([
            ...(latestInbound?.references_ids ?? []),
            ...(latestInbound?.rfc_message_id ? [latestInbound.rfc_message_id] : []),
          ]),
        );
        const created = await mindMailApi.composeDraft({
          mailboxId: selectedThread.mailbox_id,
          threadId: selectedThread.id,
          to: [target],
          subject,
          textBody: cleanBody,
          inReplyTo: latestInbound?.rfc_message_id ?? null,
          referencesIds: refs,
        });
        draft = created.draft;
        pendingReplyDraftRef.current = {
          threadId: selectedThread.id,
          mailboxId: selectedThread.mailbox_id,
          draft,
          target,
          subject,
          body: cleanBody,
        };
        upsertMessage(draft);
      }

      if (sendImmediately && draft.approved_version_hash) {
        const sent = await mindMailApi.approveAndSendDraft(
          draft.id,
          draft.approved_version_hash,
        );
        if (!sent.ok) throw new Error(sent.error || 'Saved draft, but send failed.');
        pendingReplyDraftRef.current = null;
        upsertMessage(sent.message ?? { ...draft, status: 'sent' });
        toast({ title: 'Reply sent' });
      } else {
        pendingReplyDraftRef.current = null;
        toast({ title: 'Reply draft saved' });
      }
      setReplyBody('');
      void loadMailboxes();
      void loadThreads({ silent: true });
    } catch (err) {
      toast({
        title: 'Could not save reply',
        description: err instanceof Error ? err.message : 'Please try again.',
        variant: 'destructive',
      });
    } finally {
      setReplyBusy(false);
    }
  };

  const handleOpenAttachment = async (messageId: string, r2Key: string, filename: string) => {
    setLoadingAttKey(r2Key);
    try {
      const res = await mindMailApi.getAttachment(messageId, r2Key);
      const safeFilename = res.filename || filename;
      if (isSafeRasterImageMime(res.mime_type)) {
        const normalizedMime = normalizeMimeType(res.mime_type);
        const previewBlob = base64ToBlob(res.base64, normalizedMime);
        const downloadBlob = base64ToBlob(res.base64, 'application/octet-stream');
        const objectUrl = URL.createObjectURL(previewBlob);
        const downloadUrl = URL.createObjectURL(downloadBlob);
        setPreviewAttachment({
          filename: safeFilename,
          mimeType: normalizedMime,
          objectUrl,
          downloadUrl,
        });
      } else {
        // Never mint an active same-origin Blob (e.g. image/svg+xml or text/html) for downloads.
        const blob = base64ToBlob(res.base64, 'application/octet-stream');
        const objectUrl = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = objectUrl;
        a.download = safeFilename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.setTimeout(() => {
          if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
            URL.revokeObjectURL(objectUrl);
          }
        }, 1_500);
      }
    } catch (err) {
      toast({
        title: 'Could not download attachment',
        description: err instanceof Error ? err.message : 'Please try again.',
        variant: 'destructive',
      });
    } finally {
      setLoadingAttKey(null);
    }
  };

  const handleDiscussInChat = () => {
    if (!selectedThread || !activeMailbox) return;
    setActiveAgent(activeMailbox.agent_id);
    const seed = `Let's look at the email "${selectedThread.subject}" in your mailbox (${activeMailboxEmail}) — can you pull it up and help me decide how to handle it?`;
    queueChatPrefill(seed);
    navigate('/chat');
  };

  if (mailboxesError && mailboxes.length === 0 && !claimAgentId) {
    return (
      <div className="mail-app-claim-wrap" data-testid="mail-workspace-error">
        <div className="mail-list-pane__empty" role="alert">
          <strong>Could not load Agent Mail</strong>
          <span>{mailboxesError}</span>
          <button
            type="button"
            className="mind-mail__btn mind-mail__btn--primary mind-mail__btn--sm"
            onClick={() => {
              void loadMailboxes();
              void loadThreads();
            }}
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  // Show claim screen when user clicked "Claim" in rail OR has zero claimed mailboxes
  const showingClaim = Boolean(claimAgentId) || (loadedMailboxes && !mailboxesError && mailboxes.length === 0);

  if (showingClaim) {
    const suggested = (claimAgentName || 'mind')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 22);
    const safeSuggested = !suggested || suggested.length < 3 || suggested === 'luca'
      ? `${suggested || 'mind'}-studio`
      : suggested;

    return (
      <div className="mail-app-claim-wrap" data-testid="mail-workspace-claim">
        <MindMailClaimCard
          agentName={claimAgentName}
          suggestedLocalPart={safeSuggested}
          stewardEmail={user?.email ?? null}
          onClaim={handleClaim}
        />
      </div>
    );
  }

  const folderHeading = activeMailboxId && activeMailbox
    ? `${activeMailbox.display_name} · ${VIEW_LABELS[activeView]}`
    : activeView === 'inbox'
      ? 'All Inboxes'
      : VIEW_LABELS[activeView];

  return (
    <div
      className="mail-app"
      data-mobile-reader={mobileShowReader ? 'true' : undefined}
      data-testid="mail-workspace"
    >
      {/* ── Middle Column: Searchable Thread List ──────────────────────── */}
      <section className="mail-list-pane" aria-label="Email threads">
        <header className="mail-list-pane__head">
          <div className="mail-list-pane__title-row">
            <h1 className="mail-list-pane__title">{folderHeading}</h1>
            <div className="mail-list-pane__head-actions">
              <button
                type="button"
                className="mail-icon-btn"
                title="Refresh"
                aria-label="Refresh mail"
                onClick={() => {
                  void loadMailboxes();
                  void loadThreads();
                }}
              >
                <RefreshCw size={14} aria-hidden="true" />
              </button>
              {activeMailbox ? (
                <button
                  type="button"
                  className="mail-icon-btn"
                  title="Mailbox settings & trusted senders"
                  aria-label="Mailbox settings"
                  aria-expanded={settingsOpen}
                  onClick={() => setSettingsOpen((v) => !v)}
                >
                  <SlidersHorizontal size={14} aria-hidden="true" />
                </button>
              ) : null}
              <button
                type="button"
                className="mail-icon-btn mail-list-pane__mobile-compose"
                title="Compose"
                aria-label="Compose new email"
                onClick={() => openCompose(activeMailbox ? { mailboxId: activeMailbox.id } : undefined)}
              >
                <PenSquare size={14} aria-hidden="true" />
              </button>
            </div>
          </div>

          {activeMailboxId && activeMailboxEmail ? (
            <button
              type="button"
              className="mail-list-pane__addr-copy"
              onClick={handleCopyAddress}
              title="Copy address"
            >
              <span>{activeMailboxEmail}</span>
              {copiedAddr ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
            </button>
          ) : null}

          <div className="mail-search-box">
            <Search size={14} className="mail-search-box__icon" aria-hidden="true" />
            <input
              ref={searchRef}
              type="search"
              className="mail-search-box__input"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search mail…"
              aria-label="Search mail"
            />
            {searchInput ? (
              <button
                type="button"
                className="mail-search-box__clear"
                aria-label="Clear search"
                onClick={() => setSearchInput('')}
              >
                <X size={12} aria-hidden="true" />
              </button>
            ) : (
              <kbd className="mail-search-box__kbd">/</kbd>
            )}
          </div>

          <div className="mail-filter-bar">
            <button
              type="button"
              className="mail-filter-pill"
              aria-pressed={!unreadOnly}
              onClick={() => setUnreadOnly(false)}
            >
              All
            </button>
            <button
              type="button"
              className="mail-filter-pill"
              aria-pressed={unreadOnly}
              onClick={() => setUnreadOnly(true)}
            >
              Unread
            </button>
            <span className="mail-filter-bar__count">
              {threads.length} {threads.length === 1 ? 'thread' : 'threads'}
            </span>
          </div>
        </header>

        {mailboxesError ? (
          <div className="mind-mail__notice mind-mail__notice--error" role="alert" style={{ margin: '8px 8px 0' }}>
            <span>{mailboxesError}</span>
            <button
              type="button"
              className="mind-mail__btn mind-mail__btn--sm"
              onClick={() => void loadMailboxes()}
            >
              Retry
            </button>
          </div>
        ) : null}

        <div className="mail-list-pane__scroll" role="list" aria-label="Conversations">
          {threadsLoading ? (
            <div className="mail-list-pane__empty" role="status">
              <Loader2 size={16} className="animate-spin" aria-hidden="true" />
              <span>Loading mail…</span>
            </div>
          ) : threadsError ? (
            <div className="mail-list-pane__empty" role="alert">
              <span>{threadsError}</span>
              <button
                type="button"
                className="mind-mail__btn mind-mail__btn--sm"
                onClick={() => void loadThreads()}
              >
                Retry
              </button>
            </div>
          ) : threads.length === 0 ? (
            <div className="mail-list-pane__empty" data-testid="mail-list-empty">
              <Inbox size={20} strokeWidth={1.5} aria-hidden="true" />
              <strong>
                {debouncedSearch
                  ? 'No matching emails'
                  : activeView === 'drafts'
                    ? 'Nothing waiting for approval'
                    : activeView === 'starred'
                      ? 'No starred threads'
                      : activeView === 'quarantined'
                        ? 'Quarantine is clear'
                        : activeView === 'archive'
                          ? 'Archive is empty'
                          : 'Your inbox is quiet'}
              </strong>
              <span>
                {activeMailboxEmail
                  ? `Send or forward mail to ${activeMailboxEmail} to see it arrive live here.`
                  : 'Emails sent to your minds’ @mnemos.world addresses appear here in real time.'}
              </span>
            </div>
          ) : (
            threads.map((t) => {
              const selected = t.id === selectedThreadId;
              const unread = t.is_read === false;
              const starred = t.is_starred === true;
              return (
                <div
                  key={t.id}
                  role="listitem"
                  className="mail-thread-row"
                  data-selected={selected ? 'true' : undefined}
                  data-unread={unread ? 'true' : undefined}
                >
                  <button
                    type="button"
                    aria-pressed={selected}
                    className="mail-thread-row__trigger"
                    onClick={() => {
                      setSelectedThreadId(t.id);
                      setMobileShowReader(true);
                    }}
                  >
                    <span className="mail-thread-row__dot-slot" aria-hidden="true">
                      {unread ? <span className="mail-thread-row__unread-dot" /> : null}
                    </span>

                    <div className="mail-thread-row__body">
                      <div className="mail-thread-row__top">
                        <span className="mail-thread-row__sender">
                          {t.latest_sender || t.participant_emails[0] || t.mailbox_email || 'Unknown'}
                        </span>
                        <span className="mail-thread-row__time">
                          {formatMailRelativeTime(t.last_message_at)}
                        </span>
                      </div>

                      <div className="mail-thread-row__subject-row">
                        <span className="mail-thread-row__subject">{t.subject}</span>
                        {(t.attachments_count ?? 0) > 0 ? (
                          <Paperclip size={12} className="mail-thread-row__clip" aria-label="Has attachment" />
                        ) : null}
                      </div>

                      {t.preview ? (
                        <div className="mail-thread-row__preview">{t.preview}</div>
                      ) : null}

                      <div className="mail-thread-row__tags">
                        {!activeMailboxId && t.mailbox_display_name ? (
                          <span className="mail-thread-row__mind-pill">{t.mailbox_display_name}</span>
                        ) : null}
                        {t.has_pending_draft ? (
                          <span className="mail-thread-row__tag mail-thread-row__tag--draft">Draft ready</span>
                        ) : null}
                        {t.has_quarantined ? (
                          <span className="mail-thread-row__tag mail-thread-row__tag--alert">Quarantined</span>
                        ) : null}
                        {starred ? (
                          <Star size={11} className="mail-thread-row__star-inline" fill="currentColor" aria-label="Starred" />
                        ) : null}
                      </div>
                    </div>
                  </button>

                  {/* Quick hover / focus-within actions */}
                  <div className="mail-thread-row__hover-actions">
                    <button
                      type="button"
                      className="mail-row-action"
                      title={starred ? 'Unstar (S)' : 'Star (S)'}
                      aria-label={starred ? 'Unstar thread' : 'Star thread'}
                      onClick={() => void handleToggleFlag(t, { isStarred: !starred })}
                    >
                      <Star size={13} fill={starred ? 'currentColor' : 'none'} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className="mail-row-action"
                      title={unread ? 'Mark read (U)' : 'Mark unread (U)'}
                      aria-label={unread ? 'Mark as read' : 'Mark as unread'}
                      onClick={() => void handleToggleFlag(t, { isRead: unread })}
                    >
                      {unread ? <MailOpen size={13} aria-hidden="true" /> : <Mail size={13} aria-hidden="true" />}
                    </button>
                    <button
                      type="button"
                      className="mail-row-action"
                      title={t.is_archived ? 'Move to Inbox (E)' : 'Archive (E)'}
                      aria-label={t.is_archived ? 'Move to Inbox' : 'Archive thread'}
                      onClick={() => void handleToggleFlag(t, { isArchived: !t.is_archived })}
                    >
                      {t.is_archived ? <ArchiveRestore size={13} aria-hidden="true" /> : <Archive size={13} aria-hidden="true" />}
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </section>

      {/* ── Right Column: Full-Height Reading & Reply Workspace ────────── */}
      <section className="mail-reader-pane" aria-label="Email conversation">
        {settingsOpen && activeMailbox ? (
          <div className="mail-reader-pane__settings-wrap">
            <MindMailAllowlistSheet
              mailbox={activeMailbox}
              allowlist={allowlist}
              onClose={() => setSettingsOpen(false)}
              onUpdateSettings={async (patch) => {
                await mindMailApi.updateSettings({ mailboxId: activeMailbox.id, ...patch });
                await loadMailboxes();
              }}
              onAddAllowlist={async (input) => {
                const res = await mindMailApi.addAllowlist({ mailboxId: activeMailbox.id, ...input });
                setAllowlist((prev) => [...prev, res.entry]);
              }}
              onRemoveAllowlist={async (entryId) => {
                await mindMailApi.removeAllowlist(entryId);
                setAllowlist((prev) => prev.filter((e) => e.id !== entryId));
              }}
              onReleaseMailbox={async () => {
                await mindMailApi.releaseMailbox(activeMailbox.id);
                setSettingsOpen(false);
                await loadMailboxes();
                navigate('/mail', { replace: true });
              }}
            />
          </div>
        ) : detailLoading ? (
          <div className="mail-reader-pane__empty" role="status">
            <Loader2 size={18} className="animate-spin" aria-hidden="true" />
            <span>Opening conversation…</span>
          </div>
        ) : !selectedThread ? (
          <div className="mail-reader-pane__empty">
            <Mail size={26} strokeWidth={1.4} aria-hidden="true" />
            <h2>Select a conversation</h2>
            <p>
              Choose a thread from the list or press <strong>C</strong> to write a new email from
              one of your minds.
            </p>
            <button
              type="button"
              className="mind-mail__btn mind-mail__btn--primary mind-mail__btn--sm"
              onClick={() => openCompose(activeMailbox ? { mailboxId: activeMailbox.id } : undefined)}
            >
              <PenSquare size={13} aria-hidden="true" />
              <span>New message</span>
            </button>
          </div>
        ) : (
          <>
            <header className="mail-reader-toolbar">
              <div className="mail-reader-toolbar__left">
                <button
                  type="button"
                  className="mail-icon-btn mail-reader-toolbar__back"
                  onClick={() => setMobileShowReader(false)}
                  aria-label="Back to thread list"
                >
                  <ArrowLeft size={15} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="mail-toolbar-btn"
                  onClick={() =>
                    void handleToggleFlag(selectedThread, { isArchived: !selectedThread.is_archived })
                  }
                  title={selectedThread.is_archived ? 'Move to Inbox (E)' : 'Archive (E)'}
                >
                  {selectedThread.is_archived ? (
                    <ArchiveRestore size={14} aria-hidden="true" />
                  ) : (
                    <Archive size={14} aria-hidden="true" />
                  )}
                  <span>{selectedThread.is_archived ? 'Move to Inbox' : 'Archive'}</span>
                </button>
                <button
                  type="button"
                  className="mail-toolbar-btn"
                  onClick={() =>
                    void handleToggleFlag(selectedThread, { isRead: selectedThread.is_read === false })
                  }
                  title="Toggle read/unread (U)"
                >
                  {selectedThread.is_read === false ? (
                    <MailOpen size={14} aria-hidden="true" />
                  ) : (
                    <Mail size={14} aria-hidden="true" />
                  )}
                  <span>{selectedThread.is_read === false ? 'Mark read' : 'Mark unread'}</span>
                </button>
                <button
                  type="button"
                  className="mail-toolbar-btn"
                  data-starred={selectedThread.is_starred ? 'true' : undefined}
                  onClick={() =>
                    void handleToggleFlag(selectedThread, { isStarred: !selectedThread.is_starred })
                  }
                  title="Star (S)"
                >
                  <Star
                    size={14}
                    fill={selectedThread.is_starred ? 'currentColor' : 'none'}
                    aria-hidden="true"
                  />
                  <span>{selectedThread.is_starred ? 'Starred' : 'Star'}</span>
                </button>
              </div>

              <div className="mail-reader-toolbar__right">
                {activeMailbox ? (
                  <button
                    type="button"
                    className="mail-toolbar-btn"
                    onClick={handleDiscussInChat}
                  >
                    <MessageSquare size={14} aria-hidden="true" />
                    <span>Discuss with {activeMailbox.display_name}</span>
                  </button>
                ) : null}
              </div>
            </header>

            <div className="mail-reader__scroll">
              <div className="mail-reader__header">
                <h2 className="mail-reader__subject">{selectedThread.subject}</h2>
                <div className="mail-reader__meta">
                  {activeMailboxEmail ? (
                    <span className="mail-reader__mailbox-chip">{activeMailboxEmail}</span>
                  ) : null}
                  <span>{selectedThread.participant_emails.join(', ')}</span>
                </div>
              </div>

              <div className="mail-reader__messages">
                {messages.map((msg) => {
                  const isDraft =
                    msg.direction === 'outbound' &&
                    (msg.status === 'draft' || msg.status === 'approved');
                  const isQuarantined = msg.status === 'quarantined';
                  const isRejected = msg.status === 'rejected';
                  const isEditing = editingDraftId === msg.id;
                  const isBusy = busyId === msg.id;
                  const authVerified =
                    msg.dmarc_status === 'pass' ||
                    (msg.spf_status === 'pass' && msg.dkim_status === 'pass');
                  const senderLabel =
                    msg.direction === 'outbound'
                      ? activeMailbox?.display_name || 'Mind'
                      : msg.header_from_name || msg.envelope_from || 'Sender';
                  const senderEmail =
                    msg.direction === 'outbound'
                      ? activeMailboxEmail
                      : msg.envelope_from || msg.header_from || '';
                  const secOpen = Boolean(securityOpenIds[msg.id]);

                  return (
                    <article
                      key={msg.id}
                      className={`mail-msg-card${isDraft ? ' mail-msg-card--draft' : ''}${
                        isQuarantined ? ' mail-msg-card--quarantined' : ''
                      }${isRejected ? ' mail-msg-card--discarded' : ''}`}
                    >
                      <div className="mail-msg-card__head">
                        <div className="mail-msg-card__sender-wrap">
                          <span className="mail-msg-card__avatar" aria-hidden="true">
                            {getSenderInitial(senderLabel)}
                          </span>
                          <div className="mail-msg-card__sender-lines">
                            <div className="mail-msg-card__sender-top">
                              <span className="mail-msg-card__name">
                                {msg.direction === 'outbound'
                                  ? `${senderLabel} → ${msg.header_to.join(', ')}`
                                  : senderLabel}
                              </span>
                              {isDraft ? (
                                <span className="mail-msg-pill mail-msg-pill--draft">
                                  Draft awaiting approval
                                </span>
                              ) : null}
                              {msg.status === 'sent' ? (
                                <span className="mail-msg-pill mail-msg-pill--sent">Sent</span>
                              ) : null}
                              {isRejected ? (
                                <span className="mail-msg-pill">Discarded</span>
                              ) : null}
                              {msg.is_forwarded_capture ? (
                                <span className="mail-msg-pill">Saved to memory</span>
                              ) : null}
                            </div>
                            <div className="mail-msg-card__sub">
                              <span>{senderEmail}</span>
                              <span>·</span>
                              <span>{formatFullTimestamp(msg.received_at || msg.sent_at || msg.created_at)}</span>
                              {msg.direction === 'inbound' ? (
                                <button
                                  type="button"
                                  className="mail-msg-card__sec-btn"
                                  onClick={() =>
                                    setSecurityOpenIds((prev) => ({ ...prev, [msg.id]: !prev[msg.id] }))
                                  }
                                >
                                  {authVerified ? (
                                    <>
                                      <ShieldCheck size={12} aria-hidden="true" />
                                      <span>Verified</span>
                                    </>
                                  ) : (
                                    <>
                                      <ShieldAlert size={12} aria-hidden="true" />
                                      <span>Unverified</span>
                                    </>
                                  )}
                                </button>
                              ) : null}
                            </div>
                          </div>
                        </div>
                      </div>

                      {secOpen ? (
                        <div className="mail-msg-card__sec-panel">
                          <span>SPF: {msg.spf_status}</span>
                          <span>DKIM: {msg.dkim_status}</span>
                          <span>DMARC: {msg.dmarc_status}</span>
                          {msg.matched_trust_level ? (
                            <span>Trust: {msg.matched_trust_level.replace(/_/g, ' ')}</span>
                          ) : null}
                        </div>
                      ) : null}

                      {isQuarantined ? (
                        <div className="mind-mail__quarantine-bar">
                          <span>
                            Held from memory — {msg.quarantine_reason || 'sender is not on the trusted list yet.'}
                          </span>
                          <div className="mind-mail__actions">
                            <button
                              type="button"
                              className="mind-mail__btn mind-mail__btn--sm"
                              disabled={isBusy}
                              onClick={() => void handlePromoteQuarantined(msg, false)}
                            >
                              Move to Inbox
                            </button>
                            <button
                              type="button"
                              className="mind-mail__btn mind-mail__btn--primary mind-mail__btn--sm"
                              disabled={isBusy}
                              onClick={() => void handlePromoteQuarantined(msg, true)}
                            >
                              Trust sender & move
                            </button>
                          </div>
                        </div>
                      ) : null}

                      {isEditing ? (
                        <div className="mind-mail__form">
                          {editError ? (
                            <div className="mind-mail__notice mind-mail__notice--error" role="alert">
                              <span>{editError}</span>
                            </div>
                          ) : null}
                          <div className="mind-mail__field">
                            <label className="mind-mail__label" htmlFor={`mail-draft-to-${msg.id}`}>To</label>
                            <input
                              id={`mail-draft-to-${msg.id}`}
                              type="text"
                              className="mind-mail__input"
                              value={editTo}
                              onChange={(e) => setEditTo(e.target.value)}
                              disabled={isBusy}
                            />
                          </div>
                          <div className="mind-mail__field">
                            <label className="mind-mail__label" htmlFor={`mail-draft-subject-${msg.id}`}>Subject</label>
                            <input
                              id={`mail-draft-subject-${msg.id}`}
                              type="text"
                              className="mind-mail__input"
                              value={editSubject}
                              onChange={(e) => setEditSubject(e.target.value)}
                              disabled={isBusy}
                            />
                          </div>
                          <div className="mind-mail__field">
                            <label className="mind-mail__label" htmlFor={`mail-draft-body-${msg.id}`}>Message</label>
                            <textarea
                              id={`mail-draft-body-${msg.id}`}
                              className="mind-mail__textarea"
                              value={editBody}
                              onChange={(e) => setEditBody(e.target.value)}
                              disabled={isBusy}
                            />
                          </div>
                          <div className="mind-mail__actions">
                            <button
                              type="button"
                              className="mind-mail__btn mind-mail__btn--primary mind-mail__btn--sm"
                              disabled={isBusy || !editBody.trim() || !editSubject.trim() || !editTo.trim()}
                              onClick={() => void handleSaveDraftEdit(msg)}
                            >
                              {isBusy ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : null}
                              <span>Save changes</span>
                            </button>
                            <button
                              type="button"
                              className="mind-mail__btn mind-mail__btn--ghost mind-mail__btn--sm"
                              disabled={isBusy}
                              onClick={() => {
                                setEditingDraftId(null);
                                setEditError(null);
                              }}
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      ) : (
                        <MailHtmlView
                          textBody={msg.text_body}
                          htmlBody={msg.direction === 'inbound' ? msg.html_body : null}
                        />
                      )}

                      {Array.isArray(msg.attachment_refs) && msg.attachment_refs.length > 0 ? (
                        <div className="mind-mail__attachments">
                          {msg.attachment_refs.map((att) => (
                            <button
                              key={att.r2_key}
                              type="button"
                              className="mail-att-btn"
                              disabled={loadingAttKey === att.r2_key}
                              onClick={() => void handleOpenAttachment(msg.id, att.r2_key, att.filename)}
                            >
                              {loadingAttKey === att.r2_key ? (
                                <Loader2 size={12} className="animate-spin" aria-hidden="true" />
                              ) : (
                                <Paperclip size={12} aria-hidden="true" />
                              )}
                              <span>{att.filename}</span>
                              <span className="mail-att-btn__size">{formatBytesCompact(att.byte_size)}</span>
                              <Download size={12} aria-hidden="true" />
                            </button>
                          ))}
                        </div>
                      ) : null}

                      {isDraft && !isEditing ? (
                        <div className="mail-msg-card__draft-actions">
                          <button
                            type="button"
                            className="mind-mail__btn mind-mail__btn--primary mind-mail__btn--sm"
                            disabled={isBusy || !msg.approved_version_hash}
                            onClick={() => void handleApproveSend(msg)}
                          >
                            {isBusy ? (
                              <Loader2 size={12} className="animate-spin" aria-hidden="true" />
                            ) : (
                              <Send size={12} aria-hidden="true" />
                            )}
                            <span>Approve & Send</span>
                          </button>
                          <button
                            type="button"
                            className="mind-mail__btn mind-mail__btn--sm"
                            disabled={isBusy}
                            onClick={() => {
                              setEditingDraftId(msg.id);
                              setEditTo((msg.header_to ?? []).join(', '));
                              setEditSubject(msg.subject);
                              setEditBody(msg.text_body);
                              setEditError(null);
                            }}
                          >
                            <Edit3 size={12} aria-hidden="true" />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            className="mind-mail__btn mind-mail__btn--ghost mind-mail__btn--sm"
                            disabled={isBusy}
                            onClick={() => void handleDiscardDraft(msg)}
                          >
                            <Trash2 size={12} aria-hidden="true" />
                            <span>Discard</span>
                          </button>
                        </div>
                      ) : null}
                    </article>
                  );
                })}
              </div>

              {/* ── Inline Reply & Ask-Mind-To-Draft Dock ──────────────── */}
              <div className="mail-reply-dock">
                <div className="mail-reply-dock__tabs" role="tablist">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={replyMode === 'ai'}
                    className="mail-reply-dock__tab"
                    onClick={() => setReplyMode('ai')}
                  >
                    <Sparkles size={13} aria-hidden="true" />
                    <span>Ask {activeMailbox?.display_name || 'Mind'} to draft</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={replyMode === 'manual'}
                    className="mail-reply-dock__tab"
                    onClick={() => setReplyMode('manual')}
                  >
                    <PenSquare size={13} aria-hidden="true" />
                    <span>Write reply</span>
                  </button>
                </div>

                {replyMode === 'ai' ? (
                  <form className="mail-reply-dock__ai-form" onSubmit={handleAiDraftInThread}>
                    <input
                      type="text"
                      className="mind-mail__input"
                      value={aiInstruction}
                      onChange={(e) => setAiInstruction(e.target.value)}
                      placeholder={`Optional note for ${activeMailbox?.display_name || 'your mind'} (e.g. "Say Thursday afternoon works great")`}
                      disabled={aiDrafting}
                    />
                    <button
                      type="submit"
                      className="mind-mail__btn mind-mail__btn--primary mind-mail__btn--sm"
                      disabled={aiDrafting}
                    >
                      {aiDrafting ? (
                        <Loader2 size={12} className="animate-spin" aria-hidden="true" />
                      ) : (
                        <Sparkles size={12} aria-hidden="true" />
                      )}
                      <span>Generate draft</span>
                    </button>
                  </form>
                ) : (
                  <div className="mail-reply-dock__manual">
                    <div className="mail-reply-dock__target" data-testid="mail-reply-target">
                      {replyTarget ? (
                        <>
                          Replying to <strong>{replyTarget}</strong>
                        </>
                      ) : (
                        'No verified reply address found for this thread.'
                      )}
                    </div>
                    <textarea
                      className="mind-mail__textarea mail-reply-dock__textarea"
                      value={replyBody}
                      onChange={(e) => setReplyBody(e.target.value)}
                      placeholder={
                        replyTarget
                          ? `Reply to ${replyTarget} as ${activeMailboxEmail}…`
                          : `Reply as ${activeMailboxEmail}…`
                      }
                      aria-label={replyTarget ? `Reply to ${replyTarget}` : 'Write reply'}
                      disabled={replyBusy || !replyTarget}
                    />
                    <div className="mail-reply-dock__manual-foot">
                      <button
                        type="button"
                        className="mind-mail__btn mind-mail__btn--primary mind-mail__btn--sm"
                        disabled={replyBusy || !replyTarget || !replyBody.trim()}
                        onClick={() => void handleManualReply(true)}
                      >
                        {replyBusy ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : <Send size={12} aria-hidden="true" />}
                        <span>Send reply</span>
                      </button>
                      <button
                        type="button"
                        className="mind-mail__btn mind-mail__btn--sm"
                        disabled={replyBusy || !replyTarget || !replyBody.trim()}
                        onClick={() => void handleManualReply(false)}
                      >
                        <span>Save draft</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </>
        )}
      </section>

      {/* ── Docked Compose Drawer ──────────────────────────────────────── */}
      <MailComposeDrawer
        open={composeOpen}
        mailboxes={mailboxes}
        preset={composePreset}
        onClose={closeCompose}
        onCreated={({ thread, sent }) => {
          void loadMailboxes();
          void loadThreads({ silent: true });
          setSelectedThreadId(thread.id);
          setMobileShowReader(true);
          toast({
            title: sent ? 'Email sent' : 'Draft saved',
            description: thread.subject,
          });
        }}
      />

      {/* ── Safe Inline Attachment Preview Modal ───────────────────────── */}
      {previewAttachment ? (
        <div
          className="mail-att-modal"
          onClick={() => setPreviewAttachment(null)}
        >
          <div
            ref={previewModalRef}
            className="mail-att-modal__inner"
            role="dialog"
            aria-modal="true"
            aria-labelledby="mail-att-modal-title"
            tabIndex={-1}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mail-att-modal__head">
              <span id="mail-att-modal-title">{previewAttachment.filename}</span>
              <div className="mind-mail__actions">
                <a
                  href={previewAttachment.downloadUrl}
                  download={previewAttachment.filename}
                  className="mind-mail__btn mind-mail__btn--sm"
                >
                  <Download size={13} aria-hidden="true" />
                  <span>Download</span>
                </a>
                <button
                  type="button"
                  className="mind-mail__btn mind-mail__btn--ghost mind-mail__btn--sm"
                  onClick={() => setPreviewAttachment(null)}
                  aria-label="Close preview"
                >
                  <X size={15} aria-hidden="true" />
                </button>
              </div>
            </div>
            <img
              src={previewAttachment.objectUrl}
              alt={previewAttachment.filename}
              className="mail-att-modal__img"
            />
          </div>
        </div>
      ) : null}
    </div>
  );
}
