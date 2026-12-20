import { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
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
import { AgentDendrite } from '@/components/shell/AgentDendrite';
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
import { ReadingChat, usePaper } from '../library/readingContext';
import { signInToRead } from './layout';
import { ReadingPresence, ReadingTurn, ReadingPrompts, type Paper } from './ChatReading';
import { ExampleScene, useMember } from './context';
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
  WindowInput,
  WindowLog,
  type WindowControls,
} from '@/components/guide/GuideWindow';
import { guidePath, routeInfo } from '@/lib/lucaGuide';

interface WindowProps extends WindowControls {
  guide: boolean;
  switchGuide: (guide: boolean) => void;
  work?: Entry;
  discuss: (entry: Entry) => void;
  clearWork: () => void;
  onUnread: (unread: boolean) => void;
}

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
            <AgentDendrite residentKey={target.agentId} size={30} working={busy} group="commons" />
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
                <AgentDendrite residentKey={target.agentId} size={18} working={busy} group="commons" />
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
                <AgentDendrite residentKey={a.id} size={18} group="commons" />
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
        className="ch-chat-icon"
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
  const { open } = useMember();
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
        <button className="ch-chat-link" onClick={expand}>
          View attachments in Chats <ArrowUpRight />
        </button>
      )}
      {reading && <ReadingTurn shared={reading} minimize={minimize} />}
      {source && (
        <button type="button" className="ch-chat-link" onClick={() => open(source.path)}>
          <FileText />
          {source.label}
        </button>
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
                <AgentDendrite residentKey={agent.id} size={46} group="commons" />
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
  const { profiles } = useMember();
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
          {error} {retryLoad && <button onClick={retryLoad}>Retry</button>}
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
          This work is unavailable. <button onClick={clearWork}>Continue without it</button>
        </div>
      )}
      {placeError && paper.page && (
        <div role="alert" className="ch-chat-error">
          This part couldn’t fit. Shorten your question or{' '}
          <button onClick={paper.room.stop}>stop reading together</button>.
        </div>
      )}
      <WindowInput
        ref={textarea}
        visible={visible}
        label={'Message ' + agent.name}
        submitLabel="Send chat message"
        value={text}
        edit={(value) => {
          setPlaceError(false);
          edit(withCitation(value, source?.quote));
        }}
        send={send}
        stop={stop}
        disabled={disabled}
        readOnly={turn.saving}
      >
        {!paper.page && !source && <AddSource attach={discuss} />}
      </WindowInput>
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

export default function AgentChat(props: WindowProps) {
  const navigate = useNavigate();
  const local = useContext(ExampleScene)?.chat;
  const returningTo = useRef(useLocation().state?.readingThread);
  const startingWithReading = useRef(useContext(ReadingChat)?.paired || !!returningTo.current);
  const member = useAuthStore((s) => s.user?.id);
  const owner = local ? 'local-preview' : member;
  const agents = useAgentSettingsStore((s) => s.agents);
  const threads = useThreadStore((s) => s.threads);
  const load = useThreadStore((s) => s.loadThreads);
  const loadAgents = useAgentSettingsStore((s) => s.load);
  const choices = useMemo(() => companions(agents), [agents]);
  const chats = useMemo(() => recentChats(threads, owner, choices), [threads, owner, choices]);
  const [target, setTarget] = useState<ChatTarget | null>(null);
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
    setTarget((t) => t && { ...t, threadId: id });
  }, []);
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
    setTarget(next);
    setKey((n) => n + 1);
  };
  const thread = chats.find((t) => t.id === target?.threadId);
  const unavailable = target && (target.threadId ? !thread : !choices.some((a) => a.id === target.agentId));
  if (!target || unavailable) {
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
          {failed || unavailable ? (
            <>
              Couldn’t open your chats.{' '}
              <button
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
