import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import * as Menu from '@radix-ui/react-dropdown-menu';
import {
  ArrowUpRight,
  Check,
  ChevronRight,
  Copy,
  Ellipsis,
  LocateFixed,
  Navigation,
  Plus,
  SlidersHorizontal,
  SquarePen,
} from 'lucide-react';
import {
  GuideName,
  GuideWindow,
  WindowHeader,
  WindowInput,
  WindowLog,
  WaitingFor,
  type WindowControls,
} from './GuideWindow';
import { useWindowControls } from './useFloatingWindow';
import { useIsMobile } from '@/hooks/use-mobile';
import PolyphonicMark from '@/components/PolyphonicMark';
import { workspaceCommonsPath } from '@/features/commons/home/layout';
import { useAgentScopeStore } from '@/stores/agentScopeStore';
import { useDrawerStore, type DrawerKey } from '@/stores/drawerStore';
import { useInterfaceModeStore } from '@/stores/interfaceModeStore';
import { useLucaGuideStore } from '@/stores/lucaGuideStore';
import { useSidebarStore } from '@/stores/sidebarStore';
import { useThreadStore } from '@/stores/threadStore';
import { getInterfaceModePolicy, shouldDefaultSidebarVisible, type InterfaceMode } from '@/lib/interfaceMode';
import { clearLandingChatTransitionFlag } from '@/lib/guestChat';
import {
  GUIDE_DRAWER_TARGETS,
  getGuideNavTargets,
  guidePath,
  routeInfo,
  targetsForPath,
  type LucaGuideAction,
  type LucaGuideContext,
} from '@/lib/lucaGuide';

function cssEscape(value: string): string {
  if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') return CSS.escape(value);
  return value.replace(/["\\]/g, '\\$&');
}

function findGuideTarget(targetId: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-guide-id="${cssEscape(targetId)}"]`);
}

function revealGuideTarget(target: HTMLElement) {
  target.scrollIntoView({
    behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    block: 'center',
    inline: 'center',
  });
}

function actionIcon(type: LucaGuideAction['type']) {
  if (type === 'navigate') return <Navigation size={13} strokeWidth={1.7} />;
  if (type === 'open_drawer') return <ChevronRight size={13} strokeWidth={1.7} />;
  if (type === 'set_interface_mode') return <SlidersHorizontal size={13} strokeWidth={1.7} />;
  return <LocateFixed size={13} strokeWidth={1.7} />;
}

function isChatRoute(pathname: string): boolean {
  return (
    pathname === '/chat' ||
    pathname.startsWith('/chat/') ||
    /^\/commons\/(inbox|rooms\/private|invitation)(\/|$)/.test(pathname)
  );
}

function guideAllowedOnChat(search: string): boolean {
  return new URLSearchParams(search).get('guide') === '1';
}

function isProfileRoute(pathname: string) {
  return pathname.startsWith('/@') || pathname.startsWith('/u/');
}

// Outside Commons the launcher serves app help, including the opt-in during
// onboarding. Commons mounts this same window inside its resizable stage.
export default function LucaGuideOverlay() {
  const location = useLocation();
  const open = useLucaGuideStore((s) => s.open);
  const setOpen = useLucaGuideStore((s) => s.setOpen);
  const clearHighlight = useLucaGuideStore((s) => s.clearHighlight);
  const launcher = useRef<HTMLButtonElement>(null);
  const mobile = useIsMobile();
  const hiddenOnChatRoute = isChatRoute(location.pathname) && !guideAllowedOnChat(location.search);
  useEffect(() => {
    if (guideAllowedOnChat(location.search)) {
      clearLandingChatTransitionFlag();
      setOpen(true);
    }
    if (hiddenOnChatRoute) {
      setOpen(false);
      clearHighlight();
    }
  }, [location.search, hiddenOnChatRoute, setOpen, clearHighlight]);
  const controls = useWindowControls(open, () => {
    setOpen(false);
    requestAnimationFrame(() => launcher.current?.focus({ preventScroll: true }));
  });
  if (hiddenOnChatRoute) return null;
  return (
    <>
      {!open && !(mobile && isProfileRoute(location.pathname)) && (
        <button
          ref={launcher}
          type="button"
          className="luca-guide-launcher"
          data-guide-id="luca-guide-launcher"
          onClick={() => setOpen(true)}
          aria-label="Open Polyphonic Guide"
          title="Polyphonic Guide"
        >
          <PolyphonicMark className="luca-guide-mark" size={23} />
        </button>
      )}
      {(open || controls.exiting) && (
        <GuideWindow controls={controls}>
          <GuideChat controls={controls} />
        </GuideWindow>
      )}
    </>
  );
}

export function GuideChat({ controls, identity }: { controls: WindowControls; identity?: ReactNode }) {
  const location = useLocation();
  const navigate = useNavigate();
  const openDrawer = useDrawerStore((s) => s.open);
  const activeDrawer = useDrawerStore((s) => s.active);
  const currentThreadId = useThreadStore((s) => s.currentThreadId);
  const activeAgentId = useAgentScopeStore((s) => s.activeAgentId);
  const availableAgents = useAgentScopeStore((s) => s.availableAgents);
  const interfaceMode = useInterfaceModeStore((s) => s.mode);
  const setInterfaceMode = useInterfaceModeStore((s) => s.setMode);
  const setSidebarVisible = useSidebarStore((s) => s.setVisible);
  const messages = useLucaGuideStore((s) => s.messages);
  const sending = useLucaGuideStore((s) => s.sending);
  const activeTargetId = useLucaGuideStore((s) => s.activeTargetId);
  const send = useLucaGuideStore((s) => s.send);
  const clear = useLucaGuideStore((s) => s.clear);
  const highlight = useLucaGuideStore((s) => s.highlight);
  const clearHighlight = useLucaGuideStore((s) => s.clearHighlight);
  const input = useLucaGuideStore((s) => s.draft);
  const setInput = useLucaGuideStore((s) => s.edit);
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const mobile = useIsMobile();
  const { visible } = controls;

  const activeAgentName = useMemo(() => {
    return availableAgents.find((agent) => agent.id === activeAgentId)?.name || 'Luca';
  }, [activeAgentId, availableAgents]);
  const modePolicy = useMemo(() => getInterfaceModePolicy(interfaceMode), [interfaceMode]);

  const context: LucaGuideContext = useMemo(() => {
    // Help needs the area of the app, never a private room, search text,
    // reading position, or the identity of the conversation behind it.
    const path = guidePath(location.pathname);
    const info = routeInfo(path);
    const inCommons = info.routeFamily === 'commons';
    return {
      path,
      search: inCommons ? '' : location.search,
      pageTitle: info.pageTitle,
      routeFamily: info.routeFamily,
      summary: info.summary,
      activeAgentId,
      activeAgentName,
      interfaceMode,
      interfaceModeSummary: modePolicy.summary,
      interfaceModeInstruction: modePolicy.guideInstruction,
      currentThreadId: inCommons ? null : currentThreadId,
      availableTargets: targetsForPath(path),
    };
  }, [
    activeAgentId,
    activeAgentName,
    currentThreadId,
    interfaceMode,
    location.pathname,
    location.search,
    modePolicy.guideInstruction,
    modePolicy.summary,
  ]);

  useEffect(() => {
    if (!visible || mobile) return;
    const frame = requestAnimationFrame(() => {
      const field = inputRef.current;
      if (!field || document.activeElement?.closest('.ch-frame-switch')) return;
      field.focus({ preventScroll: true });
      field.setSelectionRange(field.value.length, field.value.length);
    });
    return () => cancelAnimationFrame(frame);
  }, [visible, mobile]);

  useEffect(() => {
    if (!copied && !copyError) return;
    const timer = window.setTimeout(() => {
      setCopied(false);
      setCopyError(false);
    }, 1800);
    return () => window.clearTimeout(timer);
  }, [copied, copyError]);

  useEffect(() => {
    document.querySelectorAll('.luca-guide-target-active').forEach((node) => {
      node.classList.remove('luca-guide-target-active');
    });
    if (!visible || !activeTargetId) return;

    const target = findGuideTarget(activeTargetId);
    if (!target) return;
    target.classList.add('luca-guide-target-active');
    revealGuideTarget(target);

    const timeout = window.setTimeout(() => {
      target.classList.remove('luca-guide-target-active');
      clearHighlight();
    }, 4200);
    return () => {
      window.clearTimeout(timeout);
      target.classList.remove('luca-guide-target-active');
    };
  }, [visible, activeTargetId, clearHighlight, location.pathname]);

  const submit = async () => {
    const trimmed = input.trim();
    if (!trimmed || sending) return;
    setInput('');
    await send(trimmed, context);
  };

  const openPage = (path: string) =>
    navigate(path.startsWith('/commons') ? workspaceCommonsPath(path) : path);

  const runAction = (action: LucaGuideAction) => {
    if (action.type === 'navigate') {
      openPage(action.target);
      return;
    }
    if (action.type === 'open_drawer') {
      openDrawer(action.target as Exclude<DrawerKey, null>);
      return;
    }
    if (action.type === 'set_interface_mode') {
      const mode = action.target as InterfaceMode;
      setInterfaceMode(mode);
      setSidebarVisible(shouldDefaultSidebarVisible(mode));
      return;
    }
    // The highlight effect also reveals the target. Re-selecting the same
    // destination doesn't change state, so reveal it directly in that case.
    const target = activeTargetId === action.target && findGuideTarget(action.target);
    if (target && action.type === 'scroll_to') revealGuideTarget(target);
    highlight(action.target);
  };

  const copyTranscript = async () => {
    const transcript = messages
      .map((message) => `${message.role === 'user' ? 'You' : 'Polyphonic Guide'}: ${message.content}`)
      .join('\n\n');
    if (!transcript.trim()) return;
    try {
      await navigator.clipboard.writeText(transcript);
      setCopied(true);
      setCopyError(false);
    } catch {
      setCopied(false);
      setCopyError(true);
    }
  };

  const places =
    context.routeFamily === 'commons'
      ? getGuideNavTargets().filter(({ id }) => id.startsWith('/commons') || id === '/chat')
      : [...getGuideNavTargets().slice(0, 5), ...GUIDE_DRAWER_TARGETS.slice(0, 1)];
  const quickPrompts =
    context.routeFamily === 'commons'
      ? ['How do I read with an agent?', 'Where can I find more papers?', 'How do I start a room?']
      : [
          `What can I do in ${context.pageTitle}?`,
          'How do I connect a model?',
          'How do I bring an agent here?',
        ];
  const suggest = (prompt: string) => {
    setInput(input ? input.trimEnd() + ' ' + prompt : prompt);
    inputRef.current?.focus({ preventScroll: true });
  };
  const title = (
    <div className="ch-chat-person">
      <PolyphonicMark size={28} />
      <span>
        <strong>
          <GuideName />
        </strong>
        <small>App help · {context.pageTitle}</small>
      </span>
    </div>
  );
  return (
    <>
      <WindowHeader controls={controls} identity={identity ?? title}>
        <Menu.Root modal={false}>
          <Menu.Trigger className="ch-chat-icon" aria-label="Guide options" title="Guide options">
            {copied ? <Check /> : <Ellipsis />}
          </Menu.Trigger>
          <Menu.Portal>
            <Menu.Content className="ch-menu ch-chat-menu" align="end" sideOffset={6} collisionPadding={12}>
              <Menu.Item disabled={!messages.length} onSelect={() => void copyTranscript()}>
                <Copy /> Copy conversation
              </Menu.Item>
              <Menu.Item disabled={sending} onSelect={clear}>
                <SquarePen /> New Guide chat
              </Menu.Item>
            </Menu.Content>
          </Menu.Portal>
        </Menu.Root>
      </WindowHeader>
      <WindowLog label="Guide messages" visible={visible} last={messages.at(-1)} busy={sending}>
        {!messages.length && (
          <div className="ch-chat-empty" data-help>
            {!input && (
              <>
                <strong>How can I help?</strong>
                <div className="ch-reading-prompts">
                  {quickPrompts.slice(0, 2).map((prompt) => (
                    <button key={prompt} type="button" onClick={() => suggest(prompt)}>
                      {prompt}
                      <ArrowUpRight />
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        )}
        {messages.map((message) => (
          <div key={message.id} className={message.role === 'user' ? 'ch-chat-own' : 'ch-chat-reply'}>
            <span className="luca-guide-words">{message.content}</span>
            {!!message.actions?.length && (
              <div className="luca-guide-actions">
                {message.actions.map((action, index) => (
                  <button
                    key={`${action.type}-${action.target}-${index}`}
                    type="button"
                    onClick={() => runAction(action)}
                  >
                    {actionIcon(action.type)}
                    <span>{action.label || action.target}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        ))}
        {sending && <WaitingFor name="Polyphonic Guide" />}
      </WindowLog>
      <div className="ch-chat-foot">
        {(copied || copyError) && (
          <p className="ch-chat-status" role="status">
            {copied ? 'Conversation copied' : 'Couldn’t copy. Select the text to copy it.'}
          </p>
        )}
        <WindowInput
          ref={inputRef}
          visible={visible}
          label="Ask the Guide"
          submitLabel="Send to Polyphonic Guide"
          value={input}
          edit={setInput}
          send={() => void submit()}
          disabled={!input.trim() || sending}
        >
          <Menu.Root modal={false}>
            <Menu.Trigger
              className="ch-chat-icon luca-guide-shortcuts-trigger"
              aria-label="Guide shortcuts"
              title="Guide shortcuts"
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
                onCloseAutoFocus={(event) => {
                  if (document.activeElement === inputRef.current) event.preventDefault();
                }}
              >
                <Menu.Label>Questions</Menu.Label>
                {quickPrompts.map((prompt) => (
                  <Menu.Item key={prompt} onSelect={() => suggest(prompt)}>
                    {prompt}
                  </Menu.Item>
                ))}
                <Menu.Separator />
                <Menu.Label>Go to</Menu.Label>
                {places.map((target) => (
                  <Menu.Item
                    key={target.id}
                    onSelect={() => {
                      if (target.id.startsWith('/')) openPage(target.id);
                      else openDrawer(target.id as Exclude<DrawerKey, null>);
                    }}
                  >
                    {target.label}
                    {(location.pathname === target.id || activeDrawer === target.id) && <Check />}
                  </Menu.Item>
                ))}
              </Menu.Content>
            </Menu.Portal>
          </Menu.Root>
        </WindowInput>
      </div>
    </>
  );
}
