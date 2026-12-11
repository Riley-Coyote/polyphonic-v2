import { useEffect, useRef, useState } from 'react';
import { ArrowUp, Pin } from 'lucide-react';
import { useDrawerStore } from '@/stores/drawerStore';
import { useObserverStore, type ObserverChatMessage, type ObserverNote } from '@/stores/observerStore';
import { useAuthStore } from '@/stores/authStore';
import { useShellVersionStore } from '@/stores/shellVersionStore';
import { formatMonthDayTime, formatRelativeCompact } from '@/lib/formatTime';
import { DrawerHeader, DrawerTitle, DrawerEscChip, DrawerCloseBtn, DrawerBody, DrawerSection, DrawerSectionLabel } from '@/components/ui/luca';

const KIND_COLOR: Record<ObserverNote['kind'], string> = {
  concern: 'rgba(192, 132, 65, 0.85)',   // ochre
  welfare: 'rgba(140, 168, 128, 0.85)',  // sage
  pattern: 'rgba(120, 144, 192, 0.85)',  // blue
  summary: 'rgba(180, 180, 175, 0.65)',  // ghost
  note:    'rgba(220, 215, 200, 0.85)',  // cream
};

function timeAgo(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime();
  const s = Math.floor(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h`;
  return `${Math.floor(h / 24)}d`;
}

export interface ObserverPreviewData {
  threadId: string;
  notes: ObserverNote[];
  chat: ObserverChatMessage[];
  onTogglePin?: (noteId: string) => void;
  onAsk?: (question: string) => void;
}

export interface ObserverDrawerProps {
  previewData?: ObserverPreviewData;
  onCloseOverride?: () => void;
}

function friendlyNoteKind(kind: ObserverNote['kind']): string {
  if (kind === 'concern') return 'Check-in';
  if (kind === 'welfare') return 'Care';
  if (kind === 'pattern') return 'Pattern';
  if (kind === 'summary') return 'Summary';
  return 'Note';
}

export default function ObserverDrawer({
  previewData,
  onCloseOverride,
}: ObserverDrawerProps = {}) {
  const user = useAuthStore((s) => s.user);
  const storeClose = useDrawerStore((s) => s.close);
  const close = onCloseOverride ?? storeClose;
  const isDesktopShell = useShellVersionStore((s) => s.version) === 'desktop' || previewData !== undefined;
  const payload = useDrawerStore((s) => s.payload) as { threadId?: string } | null;
  const threadId = previewData ? previewData.threadId : payload?.threadId || '';

  const storeNotes = useObserverStore((s) => (threadId ? s.notesByThread[threadId] : undefined));
  const storeChat = useObserverStore((s) => (threadId ? s.chatByThread[threadId] : undefined));
  const notes = previewData ? previewData.notes : (storeNotes || []);
  const chat = previewData ? previewData.chat : (storeChat || []);
  const loadThread = useObserverStore((s) => s.loadThread);
  const subscribeThread = useObserverStore((s) => s.subscribeThread);
  const askObserver = useObserverStore((s) => s.askObserver);
  const storeAsking = useObserverStore((s) => s.asking);
  const asking = previewData ? false : storeAsking;
  const storeTogglePin = useObserverStore((s) => s.togglePin);
  const togglePin = previewData?.onTogglePin ?? storeTogglePin;

  const [input, setInput] = useState('');
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!isDesktopShell) return;
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 112)}px`;
  }, [input, isDesktopShell]);

  useEffect(() => {
    if (previewData || !user || !threadId) return;
    loadThread(user.id, threadId);
    const unsub = subscribeThread(user.id, threadId);
    return unsub;
  }, [previewData, user, threadId, loadThread, subscribeThread]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = input.trim();
    if (!text || !threadId || asking) return;
    setInput('');
    if (previewData?.onAsk) {
      previewData.onAsk(text);
      return;
    }
    const res = await askObserver(threadId, text);
    if (!res.ok && user) {
      // Reload to make sure we have current state
      loadThread(user.id, threadId);
    }
  };

  if (isDesktopShell) {
    return (
      <>
        <DrawerHeader>
          <div className="drawer-header-col">
            <DrawerTitle>Observer</DrawerTitle>
          </div>
          <DrawerEscChip />
          <DrawerCloseBtn onClick={close} ariaLabel="Close Observer" />
        </DrawerHeader>
        <DrawerBody>
          <DrawerSection>
            <DrawerSectionLabel>NOTES</DrawerSectionLabel>
            {notes.length === 0 ? (
              <div className="continuity-trace-empty">
                No observations yet. Notes will show up here quietly as patterns emerge in this thread.
              </div>
            ) : (
              <div className="poly-obs-notes">
                {notes.map((n) => (
                  <div key={n.id} className="poly-obs-note">
                    <div className="poly-obs-note__head">
                      <span className="poly-obs-note__kind">
                        <span>{friendlyNoteKind(n.kind)}</span>
                        <span aria-hidden="true">·</span>
                        <time
                          className="poly-obs-note__time"
                          dateTime={n.created_at}
                          title={formatMonthDayTime(n.created_at)}
                        >
                          {formatRelativeCompact(n.created_at)}
                        </time>
                      </span>
                      <button
                        type="button"
                        className="poly-obs-note__pin"
                        data-pinned={n.pinned ? 'true' : undefined}
                        aria-label={n.pinned ? 'Unpin note' : 'Pin note'}
                        aria-pressed={n.pinned}
                        title={n.pinned ? 'Unpin note' : 'Pin note'}
                        onClick={() => togglePin(n.id)}
                      >
                        <Pin
                          size={13}
                          strokeWidth={1.75}
                          fill={n.pinned ? 'currentColor' : 'none'}
                          aria-hidden="true"
                        />
                      </button>
                    </div>
                    <div className="poly-obs-note__body">{n.content}</div>
                  </div>
                ))}
              </div>
            )}
          </DrawerSection>

          <DrawerSection>
            <DrawerSectionLabel>CONVERSATION</DrawerSectionLabel>
            <div className="poly-obs-thread">
              {chat.length === 0 && (
                <p className="poly-inspector-empty-line" style={{ margin: 0 }}>
                  {threadId
                    ? 'Ask the Observer anything about this thread.'
                    : 'Start a conversation to talk with the Observer about it.'}
                </p>
              )}
              {chat.map((m) => {
                const isUser = m.role === 'user';
                return (
                  <div
                    key={m.id}
                    className={`poly-obs-turn ${isUser ? 'poly-obs-turn--user' : 'poly-obs-turn--observer'}`}
                  >
                    <div className={`poly-obs-msg ${isUser ? 'poly-obs-msg--user' : 'poly-obs-msg--observer'}`}>
                      {m.content}
                    </div>
                    <time
                      className="poly-obs-msg__time"
                      dateTime={m.created_at}
                      title={formatMonthDayTime(m.created_at)}
                    >
                      {formatRelativeCompact(m.created_at)}
                    </time>
                  </div>
                );
              })}
              {asking && (
                <div className="poly-inspector-empty-line">Observer is thinking…</div>
              )}
            </div>
          </DrawerSection>
        </DrawerBody>
        <div className="poly-obs-footer">
          <form onSubmit={handleSubmit} className="poly-obs-composer">
            <textarea
              ref={inputRef}
              className="poly-obs-input"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void handleSubmit(e as unknown as React.FormEvent);
                }
              }}
              placeholder={threadId ? 'Ask the Observer…' : 'Open a thread to ask…'}
              rows={1}
              disabled={asking || !threadId}
            />
            <button
              type="submit"
              className="poly-obs-send"
              aria-label="Send message to Observer"
              disabled={asking || !input.trim() || !threadId}
            >
              <ArrowUp size={15} strokeWidth={2} aria-hidden="true" />
            </button>
          </form>
        </div>
      </>
    );
  }

  return (
    <>
      <DrawerHeader>
        <DrawerTitle>Observer</DrawerTitle>
        <span style={{
          fontSize: 9, fontFamily: 'var(--font-mono)', textTransform: 'uppercase',
          letterSpacing: 'var(--track-meta)', color: 'var(--text-ghost)',
          padding: '2px 8px', border: '1px solid var(--border)', borderRadius: 'var(--radius-pill)',
          marginLeft: 8,
        }}>
          resident · locked
        </span>
        <DrawerEscChip />
        <DrawerCloseBtn onClick={close} />
      </DrawerHeader>
      <DrawerBody>
        <DrawerSection>
          <div style={{ fontSize: 10, fontFamily: 'var(--font-mono)', textTransform: 'uppercase', letterSpacing: 'var(--track-meta)', color: 'var(--text-whisper)', marginBottom: 8 }}>Notes</div>
          {notes.length === 0 ? (
            <p style={{ color: 'var(--text-ghost)', fontSize: 12, lineHeight: 1.6 }}>
              No observations yet. The Observer is watching this conversation. Notes will appear here as patterns and signals emerge.
            </p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {notes.map((n) => (
                <div key={n.id} style={{
                  padding: '8px 10px',
                  background: 'var(--bg-surface)',
                  border: '1px solid var(--border-faint)',
                  borderLeft: `2px solid ${KIND_COLOR[n.kind]}`,
                  borderRadius: 'var(--radius-sm)',
                }}>
                  <div style={{
                    display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                    fontSize: 9, fontFamily: 'var(--font-mono)', textTransform: 'uppercase',
                    letterSpacing: 'var(--track-meta)', color: 'var(--text-whisper)', marginBottom: 4,
                  }}>
                    <span>{n.kind} · {timeAgo(n.created_at)}</span>
                    <button
                      onClick={() => togglePin(n.id)}
                      style={{
                        background: 'transparent', border: 'none', cursor: 'pointer',
                        color: n.pinned ? 'var(--text-body)' : 'var(--text-whisper)',
                        fontSize: 10, padding: 0,
                      }}
                      title={n.pinned ? 'Unpin' : 'Pin'}
                    >
                      {n.pinned ? '● pinned' : '○ pin'}
                    </button>
                  </div>
                  <div style={{ fontSize: 12, lineHeight: 1.55, color: 'var(--text-body)' }}>
                    {n.content}
                  </div>
                </div>
              ))}
            </div>
          )}
        </DrawerSection>

        <DrawerSection>
          <div style={{ fontSize: 10, fontFamily: 'var(--font-mono)', textTransform: 'uppercase', letterSpacing: 'var(--track-meta)', color: 'var(--text-whisper)', marginBottom: 8 }}>Ask Observer</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 280, overflowY: 'auto', marginBottom: 8 }}>
            {chat.length === 0 && (
              <p style={{ color: 'var(--text-ghost)', fontSize: 12 }}>
                Ask the Observer anything about this thread.
              </p>
            )}
            {chat.map((m) => (
              <div key={m.id} style={{
                padding: '8px 10px',
                background: m.role === 'user' ? 'transparent' : 'var(--bg-surface)',
                border: m.role === 'user' ? '1px dashed var(--border-faint)' : '1px solid var(--border-faint)',
                borderRadius: 'var(--radius-sm)',
                fontSize: 12, lineHeight: 1.55, color: 'var(--text-body)',
                whiteSpace: 'pre-wrap',
              }}>
                <div style={{
                  fontSize: 9, fontFamily: 'var(--font-mono)', textTransform: 'uppercase',
                  letterSpacing: 'var(--track-meta)', color: 'var(--text-whisper)', marginBottom: 4,
                }}>
                  {m.role === 'user' ? 'you' : 'observer'} · {timeAgo(m.created_at)}
                </div>
                {m.content}
              </div>
            ))}
            {asking && (
              <div style={{ fontSize: 11, color: 'var(--text-ghost)', fontStyle: 'italic' }}>
                Observer is thinking…
              </div>
            )}
          </div>
          <form onSubmit={handleSubmit} style={{ display: 'flex', gap: 6 }}>
            <textarea
              ref={inputRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSubmit(e as unknown as React.FormEvent);
                }
              }}
              placeholder="What do you see here?"
              rows={2}
              style={{
                flex: 1, resize: 'none',
                background: 'var(--bg-surface)',
                border: '1px solid var(--border-faint)',
                borderRadius: 'var(--radius-sm)', padding: '6px 8px',
                color: 'var(--text-body)', fontSize: 12,
                fontFamily: 'var(--font-sans)', outline: 'none',
              }}
              disabled={asking || !threadId}
            />
            <button
              type="submit"
              disabled={asking || !input.trim() || !threadId}
              style={{
                padding: '6px 12px', borderRadius: 'var(--radius-pill)',
                background: 'var(--bg-elevated)',
                border: '1px solid var(--border)',
                color: 'var(--text-body)', fontSize: 11, cursor: 'pointer',
                fontFamily: 'var(--font-mono)', textTransform: 'uppercase', letterSpacing: 'var(--track-meta)',
                opacity: (asking || !input.trim()) ? 0.5 : 1,
              }}
            >
              Ask
            </button>
          </form>
        </DrawerSection>
      </DrawerBody>
    </>
  );
}
