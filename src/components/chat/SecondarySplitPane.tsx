import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeftRight, ArrowUp, ArrowUpRight, Hash, MessageSquare, X } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAuthStore } from '@/stores/authStore';
import { useThreadStore, type Message } from '@/stores/threadStore';
import { useGroupRoomStore } from '@/stores/groupRoomStore';
import { useShellStore } from '@/stores/shellStore';
import RichBody from '@/components/rich/RichBody';
import { splitReading } from './compactChat';
import { HarnessLogo, harnessIdFromRuntimeId, harnessHasLogo } from '@/components/shell/HarnessLogo';
import { inkAnnotations, plainExpressionTail, plainExpressionText } from '@/lib/ink';

function plainTitle(raw: string | null | undefined, fallback: string): string {
  const trimmed = raw?.trim();
  if (!trimmed) return fallback;
  const cleaned = plainExpressionTail(plainExpressionText(trimmed)).trim();
  return cleaned || fallback;
}

interface SimpleMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  author: string;
  agentId?: string;
  model?: string | null;
  content: string;
  createdAt: string;
}

function formatSplitDayLabel(iso?: string | null): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const now = new Date();
  const sameDay = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate();
  if (sameDay(date, now)) return 'Today';
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (sameDay(date, yesterday)) return 'Yesterday';
  const sameYear = date.getFullYear() === now.getFullYear();
  return date.toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
}

/**
 * Right-hand pane inside 2-pane split view (shares the same unified one-card,
 * separated by a zero-width inset 0.5px opaque hairline).
 * - Unfocused: shows only a quiet bare centered title label (matching beta.14 `g-room.webp`).
 * - Focused: hides `.poly-split-pane-label` completely so `ShellLip` owns the title & actions
 *   (zero duplicate title).
 * - Transfers lip focus on both pointer down and keyboard Tab (`onFocusCapture`).
 */
export function SecondarySplitPane({ previewMessages }: {
  previewMessages?: (id: string) => Message[];
} = {}) {
  const navigate = useNavigate();
  const location = useLocation();
  const user = useAuthStore((s) => s.user);
  const threads = useThreadStore((s) => s.threads);
  const rooms = useGroupRoomStore((s) => s.rooms);
  const messagesByRoom = useGroupRoomStore((s) => s.messagesByRoom);
  const loadRoom = useGroupRoomStore((s) => s.loadRoom);
  const subscribeRoom = useGroupRoomStore((s) => s.subscribeRoom);
  const sendGroupMessage = useGroupRoomStore((s) => s.sendMessage);

  const split = useShellStore((s) => s.split);
  const lipTitle = useShellStore((s) => s.lip.title);
  const openInSecondaryPane = useShellStore((s) => s.openInSecondaryPane);
  const closeSplit = useShellStore((s) => s.closeSplit);
  const setSplitFocused = useShellStore((s) => s.setSplitFocused);

  const [threadMessages, setThreadMessages] = useState<SimpleMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [dayStuck, setDayStuck] = useState(false);

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const daySentinelRef = useRef<HTMLDivElement>(null);
  const isPinnedRef = useRef(true);
  const initialScrolledKeyRef = useRef<string | null>(null);

  useEffect(() => {
    setLoadError(null);
    setSendError(null);
    isPinnedRef.current = true;
    initialScrolledKeyRef.current = null;

    if (split.secondaryKind === 'thread' && split.secondaryId) {
      let cancelled = false;
      setLoading(true);
      void (async () => {
        try {
          if (previewMessages) {
            const data = previewMessages(split.secondaryId!).map((m) => ({ ...m, agent_id: m.agent }));
            if (!cancelled) {
              setThreadMessages(
                data.map((m) => ({
                  id: String(m.id),
                  role: m.role === 'user' ? 'user' : 'assistant',
                  author:
                    m.role === 'user'
                      ? 'You'
                      : m.agent_id
                        ? m.agent_id.charAt(0).toUpperCase() + m.agent_id.slice(1)
                        : 'Luca',
                  agentId: m.agent_id || 'luca',
                  model: typeof m.model === 'string' ? m.model : null,
                  content: String(m.content || ''),
                  createdAt: String(m.created_at || ''),
                })),
              );
            }
            return;
          }
          const { data, error } = await supabase
            .from('messages')
            .select('id, role, content, created_at, agent_id, model')
            .eq('thread_id', split.secondaryId!)
            .order('created_at', { ascending: false })
            .limit(80);
          if (cancelled) return;
          if (error) {
            setThreadMessages([]);
            setLoadError(error.message || 'Could not load conversation messages.');
            return;
          }
          const rows = Array.isArray(data) ? [...data].reverse() : [];
          setThreadMessages(
            rows.map((m) => ({
              id: String(m.id),
              role: m.role === 'user' ? 'user' : 'assistant',
              author:
                m.role === 'user'
                  ? 'You'
                  : m.agent_id
                    ? m.agent_id.charAt(0).toUpperCase() + m.agent_id.slice(1)
                    : 'Luca',
              agentId: m.agent_id || 'luca',
              model: typeof m.model === 'string' ? m.model : null,
              content: String(m.content || ''),
              createdAt: String(m.created_at || ''),
            })),
          );
        } catch (err) {
          if (!cancelled) {
            setThreadMessages([]);
            setLoadError(err instanceof Error ? err.message : 'Could not load conversation messages.');
          }
        } finally {
          if (!cancelled) setLoading(false);
        }
      })();
      return () => {
        cancelled = true;
      };
    }

    if (split.secondaryKind === 'group' && split.secondaryId) {
      let cancelled = false;
      setLoading(true);
      void loadRoom(split.secondaryId)
        .catch((err) => {
          if (!cancelled) {
            setLoadError(err instanceof Error ? err.message : 'Could not load room messages.');
          }
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
      const unsub = subscribeRoom(split.secondaryId);
      return () => {
        cancelled = true;
        unsub?.();
      };
    }

    setThreadMessages([]);
    return undefined;
  }, [split.secondaryKind, split.secondaryId, loadRoom, subscribeRoom, previewMessages, retryNonce]);

  const groupMsgs: SimpleMessage[] = useMemo(
    () =>
      split.secondaryKind === 'group' && split.secondaryId
        ? (messagesByRoom[split.secondaryId] ?? []).map((m) => {
            const isSelf = m.role === 'user' && m.sender_user_id === user?.id;
            const metaLabel =
              typeof m.metadata?.sender_label === 'string'
                ? m.metadata.sender_label
                : typeof m.metadata?.sender_name === 'string'
                  ? m.metadata.sender_name
                  : null;
            const metaModel =
              typeof m.metadata?.model === 'string' ? m.metadata.model : null;
            return {
              id: m.id,
              role: isSelf ? 'user' : 'assistant',
              author: metaLabel || (m.role === 'assistant' ? m.sender_agent_id || 'Agent' : 'Member'),
              agentId: m.sender_agent_id || metaLabel || 'member',
              model: metaModel,
              content: m.content,
              createdAt: m.created_at,
            };
          })
        : [],
    [split.secondaryKind, split.secondaryId, messagesByRoom, user?.id],
  );

  const displayMessages = split.secondaryKind === 'group' ? groupMsgs : threadMessages;
  const splitInk = useMemo(() => inkAnnotations(displayMessages), [displayMessages]);
  const secondaryLabel = plainTitle(split.secondaryTitle, 'Conversation');
  const firstDayLabel = useMemo(
    () => formatSplitDayLabel(displayMessages[0]?.createdAt),
    [displayMessages],
  );

  // Track sticky day divider pill state — bare text at rest, frosted pill only when stuck.
  useEffect(() => {
    const root = scrollContainerRef.current;
    const sentinel = daySentinelRef.current;
    if (!root || !sentinel || !firstDayLabel) {
      setDayStuck(false);
      return undefined;
    }
    const io = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        setDayStuck(!entry.isIntersecting && entry.boundingClientRect.top < (entry.rootBounds?.top ?? 0) + 12);
      },
      { root, threshold: 0 },
    );
    io.observe(sentinel);
    return () => io.disconnect();
  }, [firstDayLabel, split.secondaryId, split.secondaryKind]);

  // Keep split transcript scrolled to bottom on initial load and pinned arrivals.
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el || loading || displayMessages.length === 0) return;
    const key = `${split.secondaryKind}:${split.secondaryId}`;
    const isInitial = initialScrolledKeyRef.current !== key;
    if (isInitial || isPinnedRef.current) {
      initialScrolledKeyRef.current = key;
      const raf = window.requestAnimationFrame(() => {
        if (scrollContainerRef.current) {
          scrollContainerRef.current.scrollTop = scrollContainerRef.current.scrollHeight;
        }
      });
      return () => window.cancelAnimationFrame(raf);
    }
    return undefined;
  }, [displayMessages.length, loading, split.secondaryKind, split.secondaryId]);

  const handleSplitScroll = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    isPinnedRef.current = distance < 80;
  }, []);

  const handleSendGroup = async () => {
    const text = draft.trim();
    if (!text || sending || split.secondaryKind !== 'group' || !split.secondaryId) return;
    setSending(true);
    setSendError(null);
    isPinnedRef.current = true;
    try {
      await sendGroupMessage(split.secondaryId, text);
      setDraft('');
      window.requestAnimationFrame(() => {
        if (scrollContainerRef.current) {
          scrollContainerRef.current.scrollTop = scrollContainerRef.current.scrollHeight;
        }
      });
    } catch (err) {
      setSendError(err instanceof Error ? err.message : 'Could not send message. Please try again.');
    } finally {
      setSending(false);
    }
  };

  const openFull = useCallback(() => {
    if (split.secondaryKind === 'thread' && split.secondaryId) {
      navigate(`/chat/${split.secondaryId}`);
      setSplitFocused('primary');
    } else if (split.secondaryKind === 'group' && split.secondaryId) {
      navigate(`/groups/${split.secondaryId}`);
      setSplitFocused('primary');
    }
  }, [split.secondaryKind, split.secondaryId, navigate, setSplitFocused]);

  const swapPanes = useCallback(() => {
    if (!split.secondaryId || split.secondaryKind === 'picker') return;
    const prevSecKind = split.secondaryKind;
    const prevSecId = split.secondaryId;

    let nextSecKind: 'picker' | 'thread' | 'group' = 'picker';
    let nextSecId: string | null = null;
    let nextSecTitle = 'Choose a conversation';

    if (location.pathname.startsWith('/chat/')) {
      const id = location.pathname.slice('/chat/'.length).split('/')[0];
      if (id) {
        nextSecKind = 'thread';
        nextSecId = id;
        nextSecTitle = plainTitle(threads.find((t) => t.id === id)?.title || lipTitle, 'Conversation');
      }
    } else if (location.pathname.startsWith('/groups/')) {
      const id = location.pathname.slice('/groups/'.length).split('/')[0];
      if (id) {
        nextSecKind = 'group';
        nextSecId = id;
        nextSecTitle = plainTitle(rooms.find((r) => r.id === id)?.title || lipTitle, 'Group room');
      }
    }

    openInSecondaryPane(nextSecKind, nextSecId, nextSecTitle);
    setSplitFocused('primary');
    if (prevSecKind === 'thread') navigate(`/chat/${prevSecId}`);
    else if (prevSecKind === 'group') navigate(`/groups/${prevSecId}`);
  }, [split.secondaryId, split.secondaryKind, location.pathname, threads, rooms, lipTitle, openInSecondaryPane, setSplitFocused, navigate]);

  const isFocused = split.focusedPane === 'secondary';
  const showPicker = split.secondaryKind === 'picker' || !split.secondaryId;

  return (
    <div
      className="poly-split-pane poly-split-pane--secondary"
      style={{ flex: `1 1 ${((1 - split.ratio) * 100).toFixed(2)}%` }}
      data-focused={isFocused ? 'true' : undefined}
      onPointerDownCapture={() => setSplitFocused('secondary')}
      onFocusCapture={() => setSplitFocused('secondary')}
    >
      {/* Unfocused pane label ONLY — hidden when focused so ShellLip owns title + actions */}
      {!isFocused ? (
        <div className="poly-split-pane-label" title={secondaryLabel}>
          <span className="poly-split-pane-label__text">{secondaryLabel}</span>
          <span className="poly-split-pane-label__actions">
            {!showPicker ? (
              <>
                <button
                  type="button"
                  className="luca-lip-button"
                  title="Swap panes"
                  aria-label="Swap split panes"
                  onClick={swapPanes}
                >
                  <ArrowLeftRight />
                </button>
                <button
                  type="button"
                  className="luca-lip-button"
                  title="Switch conversation"
                  aria-label="Switch split conversation"
                  onClick={() => openInSecondaryPane('picker', null, 'Choose a conversation')}
                >
                  <MessageSquare />
                </button>
                <button
                  type="button"
                  className="luca-lip-button"
                  title="Open as main view"
                  aria-label="Open as main view"
                  onClick={openFull}
                >
                  <ArrowUpRight />
                </button>
              </>
            ) : null}
            <button
              type="button"
              className="luca-lip-button"
              title="Close split pane"
              aria-label="Close split pane"
              onClick={closeSplit}
            >
              <X />
            </button>
          </span>
        </div>
      ) : null}

      {showPicker ? (
        <div className="poly-split-picker">
          <div className="poly-split-picker__inner">
            <h2 className="poly-split-picker__title">Open beside this chat</h2>
            <p className="poly-split-picker__sub">
              Keep a group room or second thread visible while talking.
            </p>

            {rooms.length > 0 ? (
              <div className="poly-split-picker__group">
                <div className="type-eyebrow" style={{ marginBottom: 6 }}>Group rooms</div>
                <div className="luca-place-plate">
                  {rooms.slice(0, 8).map((r) => {
                    const roomLabel = plainTitle(r.title, 'Untitled room');
                    return (
                      <button
                        key={r.id}
                        type="button"
                        className="luca-place-row"
                        onClick={() => openInSecondaryPane('group', r.id, plainTitle(r.title, 'Group room'))}
                      >
                        <span className="luca-rail-face"><Hash size={14.5} strokeWidth={1.65} /></span>
                        <span className="luca-rail-label">{roomLabel}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}

            <div className="poly-split-picker__group">
              <div className="type-eyebrow" style={{ marginBottom: 6 }}>Recent threads</div>
              {threads.length === 0 ? (
                <p style={{ fontSize: '0.8125rem', color: 'hsl(var(--mn-ink-faint))' }}>
                  No other conversations yet.
                </p>
              ) : (
                <div className="luca-place-plate">
                  {threads.slice(0, 12).map((t) => {
                    const label = plainTitle(t.title, 'New conversation');
                    return (
                      <button
                        key={t.id}
                        type="button"
                        className="luca-place-row"
                        onClick={() => openInSecondaryPane('thread', t.id, plainTitle(t.title, 'Conversation'))}
                      >
                        <span className="luca-rail-face"><MessageSquare size={14} strokeWidth={1.6} /></span>
                        <span className="luca-rail-label">{label}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="poly-split-thread" data-luca-top-edge="">
          <div className="luca-top-edge" aria-hidden="true">
            <span className="luca-top-edge-blur" />
            <span className="luca-top-edge-blur" />
            <span className="luca-top-edge-blur" />
            <span className="luca-top-edge-blur" />
            <span className="luca-top-edge-blur" />
          </div>

          <div
            ref={scrollContainerRef}
            className="flex-1 overflow-y-auto px-5 poly-split-scroll"
            data-luca-timeline-viewport=""
            onScroll={handleSplitScroll}
          >
            <div className="poly-split-column">
              {firstDayLabel ? (
                <>
                  <div ref={daySentinelRef} className="poly-day-sentinel" aria-hidden="true" />
                  <div className="poly-day-pill-wrap" data-day-stuck={dayStuck ? 'true' : undefined}>
                    <span className="poly-day-pill" data-stuck={dayStuck ? 'true' : undefined}>
                      {firstDayLabel}
                    </span>
                  </div>
                </>
              ) : null}

              {loading ? (
                <p style={{ textAlign: 'center', fontSize: '0.8125rem', color: 'hsl(var(--mn-ink-faint))' }}>
                  Loading conversation…
                </p>
              ) : loadError ? (
                <div
                  role="alert"
                  style={{
                    textAlign: 'center',
                    fontSize: '0.8125rem',
                    color: 'var(--red-accent, hsl(0 70% 50%))',
                    marginTop: 32,
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: 10,
                  }}
                >
                  <span>{loadError}</span>
                  <button
                    type="button"
                    className="luca-lip-button"
                    style={{ width: 'auto', padding: '4px 12px', fontSize: '0.75rem' }}
                    onClick={() => setRetryNonce((n) => n + 1)}
                  >
                    Retry
                  </button>
                </div>
              ) : displayMessages.length === 0 ? (
                <p style={{ textAlign: 'center', fontSize: '0.8125rem', color: 'hsl(var(--mn-ink-faint))', marginTop: 32 }}>
                  No messages yet.
                </p>
              ) : (
                displayMessages.map((m) => {
                  const harness = harnessIdFromRuntimeId(m.model || m.agentId || m.author);
                  const showHarness = m.role !== 'user' && harnessHasLogo(harness);
                  const isAnswered = m.role !== 'user' && splitInk.answered.has(m.id);
                  const userText = m.role === 'user' ? splitReading(m.content)?.text ?? m.content : '';
                  const heard = m.role === 'user' ? splitInk.heard.get(m.id) : undefined;
                  return (
                    <div
                      key={m.id}
                      data-message-id={m.id}
                      data-ink-answered={isAnswered ? '' : undefined}
                      className={`poly-msg-bubble-row${m.role === 'user' ? ' poly-msg-bubble-row--user' : ''}`}
                    >
                      {m.role === 'user' ? (
                        <>
                          {m.createdAt ? (
                            <span className="poly-msg-time">
                              {new Date(m.createdAt).toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                                hour12: false,
                              })}
                            </span>
                          ) : null}
                          <div className="poly-user-bubble luca-reading">
                            {heard?.length ? (
                              <RichBody
                                source={userText}
                                messageId={m.id}
                                livingInk={false}
                                inkHeard={heard}
                              />
                            ) : (
                              plainExpressionText(userText)
                            )}
                          </div>
                        </>
                      ) : (
                        <div className="poly-agent-block">
                          <div className="poly-agent-head">
                            <span className="poly-agent-name">{m.author}</span>
                            {showHarness ? (
                              <HarnessLogo
                                harness={harness}
                                size={12}
                                className="luca-message-runtime"
                              />
                            ) : null}
                            {m.createdAt ? (
                              <span className="poly-msg-time">
                                {new Date(m.createdAt).toLocaleTimeString([], {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                  hour12: false,
                                })}
                              </span>
                            ) : null}
                          </div>
                          <div className="poly-agent-prose luca-reading">
                            <RichBody source={m.content} messageId={m.id} suppressArtifactFences />
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>

          <div className="poly-composer-veil">
            <div className="luca-scroll-edge" aria-hidden="true">
              <span className="luca-scroll-edge-blur" />
              <span className="luca-scroll-edge-blur" />
              <span className="luca-scroll-edge-blur" />
              <span className="luca-scroll-edge-blur" />
              <span className="luca-scroll-edge-blur" />
              <span className="luca-scroll-edge-dim" />
            </div>
            <div className="poly-composer-veil__inner">
              {sendError ? (
                <div
                  role="alert"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    marginBottom: 6,
                    padding: '6px 12px',
                    borderRadius: 10,
                    fontSize: '0.75rem',
                    color: 'var(--red-accent, hsl(0 70% 50%))',
                    background: 'hsl(var(--mn-raised))',
                  }}
                >
                  <span>{sendError}</span>
                  <button
                    type="button"
                    onClick={() => void handleSendGroup()}
                    style={{ background: 'none', border: 'none', color: 'inherit', textDecoration: 'underline', cursor: 'pointer', padding: 0, fontSize: '0.75rem' }}
                  >
                    Retry
                  </button>
                </div>
              ) : null}
              {split.secondaryKind === 'group' ? (
                <div className="poly-mini-composer">
                  <input
                    type="text"
                    aria-label={`Message ${secondaryLabel}`}
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    placeholder={`Message ${secondaryLabel}…`}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        void handleSendGroup();
                      }
                    }}
                  />
                  <button
                    type="button"
                    className="poly-mini-composer__send"
                    disabled={!draft.trim() || sending}
                    aria-label="Send message"
                    onClick={() => void handleSendGroup()}
                  >
                    <ArrowUp size={18} strokeWidth={2} className="luca-send-arrow" aria-hidden="true" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  className="poly-split-focus-btn"
                  onClick={openFull}
                >
                  <span>Open thread in full composer to reply</span>
                  <ArrowUpRight size={14} />
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
