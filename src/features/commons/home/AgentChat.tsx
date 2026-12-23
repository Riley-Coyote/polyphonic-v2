import {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import { flushSync } from 'react-dom';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import * as Menu from '@radix-ui/react-dropdown-menu';
import { ArrowUpRight, Check, ChevronDown, FileText, Plus, X } from 'lucide-react';
import ChatView from '@/pages/ChatView';
import {
  splitCitation,
  splitReading,
  withCitation,
  type CompactTurn,
  type SharedReading,
} from '@/components/chat/compactChat';
import RichBody from '@/components/rich/RichBody';
import { AgentOrb } from '@/components/shell/AgentOrb';
import { useIsMobile } from '@/hooks/use-mobile';
import { getChatModelLabel } from '@/lib/chatRuntime';
import { isConnectedChat } from '@/lib/connectedChat';
import { resolveModelMindId } from '@/lib/modelMinds';
import { plainExpressionText } from '@/lib/ink';
import { useAgentSettingsStore } from '@/stores/agentSettingsStore';
import { useAuthStore } from '@/stores/authStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { useThreadStore, type Message, type Thread } from '@/stores/threadStore';
import { commonsLink } from '../session';
import { CommonsProgress } from '../components/CommonsProgress';
import { readingAnchor } from '../library/sharedReading';
import {
  ReadingChat,
  ReadingDock,
  arrival,
  marginPanel,
  settleFold,
  sheetShare,
  usePaper,
  type FigurePoint,
  type SheetHeight,
} from '../library/readingContext';
import type { QuotedPassage } from '../types';
import { useStore } from 'zustand';
import { signInToRead } from './layout';
import { ReadingPresence, ReadingTurn, ReadingPrompts, type Paper } from './ChatReading';
import { Composer } from '../components/Composer';
import { ExampleScene, useMember } from './context';
import { Face } from './Controls';
import type { AvatarSize } from '../components/CommonsBadges';
import type { Entry } from './entries';
import {
  prepareWork,
  companions,
  initialChat,
  recentChats,
  type ChatTarget,
  type Companion,
} from './agentChatModel';
import PolyphonicMark from '@/components/PolyphonicMark';
import { GuideChat } from '@/components/guide/LucaGuideOverlay';
import {
  GuideName,
  WaitingFor,
  WindowHeader,
  WindowLog,
  type WindowControls,
} from '@/components/guide/GuideWindow';
import { guidePath, routeInfo } from '@/lib/lucaGuide';
import { Go } from '../links';
import { fadeTime, reducedMotion, spring, springEasing, springReach, springTime } from '@/components/guide/spring';

interface WindowProps extends WindowControls {
  guide: boolean;
  switchGuide: (guide: boolean) => void;
  work?: Entry;
  discuss: (entry: Entry) => void;
  clearWork: () => void;
  onUnread: (unread: boolean) => void;
}

// A mind with a Commons profile wears that face here too, the one on its profile. Any other agent keeps the
// app's own mark.
function MindFace({ id, size, busy }: { id: string; size: AvatarSize; busy?: boolean }) {
  const { profiles } = useMember();
  const mind = useMemo(() => {
    for (const p of profiles.values()) if (p.kind !== 'human' && (p.polyphonicAgentId ?? p.handle) === id) return p;
  }, [profiles, id]);
  if (mind) return <Face person={mind} size={size} />;
  return <AgentOrb residentKey={id} size={orbSize[size]} working={busy} />;
}
const orbSize: Record<AvatarSize, number> = { s: 20, m: 28, l: 36, xl: 72 };

function threadTitle(thread?: Thread) {
  return (thread?.title && plainExpressionText(thread.title).trim()) || 'New chat';
}

function agentName(agents: Companion[], id: string, thread?: Thread) {
  if (thread?.runtime_mode === 'classic' && thread.selected_model) {
    const mind = resolveModelMindId(thread.selected_model);
    return agents.find((a) => a.id === mind)?.name ?? getChatModelLabel(thread.selected_model);
  }
  return agents.find((a) => a.id === id)?.name ?? id;
}

function ChatSelector({
  agents,
  chats,
  target,
  select,
  busy,
  windowProps,
  paper,
  saved,
}: {
  agents: Companion[];
  chats: Thread[];
  target: ChatTarget;
  select: (target: ChatTarget) => void;
  busy: boolean;
  windowProps: WindowProps;
  paper?: Paper;
  saved?: { title: string; clear: () => void };
}) {
  const { guide, switchGuide, work, clearWork } = windowProps;
  const { pathname } = useLocation();
  const current = chats.find((t) => t.id === target.threadId);
  // A direct visit to the Guide has no open agent conversation to resume.
  const resume = guide && !!paper;
  const recent = resume && current ? chats.filter((t) => t.id !== current.id) : chats;
  const agent = agentName(agents, target.agentId, current);
  const name = guide ? 'Polyphonic Guide' : agent;
  const subtitle = guide ? 'App help · ' + routeInfo(guidePath(pathname)).pageTitle : threadTitle(current);
  return (
    <div className="ch-chat-identity">
      <Menu.Root modal={false}>
        <Menu.Trigger
          className="ch-chat-person"
          aria-label={'Switch agent or chat, ' + name}
          title={subtitle}
        >
          {guide ? (
            <PolyphonicMark size={28} />
          ) : (
            <MindFace id={target.agentId} size="m" busy={busy} />
          )}
          <span>
            <strong>
              <span>{guide ? <GuideName /> : name}</span>
              <ChevronDown aria-hidden="true" />
            </strong>
            {(guide || (!paper?.page && !work && !saved)) && <small>{subtitle}</small>}
          </span>
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Content className="ch-menu ch-chat-menu" align="start" collisionPadding={12} sideOffset={6}>
            {resume && (
              <Menu.Item onSelect={() => switchGuide(false)}>
                <MindFace id={target.agentId} size="s" busy={busy} />
                <span>
                  Back to {agent}
                  <small>{threadTitle(current)}</small>
                </span>
              </Menu.Item>
            )}
            {!guide && (
              <Menu.Item onSelect={() => switchGuide(true)}>
                <PolyphonicMark size={18} />
                <span>
                  Polyphonic Guide<small>Help with the app</small>
                </span>
              </Menu.Item>
            )}
            {(resume || !guide) && <Menu.Separator />}
            <Menu.Label>New chat with</Menu.Label>
            {agents.map((a) => (
              <Menu.Item key={a.id} disabled={busy} onSelect={() => select({ agentId: a.id })}>
                <MindFace id={a.id} size="s" />
                <span>{a.name}</span>
                {!guide && !current && target.agentId === a.id ? <Check /> : <Plus />}
              </Menu.Item>
            ))}
            {recent.length > 0 && (
              <>
                <Menu.Separator />
                <Menu.Label>Recent chats</Menu.Label>
                {recent.slice(0, 12).map((t) => (
                  <Menu.Item
                    key={t.id}
                    disabled={busy}
                    onSelect={() => select({ agentId: t.agent_id, threadId: t.id })}
                  >
                    <span>
                      {threadTitle(t)}
                      <small>
                        {agentName(agents, t.agent_id, t)}
                        {isConnectedChat(t) && ' · Connected'}
                      </small>
                    </span>
                    {!guide && current?.id === t.id && <Check />}
                  </Menu.Item>
                ))}
              </>
            )}
            <Menu.Separator />
            <Menu.Item asChild>
              <Link to="/chat">
                All chats <ArrowUpRight />
              </Link>
            </Menu.Item>
          </Menu.Content>
        </Menu.Portal>
      </Menu.Root>
      {!guide &&
        (paper?.page ? (
          <ReadingPresence paper={paper} agent={name} />
        ) : (
          (work || saved) && (
            <WorkPresence
              entry={work}
              saved={saved?.title}
              agent={name}
              clear={work ? clearWork : saved.clear}
            />
          )
        ))}
    </div>
  );
}

function WorkPresence({
  entry,
  saved,
  agent,
  clear,
}: {
  entry?: Entry;
  saved?: string;
  agent: string;
  clear: () => void;
}) {
  const { profiles } = useMember();
  const title = entry?.title || entry?.label || saved;
  const byline = entry?.by.map((h) => profiles.get(h)?.displayName ?? h).join(' & ');
  const label = byline ? title + ' · ' + byline : title;
  return (
    <Menu.Root modal={false}>
      <Menu.Trigger className="ch-reading-presence" title={label} aria-label={'Discussing ' + title}>
        <FileText aria-hidden="true" />
        <span key={title}>{title}</span>
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content
          className="ch-menu ch-chat-menu ch-reading-options"
          align="start"
          collisionPadding={12}
          sideOffset={6}
        >
          <Menu.Label>
            <strong>{label}</strong>
            {agent} can read the title, credits and published description with your next message. This stays
            in your chat.
          </Menu.Label>
          <Menu.Item onSelect={clear}>
            <X /> Stop discussing this work
          </Menu.Item>
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}

function AddSource({ attach }: { attach: (entry: Entry) => void }) {
  const { entries, profiles, saved } = useMember();
  const { pathname } = useLocation();
  const [items, setItems] = useState<Entry[]>([]);
  const update = (open: boolean) => {
    if (!open) return;
    const paths = new Set([pathname]);
    const box = document.querySelector('.ch-workspace .ch-main')?.getBoundingClientRect();
    if (box) {
      document.querySelectorAll<HTMLElement>('.ch-workspace [data-entry]').forEach((el) => {
        const rect = el.getBoundingClientRect();
        if (rect.bottom > box.top + 70 && rect.top < box.bottom && el.dataset.entry)
          paths.add(el.dataset.entry);
      });
    }
    saved.forEach((path) => paths.add(path));
    const byPath = new Map(entries.map((entry) => [entry.path, entry]));
    const sources = Array.from(paths, (path) => byPath.get(path)).filter((e): e is Entry => Boolean(e));
    setItems([...new Set([...sources, ...entries])].slice(0, 12));
  };
  if (!entries.length) return null;
  return (
    <Menu.Root modal={false} onOpenChange={update}>
      <Menu.Trigger
        className="ch-composer-icon"
        title="Discuss a work from Commons"
        aria-label="Add from Commons"
      >
        <Plus />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content
          className="ch-menu ch-chat-menu"
          side="top"
          align="start"
          collisionPadding={12}
          sideOffset={8}
        >
          <Menu.Label>Discuss a work</Menu.Label>
          {items.map((e) => (
            <Menu.Item key={e.path} onSelect={() => attach(e)}>
              <span>
                {e.title || e.body || e.label}
                <small>{e.by.map((h) => profiles.get(h)?.displayName ?? h).join(' & ')}</small>
              </span>
              <Plus />
            </Menu.Item>
          ))}
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}

const root = commonsLink('');

function Turn({
  message,
  expand,
  shared,
  minimize,
}: {
  message: Message;
  expand: () => void;
  shared?: SharedReading;
  minimize: () => void;
}) {
  const own = message.role === 'user';
  const reading = own && splitReading(message.content || '');
  const { text, source } = splitCitation(reading ? reading.text : message.content || '', root);
  if (message.kind === 'permission_request' || message.kind === 'agent_forge_proposal') {
    return (
      <button type="button" className="ch-chat-link" onClick={expand}>
        Review request in Chats <ArrowUpRight />
      </button>
    );
  }
  if (message.kind === 'agent_error')
    return (
      <p className="ch-chat-error" role="alert">
        {text || 'This reply couldn’t finish.'}
      </p>
    );
  if (!text && !source && !message.attachments?.length) return null;
  return (
    <div className={own ? 'ch-chat-own' : 'ch-chat-reply'}>
      {Boolean(message.attachments?.length) && (
        <button type="button" className="ch-chat-link" onClick={expand}>
          View attachments in Chats <ArrowUpRight />
        </button>
      )}
      {reading && <ReadingTurn shared={reading} minimize={minimize} />}
      {source && (
        <Go className="ch-chat-link" to={source.path}>
          <FileText />
          {source.label}
        </Go>
      )}
      {text &&
        (own ? (
          <span>{plainExpressionText(text)}</span>
        ) : shared ? (
          <ReadingTurn shared={shared} reply={text} messageId={message.id} minimize={minimize} />
        ) : (
          <RichBody source={text} messageId={message.id} />
        ))}
      {message.metadata?.send_failed === true && (
        <small role="alert">Couldn’t send. Open in Chats to retry.</small>
      )}
    </div>
  );
}

function readingForReply(turns: CompactTurn['messages'], i: number) {
  const question = turns[i - 1];
  return question?.role === 'user' && turns[i]?.role === 'assistant'
    ? splitReading(question.content || '')
    : undefined;
}

function Transcript({
  turn,
  visible,
  expand,
  onUnread,
  agent,
  minimize,
}: {
  turn: CompactTurn;
  visible: boolean;
  expand: () => void;
  onUnread: WindowProps['onUnread'];
  agent: Companion;
  minimize: () => void;
}) {
  const reading = useContext(ReadingChat);
  const { messages, response, streaming, pendingText, loading } = turn;
  const last = messages.at(-1);
  const turns = messages.filter((m) => m.role === 'assistant' || m.role === 'user');
  const mirrored = last?.role === 'assistant' && response && last.content?.trim() === response.trim();
  return (
    <WindowLog
      visible={visible}
      label="Chat messages"
      last={last}
      busy={streaming || loading}
      onUnread={onUnread}
    >
      {!turns.length &&
        !pendingText &&
        !streaming &&
        !turn.retryLoad &&
        (loading ? (
          <p className="ch-chat-loading">
            <CommonsProgress>Loading conversation…</CommonsProgress>
          </p>
        ) : (
          <div className="ch-chat-empty" data-reading={reading?.paired || undefined}>
            {reading?.paired ? (
              !turn.input && !turn.needsKey && <ReadingPrompts edit={turn.edit} />
            ) : (
              <>
                <MindFace id={agent.id} size="l" />
                <strong>{agent.name}</strong>
              </>
            )}
          </div>
        ))}
      {turns.map((message, i) => (
        <Turn
          key={message.id}
          message={message}
          expand={expand}
          minimize={minimize}
          shared={readingForReply(turns, i)}
        />
      ))}
      {pendingText && !turns.length && (
        <div className="ch-chat-own">{splitReading(pendingText)?.text ?? pendingText}</div>
      )}
      {streaming &&
        !mirrored &&
        (response ? (
          <div className="ch-chat-reply">
            <RichBody source={response} streaming />
          </div>
        ) : (
          <WaitingFor name={agent.name} saving={turn.saving} />
        ))}
    </WindowLog>
  );
}

function Compose({
  turn,
  agent,
  windowProps,
  preview,
  connected,
  paper,
  draft,
}: {
  draft: ReturnType<typeof splitCitation>;
  paper: Paper;
  turn: CompactTurn;
  agent: Companion;
  windowProps: WindowProps;
  preview: boolean;
  connected?: { title: string; open: () => void };
}) {
  const { profiles, viewer } = useMember();
  const me = viewer && profiles.get(viewer.handle);
  const location = useLocation();
  const [placeError, setPlaceError] = useState(false);
  const mobile = useIsMobile();
  const textarea = useRef<HTMLTextAreaElement>(null);
  const { loading, streaming, edit, error, retryLoad, stop, needsKey } = turn;
  const { text, source } = draft;
  const { work, discuss, clearWork, visible } = windowProps;
  const focus = () => textarea.current?.focus({ preventScroll: true });
  const pairing = paper.room?.selection ?? paper.room?.datum ?? paper.page?.post.id ?? work?.path;
  useLayoutEffect(() => {
    if (!pairing || mobile || !visible) return;
    const raf = requestAnimationFrame(() => {
      if (!document.activeElement?.closest('.ch-frame-switch')) focus();
    });
    return () => cancelAnimationFrame(raf);
  }, [pairing, mobile, visible]);
  useEffect(() => {
    if (!visible || mobile) return;
    const raf = requestAnimationFrame(() => {
      // Restoring the workspace or dismissing another panel shouldn't
      // steal focus from the control the reader was using.
      const active = document.activeElement;
      if (active === document.body || active?.closest('.ch-chat-trigger, .ch-agent-chat')) focus();
    });
    return () => cancelAnimationFrame(raf);
  }, [visible, mobile, agent.id]);
  // Switching to a chat with a saved citation shouldn't silently drop that
  // excerpt, or send the paper alongside a draft meant for another work.
  const conflict = Boolean(source && (paper.page || work));
  const disabled = conflict || !text.trim() || streaming || loading || needsKey || Boolean(retryLoad);
  function send() {
    if (disabled || !visible) return;
    const reading = paper.page
      ? paper.prepare()?.content
      : work &&
        prepareWork(
          work,
          work.by.map((h) => profiles.get(h)?.displayName ?? h),
        );
    if ((paper.page || work) && !reading) {
      setPlaceError(true);
      return;
    }
    setPlaceError(false);
    turn.send(reading, paper.page ? paper.saved : work ? clearWork : undefined);
  }
  const anchor = paper.room?.page
    ? readingAnchor(paper.room.page.section.id, paper.room.selection, paper.room.datum)
    : location.hash;
  return (
    <div className="ch-chat-foot">
      {error && (
        <div role="alert" className="ch-chat-error">
          {error}{' '}
          {retryLoad && (
            <button type="button" onClick={retryLoad}>
              Retry
            </button>
          )}
        </div>
      )}
      {needsKey && (
        <p className="ch-chat-status">
          <Link to="/settings/models">Connect a model</Link> to message {agent.name}
          {connected ? (
            <>
              {' '}
              or{' '}
              <button type="button" onClick={connected.open}>
                open your connected chat “{connected.title}”
              </button>
            </>
          ) : (
            !import.meta.env.DEV && (
              <>
                , or <Link to="/chat/credits">chat with Luca using credits</Link>
              </>
            )
          )}
          .
        </p>
      )}
      {conflict && (
        <p className="ch-chat-status" role="status">
          Your draft already mentions {source.label}.{' '}
          <button type="button" onClick={() => edit(text)}>
            Remove that reference
          </button>{' '}
          or{' '}
          <button type="button" onClick={work ? clearWork : paper.room.stop}>
            continue without this {work ? 'work' : 'paper'}
          </button>
          .
        </p>
      )}
      {placeError && work && (
        <div role="alert" className="ch-chat-error">
          This work is unavailable.{' '}
          <button type="button" onClick={clearWork}>
            Continue without it
          </button>
        </div>
      )}
      {placeError && paper.page && (
        <div role="alert" className="ch-chat-error">
          This part couldn’t fit. Shorten your question or{' '}
          <button type="button" onClick={paper.room.stop}>
            stop reading together
          </button>
          .
        </div>
      )}
      {/* A chat with a mind is private to the two of you. */}
      <Composer
        ref={textarea}
        reach="private"
        visible={visible}
        voice={me && { who: me, audience: 'only you and ' + agent.name }}
        label={'Message ' + agent.name}
        placeholder={'Message ' + agent.name + '…'}
        sendLabel="Send chat message"
        value={text}
        onChange={(value) => {
          setPlaceError(false);
          edit(withCitation(value, source?.quote));
        }}
        onSend={send}
        stop={stop}
        ready={!disabled}
        readOnly={turn.saving}
        attach={!paper.page && !source ? <AddSource attach={discuss} /> : undefined}
      />
      {preview && (
        <p className="ch-chat-sample">
          Sample replies · <a href={signInToRead(location.pathname, anchor)}>Sign in to Polyphonic</a>
        </p>
      )}
    </div>
  );
}

function ChatSurface({
  turn,
  windowProps,
  agent,
  agents,
  chats,
  target,
  select,
  expand,
  local,
}: {
  turn: CompactTurn;
  windowProps: WindowProps;
  agent: Companion;
  agents: Companion[];
  chats: Thread[];
  target: ChatTarget;
  select: (target: ChatTarget) => void;
  expand: () => void;
  local: boolean;
}) {
  const paper = usePaper(turn);
  // Older drafts may contain an explicit link. It remains removable under
  // the name and is never silently replaced by a newly opened paper.
  const draft = splitCitation(turn.input, root);
  const { guide, visible, minimize, onUnread } = windowProps;
  const dock = useContext(ReadingDock);
  const holding = useMarginForPanel(dock?.mode, visible && !guide, minimize, paper.room);
  useDockedPage((dock?.mode === 'column' && visible) || holding === 'column');
  const connected = chats.find((t) => isConnectedChat(t) && t.selected_model);
  const identity = (
    <ChatSelector
      agents={agents}
      chats={chats}
      target={target}
      select={select}
      busy={turn.streaming}
      windowProps={windowProps}
      paper={paper}
      saved={draft.source && { title: draft.source.label, clear: () => turn.edit(draft.text) }}
    />
  );

  // ChatView stays mounted when asking for help. Its stream, reading scope,
  // draft and scroll position never enter the Guide conversation.
  return (
    <>
      {dock?.mode === 'sheet' && !guide && (
        <SheetHandle sheet={dock.sheet} setSheet={dock.setSheet} close={minimize} />
      )}
      {guide ? (
        <GuideChat controls={windowProps} identity={identity} />
      ) : (
        <WindowHeader controls={windowProps} identity={identity}>
          <button
            className="ch-chat-icon"
            type="button"
            title="Open in Chats"
            aria-label="Open in Chats"
            disabled={turn.streaming && !target.threadId}
            onClick={expand}
          >
            <ArrowUpRight />
          </button>
        </WindowHeader>
      )}
      <div className="ch-agent-surface" hidden={guide}>
        <Transcript
          turn={turn}
          visible={visible && !guide}
          expand={expand}
          onUnread={onUnread}
          agent={agent}
          minimize={minimize}
        />
        <Compose
          turn={turn}
          agent={agent}
          windowProps={{ ...windowProps, visible: visible && !guide }}
          paper={paper}
          draft={draft}
          preview={local}
          connected={
            connected && {
              title: threadTitle(connected).slice(0, 65),
              open: () => select({ agentId: connected.agent_id, threadId: connected.id }),
            }
          }
        />
      </div>
    </>
  );
}

// The narrowest window where the column fits beside a whole paper (reading.css): below it, a sheet.
const wideQuery = '(min-width: 1200px)';
function subscribeWide(change: () => void) {
  const query = window.matchMedia(wideQuery);
  query.addEventListener('change', change);
  return () => query.removeEventListener('change', change);
}
const isWide = () => window.matchMedia(wideQuery).matches;

// Reading together, the chat stops floating. From 1200 wide it takes the column where "In this paper"
// sits, and the page makes room for it; below that it is a sheet under the paper. The page's own
// layout answers to these attributes (reading.css), and the window gives up its corner while docked.
function useReadingDock({ visible }: WindowProps) {
  const paired = useContext(ReadingChat)?.paired ?? false;
  const wide = useSyncExternalStore(subscribeWide, isWide, () => true);
  const mode: 'column' | 'sheet' | undefined = paired ? (wide ? 'column' : 'sheet') : undefined;
  const [sheet, setSheet] = useState<SheetHeight>('rest');
  useLayoutEffect(() => {
    if (!visible) return;
    // Every opening rests at the same height, whatever the last one was dragged to.
    setSheet('rest');
    const panel = document.getElementById('commons-agent-chat');
    panel?.style.removeProperty('--cl-sheet-drag');
    panel?.style.removeProperty('transform');
    if (panel) delete panel.dataset.dragging;
  }, [visible]);
  useLayoutEffect(() => {
    const panel = document.getElementById('commons-agent-chat');
    if (!panel || !mode) return;
    panel.dataset.docked = mode;
    return () => {
      delete panel.dataset.docked;
    };
  }, [mode]);
  useLayoutEffect(() => {
    const panel = document.getElementById('commons-agent-chat');
    if (!panel || mode !== 'sheet') return;
    panel.dataset.sheet = sheet;
    return () => {
      delete panel.dataset.sheet;
    };
  }, [mode, sheet]);
  return useMemo(() => ({ mode, sheet, setSheet }), [mode, sheet]);
}

// Docking is one move that never re-wraps the paragraph being read. The menu folds ("fold") and, with it,
// "In this paper" fades out in the fade's time; the paper keeps its width as the page widens. 60ms in, the
// chat fades in and rises on the spring, once the page has room for it (on a narrow workspace, nine tenths
// into the fold). With the list gone, the paper moves aside if it must and the reading bar narrows to the
// paper's measure, both on the paper's spring ("true"). Closing runs it backwards: the chat sinks as the
// bar widens and the paper returns, then the list fades back and the menu unfolds. A page arriving with
// the chat already open arrives docked, without motion; with reduced motion nothing travels and each
// state arrives at once.
let dockTurn = 0;
const transitionsOf = (el: Element | null, property: string) =>
  (el?.getAnimations() ?? []).filter(
    (a): a is CSSTransition => a instanceof CSSTransition && a.transitionProperty.startsWith(property),
  );
const afterAll = (animations: Animation[], then: () => void) =>
  animations.length ? void Promise.allSettled(animations.map((a) => a.finished)).then(then) : then();
// The reading bar reaches into the margin's gutter: its tools and rules stop at the paper's measure, by
// padding and inset, and the rest of its width holds "In this paper".
function barBox(bar: HTMLElement) {
  return {
    width: bar.getBoundingClientRect().width,
    padding: parseFloat(getComputedStyle(bar).paddingRight) || 0,
    rule: parseFloat(getComputedStyle(bar, '::before').right) || 0,
  };
}
// Change the page's layout, then carry the paper from where it was to where it lands on the spring, by
// transform alone, so its lines keep their breaks in every frame. The reading bar's width follows on the
// same spring, its padding and rules with it, so its tools and rule hold still at the paper's measure.
function glide(change: () => void) {
  const paper = document.querySelector<HTMLElement>('.ch-home[data-layout="app"] .pc-thread-stream-layout[data-article]');
  const bar = paper?.querySelector<HTMLElement>('.cl-reading-bar');
  const before = paper?.getBoundingClientRect().left;
  const from = bar && barBox(bar);
  change();
  if (!paper || before === undefined || reducedMotion()) return [];
  const timing = { duration: springTime, easing: springEasing() };
  const moves: Animation[] = [];
  const dx = before - paper.getBoundingClientRect().left;
  if (Math.abs(dx) >= 0.5) moves.push(paper.animate([{ transform: `translateX(${dx}px)` }, { transform: 'none' }], timing));
  const to = bar && barBox(bar);
  if (bar && from && to && Math.abs(from.width - to.width) >= 0.5) {
    moves.push(
      bar.animate(
        [
          { width: from.width + 'px', paddingRight: from.padding + 'px' },
          { width: to.width + 'px', paddingRight: to.padding + 'px' },
        ],
        timing,
      ),
    );
    for (const pseudoElement of ['::before', '::after'])
      moves.push(bar.animate([{ right: from.rule + 'px' }, { right: to.rule + 'px' }], { ...timing, pseudoElement }));
  }
  return moves;
}
const riseAt = 0.9;
/** The chat starts this long after the list begins to fade. */
const chatAfter = 60;
const dockPanel = () => document.getElementById('commons-agent-chat');
function useDockedPage(on: boolean) {
  useLayoutEffect(() => {
    if (!on) return;
    const root = document.documentElement;
    const turn = ++dockTurn;
    const timers: number[] = [];
    root.dataset.readingTogether = 'fold';
    const rise = () => {
      const panel = dockPanel();
      if (dockTurn === turn && panel) panel.dataset.risen = '';
    };
    if (performance.now() - arrival.at < 50 || reducedMotion()) {
      root.dataset.readingTogether = 'true';
      rise();
      settleFold();
    } else {
      // The page has room for the chat at once on a wide workspace, and nine tenths into the menu's fold
      // on a narrow one, which is already room enough for the paper to keep its lines.
      const fold = transitionsOf(document.querySelector('.poly-rail-slot:has(.ch-sidebar)'), 'width');
      const reach = springReach(riseAt);
      const room = Math.max(0, ...fold.map((t) => reach - Number(t.currentTime ?? 0)));
      let settled = false;
      const settle = () => {
        if (settled || dockTurn !== turn) return;
        settled = true;
        glide(() => (root.dataset.readingTogether = 'true'));
      };
      timers.push(window.setTimeout(rise, Math.max(chatAfter, room)));
      // The list is out of sight before the bar narrows beneath it.
      timers.push(window.setTimeout(settle, Math.max(fadeTime, room)));
      if (fold.length) afterAll(fold, () => timers.push(window.setTimeout(settle, fadeTime)));
    }
    return () => {
      const leaving = ++dockTurn;
      timers.forEach(clearTimeout);
      // After the commit, once the window is marked as leaving, so it sinks rather than vanishes.
      queueMicrotask(() => {
        if (dockTurn !== leaving) return;
        const panel = dockPanel();
        if (panel) delete panel.dataset.risen;
        // Leaving the paper altogether: the next page arrives unfolded.
        if (!document.querySelector('.cl-reading-bar')) {
          delete root.dataset.readingTogether;
          settleFold();
          return;
        }
        const paper = glide(() => (root.dataset.readingTogether = 'fold'));
        const chat = panel?.getAnimations() ?? [];
        afterAll([...paper, ...chat], () => {
          if (dockTurn === leaving) delete root.dataset.readingTogether;
        });
      });
    };
  }, [on]);
}

// One thing in the margin. Opening a reply panel on a passage while the chat is docked sends the
// chat to its button, keeping the page's layout and the conversation; closing the panel brings it
// back, still reading with the same passage or point.
function useMarginForPanel(
  mode: 'column' | 'sheet' | undefined,
  visible: boolean,
  minimize: () => void,
  room: ReturnType<typeof usePaper>['room'],
) {
  const panel = useStore(marginPanel, (s) => s.post);
  const [holding, setHolding] = useState<'column' | 'sheet'>();
  const held = useRef<{ post: string; selection?: QuotedPassage; datum?: FigurePoint }>();
  useLayoutEffect(() => {
    if (panel && mode && visible && !held.current) {
      held.current = { post: panel, selection: room?.selection, datum: room?.datum };
      setHolding(mode);
      minimize();
    } else if (!panel && held.current) {
      const { post, selection, datum } = held.current;
      held.current = undefined;
      setHolding(undefined);
      if (room?.page?.post.id === post) room.start(selection, datum);
    }
  }, [panel, mode, visible, minimize, room]);
  return holding;
}

const sheetOrder: SheetHeight[] = ['low', 'rest', 'full'];
// Where a released sheet can come to rest, as shares of the screen. Closed is a stop like the others.
const sheetStops: [SheetHeight | 'closed', number][] = [
  ['closed', 0],
  ...sheetOrder.map((h): [SheetHeight, number] => [h, sheetShare[h]]),
];
/** How far ahead a release looks: the sheet stops where the finger was heading. */
const projection = 150;

// The sheet's handle. Dragging moves the sheet with the finger exactly; letting go projects the
// finger's speed ahead and the sheet springs to the nearest stop, starting at that same speed, so a
// flick carries further than a slow drag. A tap raises a resting sheet and returns any other to rest;
// the arrow keys step through the same heights.
function SheetHandle({
  sheet,
  setSheet,
  close,
}: {
  sheet: SheetHeight;
  setSheet: (height: SheetHeight) => void;
  close: () => void;
}) {
  const drag = useRef<{
    pointer: number;
    y: number;
    height: number;
    moved: boolean;
    done: boolean;
    trail: { t: number; y: number }[];
  }>();
  const release = useRef<() => void>();
  useEffect(() => () => release.current?.(), []);
  const panelOf = (el: Element) => el.closest<HTMLElement>('.ch-agent-chat');
  function speed(trail: { t: number; y: number }[], now: number) {
    // Pixels per millisecond, down positive, over the last few events. A finger that stopped has none.
    const recent = trail.filter((p) => now - p.t < 90);
    if (recent.length < 2 || now - recent[recent.length - 1].t > 60) return 0;
    const first = recent[0];
    const last = recent[recent.length - 1];
    return (last.y - first.y) / Math.max(1, last.t - first.t);
  }
  function finish(el: HTMLElement, cancel: boolean, now: number) {
    const gesture = drag.current;
    const panel = panelOf(el);
    if (!gesture || gesture.done || !panel) return;
    gesture.done = true;
    if (el.hasPointerCapture(gesture.pointer)) el.releasePointerCapture(gesture.pointer);
    const settle = () => {
      panel.style.removeProperty('--cl-sheet-drag');
      delete panel.dataset.dragging;
    };
    if (!gesture.moved || cancel) return settle();
    const v = speed(gesture.trail, now);
    const height = panel.getBoundingClientRect().height;
    const ahead = (height - v * projection) / innerHeight;
    const [stop, share] = sheetStops.reduce((near, s) => (Math.abs(s[1] - ahead) < Math.abs(near[1] - ahead) ? s : near));
    if (reducedMotion()) {
      settle();
      return stop === 'closed' ? close() : setSheet(stop);
    }
    // The spring takes over at the finger's own speed (px/s).
    if (stop === 'closed') {
      release.current = spring(
        0,
        height,
        v * 1000,
        (y) => panel.style.setProperty('transform', 'translateY(' + y + 'px)'),
        () => {
          // Already below the edge: leave its height and place as they are until it is hidden. The
          // next opening starts it afresh.
          release.current = undefined;
          close();
        },
      );
      return;
    }
    release.current = spring(
      height,
      share * innerHeight,
      -v * 1000,
      (h) => panel.style.setProperty('--cl-sheet-drag', h + 'px'),
      () => {
        release.current = undefined;
        // Hand the resting height back to the stylesheet in the same frame.
        flushSync(() => setSheet(stop));
        settle();
      },
    );
  }
  return (
    <button
      type="button"
      className="cl-sheet-handle"
      aria-label={sheet === 'full' ? 'Lower the chat' : 'Raise the chat'}
      aria-description="Drag to resize the chat, or down to close it. Arrow keys step through its heights."
      onClick={() => {
        if (drag.current?.moved) return;
        setSheet(sheet === 'rest' ? 'full' : 'rest');
      }}
      onKeyDown={(event: KeyboardEvent) => {
        const step = event.key === 'ArrowUp' ? 1 : event.key === 'ArrowDown' ? -1 : 0;
        if (!step) return;
        event.preventDefault();
        const next = sheetOrder[sheetOrder.indexOf(sheet) + step];
        if (next) setSheet(next);
      }}
      onPointerDown={(event: PointerEvent<HTMLButtonElement>) => {
        const panel = panelOf(event.currentTarget);
        if (!panel || !event.isPrimary || event.button !== 0) return;
        // Catch a sheet still settling from the last release where it is.
        release.current?.();
        release.current = undefined;
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = {
          pointer: event.pointerId,
          y: event.clientY,
          height: panel.getBoundingClientRect().height,
          moved: false,
          done: false,
          trail: [{ t: event.timeStamp, y: event.clientY }],
        };
      }}
      onPointerMove={(event: PointerEvent<HTMLButtonElement>) => {
        const gesture = drag.current;
        const panel = panelOf(event.currentTarget);
        if (!gesture || gesture.done || !panel || event.pointerId !== gesture.pointer) return;
        const dy = event.clientY - gesture.y;
        gesture.trail.push({ t: event.timeStamp, y: event.clientY });
        if (gesture.trail.length > 12) gesture.trail.shift();
        if (!gesture.moved && Math.abs(dy) < 4) return;
        gesture.moved = true;
        panel.dataset.dragging = '';
        const room = panel.parentElement?.clientHeight ?? innerHeight;
        const height = Math.min(room, Math.max(0, gesture.height - dy));
        panel.style.setProperty('--cl-sheet-drag', height + 'px');
      }}
      onPointerUp={(event) => finish(event.currentTarget, false, event.timeStamp)}
      onPointerCancel={(event) => finish(event.currentTarget, true, event.timeStamp)}
      onLostPointerCapture={(event) => finish(event.currentTarget, false, event.timeStamp)}
    >
      <span aria-hidden="true" />
    </button>
  );
}

export default function AgentChat(props: WindowProps) {
  const dock = useReadingDock(props);
  return (
    <ReadingDock.Provider value={dock}>
      <ChatWindow {...props} />
    </ReadingDock.Provider>
  );
}

function ChatWindow(props: WindowProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const local = useContext(ExampleScene)?.chat;
  const readingPaired = Boolean(useContext(ReadingChat)?.paired);
  const readingThreadFromState = (location.state as { readingThread?: string } | null)?.readingThread;
  const returningTo = useRef(readingThreadFromState);
  const startingWithReading = useRef(readingPaired || Boolean(readingThreadFromState));
  useEffect(() => {
    returningTo.current = readingThreadFromState;
    startingWithReading.current = readingPaired || Boolean(readingThreadFromState);
  }, [readingThreadFromState, readingPaired]);
  const member = useAuthStore((s) => s.user?.id);
  const owner = local ? 'local-preview' : member;
  const agents = useAgentSettingsStore((s) => s.agents);
  const threads = useThreadStore((s) => s.threads);
  const load = useThreadStore((s) => s.loadThreads);
  const loadAgents = useAgentSettingsStore((s) => s.load);
  const choices = useMemo(() => companions(agents), [agents]);
  const chats = useMemo(() => recentChats(threads, owner, choices), [threads, owner, choices]);
  const [target, setTarget] = useState<ChatTarget | null>(null);
  const [pendingThreadId, setPendingThreadId] = useState<string | null>(null);
  // A direct visit from app help needs the picker, not a subscription to
  // the last agent conversation. Mount Chats only after the reader asks.
  const [visitedAgent, setVisitedAgent] = useState(!props.guide);
  useEffect(() => {
    if (!props.guide) setVisitedAgent(true);
  }, [props.guide]);
  const [key, setKey] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const onCreate = useCallback((id: string) => {
    setPendingThreadId(id);
    setTarget((t) => (t ? { ...t, threadId: id } : t));
  }, []);
  useEffect(() => {
    if (pendingThreadId && chats.some((t) => t.id === pendingThreadId)) {
      setPendingThreadId(null);
    }
  }, [pendingThreadId, chats]);
  useEffect(() => {
    if (!owner) return;
    let active = true;
    let error = false;
    setFailed(false);
    const fail = () => {
      error = true;
    };
    void Promise.all([load(fail), local ? undefined : loadAgents(owner)])
      .catch(fail)
      .then(() => {
        if (!active) return;
        if (error) return setFailed(true);
        const roster = companions(useAgentSettingsStore.getState().agents);
        const state = useThreadStore.getState();
        const available = recentChats(state.threads, owner, roster);
        if (startingWithReading.current) {
          const saved = available.find((t) => t.id === returningTo.current);
          if (saved) return setTarget({ agentId: saved.agent_id, threadId: saved.id });
          if (roster.length) return setTarget({ agentId: roster[0].id });
        }
        setTarget(
          initialChat(
            available,
            state.currentThreadId,
            roster,
            useSettingsStore.getState().last_chat_target_id,
          ),
        );
      });
    return () => {
      active = false;
    };
  }, [attempt, owner, load, loadAgents, local]);

  const select = (next: ChatTarget) => {
    props.switchGuide(false);
    if (next.agentId === target?.agentId && next.threadId === target?.threadId) return;
    setPendingThreadId(null);
    setTarget(next);
    setKey((n) => n + 1);
  };
  const thread =
    chats.find((t) => t.id === target?.threadId) ??
    threads.find((t) => t.id === target?.threadId && t.user_id === owner && !t.archived);
  const noActiveCompanions = Boolean(target && !target.threadId && choices.length === 0);
  const unavailable = Boolean(
    target &&
      (target.threadId
        ? !thread && target.threadId !== pendingThreadId
        : choices.length > 0 && !choices.some((a) => a.id === target.agentId)),
  );
  if (!target || unavailable || noActiveCompanions) {
    if (props.guide)
      return (
        <GuideChat
          controls={props}
          identity={
            <button type="button" className="ch-chat-person" onClick={() => props.switchGuide(false)}>
              <PolyphonicMark size={28} />
              <span>
                <strong>
                  <GuideName />
                </strong>
                <small>Back to your chats</small>
              </span>
            </button>
          }
        />
      );
    return (
      <>
        <WindowHeader controls={props} identity={<strong>Chat</strong>} />
        <div className="ch-chat-loading" role={failed || unavailable ? 'alert' : undefined}>
          {noActiveCompanions && !failed ? (
            <>
              No active companions right now.{' '}
              <Link className="ch-chat-link" to="/agents">
                Manage companions <ArrowUpRight />
              </Link>
              <button type="button" className="ch-chat-link" onClick={() => props.switchGuide(true)}>
                Ask Polyphonic Guide
              </button>
            </>
          ) : failed || unavailable ? (
            <>
              Couldn’t open your chats.{' '}
              <button
                type="button"
                className="ch-chat-link"
                onClick={() => {
                  setTarget(null);
                  setAttempt((n) => n + 1);
                }}
              >
                Try again
              </button>
              <button type="button" className="ch-chat-link" onClick={() => props.switchGuide(true)}>
                Ask Polyphonic Guide
              </button>
            </>
          ) : (
            <CommonsProgress>Loading conversations…</CommonsProgress>
          )}
        </div>
      </>
    );
  }

  if (props.guide && !visitedAgent) {
    return (
      <GuideChat
        controls={props}
        identity={
          <ChatSelector
            agents={choices}
            chats={chats}
            target={target}
            select={select}
            busy={false}
            windowProps={props}
          />
        }
      />
    );
  }

  const agent = { id: target.agentId, name: agentName(choices, target.agentId, thread) };
  const expand = () =>
    target.threadId
      ? navigate('/chat/' + encodeURIComponent(target.threadId))
      : navigate('/chat', { state: { commonsChatAgent: target.agentId } });

  return (
    <ChatView
      key={key}
      preview={local}
      compact={{
        ...target,
        onCreate,
        render: (turn) => (
          <ChatSurface
            turn={turn}
            windowProps={props}
            agent={agent}
            agents={choices}
            chats={chats}
            target={target}
            select={select}
            expand={expand}
            local={!!local}
          />
        ),
      }}
    />
  );
}
