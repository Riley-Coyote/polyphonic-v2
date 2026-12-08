import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowUp, ArrowUpRight, Hash, MessageSquare, Plus, X } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAuthStore } from '@/stores/authStore';
import { useThreadStore } from '@/stores/threadStore';
import { useGroupRoomStore } from '@/stores/groupRoomStore';
import { useShellStore } from '@/stores/shellStore';
import RichBody from '@/components/rich/RichBody';
import { AgentFace } from '@/components/shell/AgentFace';

interface SimpleMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  author: string;
  agentId?: string;
  content: string;
  createdAt: string;
}

/**
 * Right-hand pane inside 2-pane split view (shares the same unified one-card,
 * separated by a 0.5px opaque hairline). Opens any second 1:1 thread or live
 * Group room right beside your primary conversation with Luca.
 */
export function SecondarySplitPane() {
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const threads = useThreadStore((s) => s.threads);
  const rooms = useGroupRoomStore((s) => s.rooms);
  const messagesByRoom = useGroupRoomStore((s) => s.messagesByRoom);
  const loadRoom = useGroupRoomStore((s) => s.loadRoom);
  const subscribeRoom = useGroupRoomStore((s) => s.subscribeRoom);
  const sendGroupMessage = useGroupRoomStore((s) => s.sendMessage);

  const split = useShellStore((s) => s.split);
  const openInSecondaryPane = useShellStore((s) => s.openInSecondaryPane);
  const closeSplit = useShellStore((s) => s.closeSplit);
  const setSplitFocused = useShellStore((s) => s.setSplitFocused);

  const [threadMessages, setThreadMessages] = useState<SimpleMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (split.secondaryKind === 'thread' && split.secondaryId) {
      let cancelled = false;
      setLoading(true);
      void (async () => {
        try {
          const { data } = await supabase
            .from('messages')
            .select('id, role, content, created_at, agent_id')
            .eq('thread_id', split.secondaryId!)
            .order('created_at', { ascending: true })
            .limit(80);
          if (!cancelled && Array.isArray(data)) {
            setThreadMessages(
              data.map((m) => ({
                id: String(m.id),
                role: m.role === 'user' ? 'user' : 'assistant',
                author: m.role === 'user' ? 'You' : (m.agent_id ? m.agent_id.charAt(0).toUpperCase() + m.agent_id.slice(1) : 'Luca'),
                agentId: m.agent_id || 'luca',
                content: String(m.content || ''),
                createdAt: String(m.created_at || ''),
              })),
            );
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
      setLoading(true);
      void loadRoom(split.secondaryId).finally(() => setLoading(false));
      return subscribeRoom(split.secondaryId);
    }

    setThreadMessages([]);
    return undefined;
  }, [split.secondaryKind, split.secondaryId, loadRoom, subscribeRoom]);

  const groupMsgs: SimpleMessage[] =
    split.secondaryKind === 'group' && split.secondaryId
      ? (messagesByRoom[split.secondaryId] ?? []).map((m) => {
          const isSelf = m.role === 'user' && m.sender_user_id === user?.id;
          const metaLabel =
            typeof m.metadata?.sender_label === 'string'
              ? m.metadata.sender_label
              : typeof m.metadata?.sender_name === 'string'
                ? m.metadata.sender_name
                : null;
          return {
            id: m.id,
            role: isSelf ? 'user' : 'assistant',
            author: metaLabel || (m.role === 'assistant' ? (m.sender_agent_id || 'Agent') : 'Member'),
            agentId: m.sender_agent_id || metaLabel || 'member',
            content: m.content,
            createdAt: m.created_at,
          };
        })
      : [];

  const displayMessages = split.secondaryKind === 'group' ? groupMsgs : threadMessages;

  const handleSendGroup = async () => {
    const text = draft.trim();
    if (!text || sending || split.secondaryKind !== 'group' || !split.secondaryId) return;
    setSending(true);
    try {
      await sendGroupMessage(split.secondaryId, text);
      setDraft('');
    } finally {
      setSending(false);
    }
  };

  const openFull = () => {
    if (split.secondaryKind === 'thread' && split.secondaryId) {
      navigate(`/chat/${split.secondaryId}`);
    } else if (split.secondaryKind === 'group' && split.secondaryId) {
      navigate(`/groups/${split.secondaryId}`);
    }
  };

  return (
    <div
      className="poly-split-pane"
      style={{ flex: `1 1 ${((1 - split.ratio) * 100).toFixed(2)}%` }}
      data-focused={split.focusedPane === 'secondary' ? 'true' : undefined}
      onPointerDown={() => setSplitFocused('secondary')}
    >
      {/* Quiet pane label matching desktop unfocused pane header */}
      <div className="poly-split-pane-label">
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {split.secondaryTitle}
        </span>
        <span style={{ position: 'absolute', right: 8, display: 'inline-flex', gap: 2 }}>
          {split.secondaryKind !== 'picker' && split.secondaryId ? (
            <>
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

      {split.secondaryKind === 'picker' || !split.secondaryId ? (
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
                  {rooms.slice(0, 8).map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      className="luca-place-row"
                      onClick={() => openInSecondaryPane('group', r.id, r.title || 'Group room')}
                    >
                      <span className="luca-rail-face"><Hash size={14.5} strokeWidth={1.65} /></span>
                      <span className="luca-rail-label">{r.title || 'Untitled room'}</span>
                    </button>
                  ))}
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
                  {threads.slice(0, 12).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      className="luca-place-row"
                      onClick={() => openInSecondaryPane('thread', t.id, t.title || 'Conversation')}
                    >
                      <span className="luca-rail-face"><MessageSquare size={14} strokeWidth={1.6} /></span>
                      <span className="luca-rail-label">{t.title?.trim() || 'New conversation'}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        <>
          <div className="flex-1 overflow-y-auto px-5 pb-6" style={{ paddingTop: 28 }}>
            <div style={{ maxWidth: '42rem', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 18 }}>
              <div className="poly-day-pill-wrap">
                <span className="poly-day-pill">Today</span>
              </div>
              {loading ? (
                <p style={{ textAlign: 'center', fontSize: '0.8125rem', color: 'hsl(var(--mn-ink-faint))' }}>
                  Loading conversation…
                </p>
              ) : displayMessages.length === 0 ? (
                <p style={{ textAlign: 'center', fontSize: '0.8125rem', color: 'hsl(var(--mn-ink-faint))', marginTop: 32 }}>
                  No messages yet.
                </p>
              ) : (
                displayMessages.map((m) => (
                  <div
                    key={m.id}
                    className={`poly-msg-bubble-row${m.role === 'user' ? ' poly-msg-bubble-row--user' : ''}`}
                  >
                    {m.role === 'user' ? (
                      <div className="poly-user-bubble luca-reading">{m.content}</div>
                    ) : (
                      <div className="poly-agent-block">
                        <div className="poly-agent-head">
                          <span className="poly-agent-name">{m.author}</span>
                          <AgentFace id={m.agentId || m.author} name={m.author} size={14} variant="inline" />
                        </div>
                        <div className="poly-agent-prose luca-reading">
                          <RichBody source={m.content} suppressArtifactFences />
                        </div>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="poly-composer-veil" style={{ padding: '8px 18px 16px', maxWidth: '42rem', width: '100%', margin: '0 auto' }}>
            {split.secondaryKind === 'group' ? (
              <div className="poly-mini-composer">
                <span
                  aria-hidden="true"
                  style={{
                    width: 28,
                    height: 28,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: 'hsl(var(--mn-ink-faint))',
                    flex: 'none',
                  }}
                >
                  <Plus size={15} strokeWidth={1.7} />
                </span>
                <input
                  type="text"
                  aria-label={`Message ${split.secondaryTitle}`}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder={`Message ${split.secondaryTitle}…`}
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
                  <ArrowUp size={16} strokeWidth={2.1} />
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
        </>
      )}
    </div>
  );
}
