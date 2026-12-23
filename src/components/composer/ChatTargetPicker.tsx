import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import { createPortal } from 'react-dom';
import { Bot, Check, ChevronDown, Ghost, Search, X } from 'lucide-react';
import { useAgentSettingsStore, type AgentConfig } from '@/stores/agentSettingsStore';
import { useAuthStore } from '@/stores/authStore';
import { useShellVersionStore } from '@/stores/shellVersionStore';
import { resolveAgentColor } from '@/lib/agentColors';
import {
  CHAT_MODEL_OPTIONS,
  DEFAULT_CHAT_MODEL,
  getChatModelLabel,
  normalizeChatModelId,
  type ChatModelOption,
} from '@/lib/chatRuntime';
import { isModelMindConfig, isModelMindRenamed, resolveModelMindId } from '@/lib/modelMinds';

export type ChatTarget =
  | { kind: 'agent'; id: string }
  | { kind: 'model'; id: string };

export type ChatTargetAgentOption = Pick<
  AgentConfig,
  'id' | 'name' | 'role' | 'avatar_color' | 'locked'
>;

interface ChatTargetPickerProps {
  activeTarget: ChatTarget;
  onSelectAgent: (agentId: string) => void;
  onSelectModel: (modelId: string) => void;
  variant?: 'composer' | 'header';
  /** Horizontal menu anchor relative to the trigger. Defaults to 'end' for composer. */
  align?: 'start' | 'end';
  /** Preferred vertical opening direction. Defaults to 'top' for composer. */
  preferredSide?: 'top' | 'bottom';
  /** Quiet note shown inside the menu when choosing another target starts a fresh conversation. */
  startsNewChat?: boolean;
  /** Optional resident roster override used by offline dev previews. */
  agentsOverride?: readonly ChatTargetAgentOption[];
  /** Neutral trigger text when on a fresh blank canvas while keeping the full picker menu. */
  neutralLabel?: string;
}

type LabFilter = 'all' | 'agents' | string;

const MODEL_MIND_NOTICE_STORAGE_KEY = 'polyphonic:modelMindsNoticeDismissed:v1';

function readModelMindNoticeDismissed(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(MODEL_MIND_NOTICE_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function persistModelMindNoticeDismissed(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(MODEL_MIND_NOTICE_STORAGE_KEY, '1');
  } catch {
    // Ignore storage quota / privacy mode failures.
  }
}

const LUCA_AGENT: ChatTargetAgentOption = {
  id: 'luca',
  name: 'Luca',
  role: 'resident',
  avatar_color: 'blue',
  locked: true,
};

const ANIMA_AGENT: ChatTargetAgentOption = {
  id: 'anima',
  name: 'Anima',
  role: 'resident',
  avatar_color: 'violet',
  locked: true,
};

const LAB_LABELS: Record<string, string> = {
  anthropic: 'Anthropic',
  openai: 'OpenAI',
  google: 'Google',
  'x-ai': 'xAI',
  moonshotai: 'Moonshot',
  deepseek: 'DeepSeek',
  qwen: 'Qwen',
  meta: 'Meta',
  'meta-llama': 'Meta',
  'z-ai': 'Z.ai',
  mistralai: 'Mistral',
  minimax: 'MiniMax',
};

const LAB_ORDER = [
  'anthropic',
  'openai',
  'google',
  'x-ai',
  'moonshotai',
  'deepseek',
  'qwen',
  'meta',
  'z-ai',
  'mistralai',
  'minimax',
];

function modelLab(modelId: string): string {
  const raw = modelId.split('/')[0] || 'openrouter';
  return raw === 'meta-llama' ? 'meta' : raw;
}

function groupModelsByLab(options: readonly ChatModelOption[] = CHAT_MODEL_OPTIONS, excludeFeatured = false) {
  const grouped = new Map<string, ChatModelOption[]>();
  for (const model of options) {
    if (excludeFeatured && model.featured) continue;
    const lab = modelLab(model.id);
    grouped.set(lab, [...(grouped.get(lab) ?? []), model]);
  }
  return [
    ...LAB_ORDER.filter((lab) => grouped.has(lab)).map((lab) => [lab, grouped.get(lab)!] as const),
    ...[...grouped.entries()].filter(([lab]) => !LAB_ORDER.includes(lab)),
  ];
}

function featuredModels(): ChatModelOption[] {
  return CHAT_MODEL_OPTIONS.filter((m) => m.featured);
}

function normalizeAgentName(agent: Pick<AgentConfig, 'id' | 'name'> | undefined, fallbackId: string): string {
  if (agent?.name) return agent.name;
  if (fallbackId === 'luca') return 'Luca';
  if (fallbackId === 'anima') return 'Anima';
  if (fallbackId === 'vektor') return 'Vektor';
  return fallbackId;
}

function matchesModelQuery(model: ChatModelOption, query: string): boolean {
  const lab = modelLab(model.id);
  const labLabel = (LAB_LABELS[lab] || lab).toLowerCase();
  if (model.name.toLowerCase().includes(query)) return true;
  if (model.id.toLowerCase().includes(query)) return true;
  if (labLabel.includes(query)) return true;
  return model.flags.some((flag) => flag.label.toLowerCase().includes(query));
}

function displayModelFlag(model: ChatModelOption, inFeaturedSection: boolean) {
  if (inFeaturedSection) return null;
  if (model.flags[0]?.variant === 'new' && model.flags[1]) {
    return model.flags[1];
  }
  return model.flags[0] ?? null;
}

export function ChatTargetPicker({
  activeTarget,
  onSelectAgent,
  onSelectModel,
  variant = 'composer',
  align,
  preferredSide,
  startsNewChat = false,
  agentsOverride,
  neutralLabel,
}: ChatTargetPickerProps) {
  const shellVersion = useShellVersionStore((s) => s.version);
  const isDesktopShell =
    shellVersion === 'desktop'
    || (typeof document !== 'undefined' && document.documentElement.hasAttribute('data-luca-shell'));
  const isDesktopComposer = isDesktopShell && variant === 'composer';
  const effectiveAlign = align ?? (variant === 'composer' ? 'end' : 'start');
  const effectiveSide = preferredSide ?? (variant === 'composer' ? 'top' : 'bottom');
  const user = useAuthStore((s) => s.user);
  const allAgents = useAgentSettingsStore((s) => s.agents);
  const loadAgents = useAgentSettingsStore((s) => s.load);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeLab, setActiveLab] = useState<LabFilter>('all');
  const [modelNoticeDismissed, setModelNoticeDismissed] = useState<boolean>(readModelMindNoticeDismissed);
  const [scrollFade, setScrollFade] = useState({ top: false, bottom: false });
  const [tabsFade, setTabsFade] = useState({ left: false, right: false });
  const [pos, setPos] = useState<{
    top?: number;
    bottom?: number;
    left: number;
    side: 'top' | 'bottom';
    maxHeight: number;
    width: number;
    sheet: boolean;
  } | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const tabsRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!agentsOverride && user && allAgents.length === 0) void loadAgents(user.id);
  }, [agentsOverride, allAgents.length, loadAgents, user]);

  const agents = useMemo(() => {
    if (agentsOverride && agentsOverride.length > 0) return agentsOverride;
    // Keep un-renamed Model-Minds inside the Frontier Models list so the Agents
    // section stays calm and only surfaces Luca, Anima, custom companions, and
    // Model-Minds the user explicitly gave a custom name.
    const visible = allAgents.filter(
      (agent) =>
        agent.id !== 'observer'
        && agent.id !== 'guardian'
        && (!isModelMindConfig(agent) || isModelMindRenamed(agent)),
    );
    const result: ChatTargetAgentOption[] = [];
    if (!visible.some((agent) => agent.id === 'luca')) result.push(LUCA_AGENT);
    if (!visible.some((agent) => agent.id === 'anima')) result.push(ANIMA_AGENT);
    return [...result, ...visible];
  }, [agentsOverride, allAgents]);

  const modelMindNameByModelId = useMemo(() => {
    const map = new Map<string, string>();
    for (const agent of allAgents) {
      if (!isModelMindConfig(agent)) continue;
      map.set(agent.id, agent.name);
    }
    return map;
  }, [allAgents]);

  const classicModelGroups = useMemo(() => groupModelsByLab(CHAT_MODEL_OPTIONS, true), []);
  const allLabGroups = useMemo(() => groupModelsByLab(CHAT_MODEL_OPTIONS, false), []);
  const featured = useMemo(featuredModels, []);
  const normalizedQuery = query.trim().toLowerCase();

  const labTabs = useMemo(
    () => [
      { id: 'all', label: 'All' },
      { id: 'agents', label: 'Agents' },
      ...allLabGroups.map(([lab]) => ({ id: lab, label: LAB_LABELS[lab] || lab })),
    ],
    [allLabGroups],
  );

  const filteredAgents = useMemo(() => {
    if (activeLab !== 'all' && activeLab !== 'agents') return [];
    if (!normalizedQuery) return agents;
    return agents.filter((agent) => {
      const name = normalizeAgentName(agent, agent.id).toLowerCase();
      return (
        name.includes(normalizedQuery)
        || agent.id.toLowerCase().includes(normalizedQuery)
        || (agent.role || '').toLowerCase().includes(normalizedQuery)
        || 'agent'.includes(normalizedQuery)
        || 'resident'.includes(normalizedQuery)
      );
    });
  }, [activeLab, agents, normalizedQuery]);

  const filteredModelGroups = useMemo(() => {
    if (activeLab === 'agents') return [];
    const scoped = activeLab === 'all'
      ? CHAT_MODEL_OPTIONS
      : CHAT_MODEL_OPTIONS.filter((model) => modelLab(model.id) === activeLab);
    const matching = normalizedQuery
      ? scoped.filter((model) => matchesModelQuery(model, normalizedQuery))
      : scoped;
    return groupModelsByLab(matching, false);
  }, [activeLab, normalizedQuery]);

  const showModelMindNotice = !modelNoticeDismissed && activeLab !== 'agents' && !normalizedQuery;
  const dismissModelMindNotice = useCallback(() => {
    setModelNoticeDismissed(true);
    persistModelMindNoticeDismissed();
  }, []);
  const showFeatured = isDesktopShell && activeLab === 'all' && !normalizedQuery && featured.length > 0;
  const modelGroups = isDesktopShell ? filteredModelGroups : classicModelGroups;
  const hasDesktopResults =
    filteredAgents.length > 0 || showFeatured || filteredModelGroups.length > 0;

  const activeModelId = normalizeChatModelId(
    activeTarget.kind === 'model' ? activeTarget.id : DEFAULT_CHAT_MODEL,
  );
  const activeAgent = activeTarget.kind === 'agent'
    ? agents.find((agent) => agent.id === activeTarget.id)
    : undefined;
  const activeName = activeTarget.kind === 'agent'
    ? normalizeAgentName(activeAgent, activeTarget.id)
    : (modelMindNameByModelId.get(resolveModelMindId(activeModelId)) || getChatModelLabel(activeModelId));
  const activeIconColor = activeTarget.kind === 'agent'
    ? (activeTarget.id === 'luca' ? 'var(--blue-accent)' : resolveAgentColor(activeAgent?.avatar_color))
    : 'var(--blue-accent)';

  const closeMenu = useCallback((restoreFocus = false) => {
    setOpen(false);
    setQuery('');
    setActiveLab('all');
    if (restoreFocus) {
      triggerRef.current?.focus({ preventScroll: true });
    }
  }, []);

  const syncScrollFade = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const top = el.scrollTop > 4;
    const bottom = el.scrollTop + el.clientHeight < el.scrollHeight - 4;
    setScrollFade((prev) => (prev.top === top && prev.bottom === bottom ? prev : { top, bottom }));
  }, []);

  const syncTabsFade = useCallback(() => {
    const el = tabsRef.current;
    if (!el) return;
    const left = el.scrollLeft > 3;
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 3;
    setTabsFade((prev) => (prev.left === left && prev.right === right ? prev : { left, right }));
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    const reposition = (event?: Event) => {
      // Never recalculate popup layout while the user is scrolling inside the menu itself.
      if (event && popRef.current?.contains(event.target as Node)) return;
      const r = wrapRef.current?.getBoundingClientRect();
      if (!r) return;
      const menuWidth = 316;
      const isPhoneSheet = isDesktopShell && window.innerWidth <= 520;
      if (isPhoneSheet) {
        setPos({
          bottom: 0,
          left: 0,
          side: 'top',
          maxHeight: Math.round(Math.min(window.innerHeight * 0.76, 620)),
          width: window.innerWidth,
          sheet: true,
        });
        return;
      }
      const edgePad = 10;
      const topEdgePad = isDesktopShell ? 44 : 8;
      const renderedWidth = Math.min(isDesktopShell ? 328 : menuWidth, Math.max(240, window.innerWidth - edgePad * 2));
      const gap = isDesktopComposer ? 10 : 8;
      const spaceAbove = Math.max(0, r.top - gap - topEdgePad);
      const spaceBelow = Math.max(0, window.innerHeight - r.bottom - gap - edgePad);
      const side: 'top' | 'bottom' =
        effectiveSide === 'top'
          ? (spaceAbove < 280 && spaceBelow > spaceAbove ? 'bottom' : 'top')
          : (spaceBelow < 280 && spaceAbove > spaceBelow ? 'top' : 'bottom');
      const available = side === 'top' ? spaceAbove : spaceBelow;
      const targetCap = isDesktopShell ? 436 : 420;
      const maxHeight = Math.max(220, Math.floor(Math.min(targetCap, available)));
      const rawLeft = effectiveAlign === 'end' ? r.right - renderedWidth : r.left;
      const left = Math.max(edgePad, Math.min(window.innerWidth - renderedWidth - edgePad, rawLeft));
      if (side === 'top') {
        setPos({
          bottom: Math.max(edgePad, Math.round(window.innerHeight - r.top + gap)),
          left: Math.round(left),
          side,
          maxHeight,
          width: renderedWidth,
          sheet: false,
        });
      } else {
        setPos({
          top: Math.max(topEdgePad, Math.round(r.bottom + gap)),
          left: Math.round(left),
          side,
          maxHeight,
          width: renderedWidth,
          sheet: false,
        });
      }
    };
    let rafId = 0;
    const scheduleReposition = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        reposition();
      });
    };
    reposition();
    window.addEventListener('scroll', scheduleReposition, true);
    window.addEventListener('resize', scheduleReposition);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', scheduleReposition, true);
      window.removeEventListener('resize', scheduleReposition);
    };
  }, [open, effectiveAlign, effectiveSide, isDesktopComposer, isDesktopShell]);

  // Attach native non-passive wheel listener on provider tabs so vertical wheel
  // scrolls horizontally without triggering browser passive-event console warnings.
  useEffect(() => {
    if (!open || !isDesktopShell) return;
    const el = tabsRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      if (el.scrollWidth <= el.clientWidth) return;
      el.scrollLeft += e.deltaY;
      e.preventDefault();
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [open, isDesktopShell]);

  useEffect(() => {
    if (!open || !isDesktopShell) return;
    const raf = window.requestAnimationFrame(() => {
      syncScrollFade();
      syncTabsFade();
      if (
        !pos?.sheet
        && typeof window.matchMedia === 'function'
        && window.matchMedia('(pointer: fine)').matches
      ) {
        searchInputRef.current?.focus({ preventScroll: true });
      }
    });
    const scrollEl = scrollRef.current;
    const tabsEl = tabsRef.current;
    const ro = typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => {
          syncScrollFade();
          syncTabsFade();
        })
      : null;
    if (scrollEl && ro) ro.observe(scrollEl);
    if (tabsEl && ro) ro.observe(tabsEl);
    return () => {
      window.cancelAnimationFrame(raf);
      ro?.disconnect();
    };
  }, [open, isDesktopShell, pos?.sheet, syncScrollFade, syncTabsFade]);

  useLayoutEffect(() => {
    if (!open || !isDesktopShell) return;
    if (scrollRef.current) {
      scrollRef.current.scrollTop = 0;
    }
    syncScrollFade();
    const raf = window.requestAnimationFrame(syncScrollFade);
    return () => window.cancelAnimationFrame(raf);
  }, [open, isDesktopShell, activeLab, normalizedQuery, pos?.maxHeight, syncScrollFade]);

  useEffect(() => {
    if (!open || !pos?.sheet) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [open, pos?.sheet]);

  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (wrapRef.current?.contains(target)) return;
      if (popRef.current?.contains(target)) return;
      closeMenu(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (query.trim().length > 0) {
          setQuery('');
          searchInputRef.current?.focus({ preventScroll: true });
          return;
        }
        closeMenu(true);
        return;
      }
      if (!popRef.current) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Home' || e.key === 'End') {
        const items = Array.from(
          popRef.current.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]'),
        );
        const inSearch = document.activeElement === searchInputRef.current;
        if (inSearch && (e.key === 'Home' || e.key === 'End')) return;
        if (items.length === 0) return;
        e.preventDefault();
        const currentIndex = items.indexOf(document.activeElement as HTMLButtonElement);
        let nextIndex = 0;
        if (e.key === 'ArrowDown') {
          nextIndex = currentIndex >= 0 ? (currentIndex + 1) % items.length : 0;
        } else if (e.key === 'ArrowUp') {
          if (currentIndex === 0 && searchInputRef.current) {
            searchInputRef.current.focus({ preventScroll: true });
            return;
          }
          nextIndex = currentIndex >= 0 ? (currentIndex - 1 + items.length) % items.length : items.length - 1;
        } else if (e.key === 'End') {
          nextIndex = items.length - 1;
        }
        items[nextIndex]?.focus();
      }
    };
    document.addEventListener('mousedown', onClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, query, closeMenu]);

  const sectionHeader = (label: string) => (
    <div
      key={`section-${label}`}
      className={isDesktopShell ? 'poly-target-menu__section' : undefined}
      style={
        isDesktopShell
          ? undefined
          : {
              padding: '11px 10px 5px',
              fontFamily: 'var(--font-sans)',
              fontSize: 11,
              lineHeight: 1,
              color: 'var(--text-whisper)',
              letterSpacing: '0.01em',
              fontWeight: 500,
            }
      }
    >
      {label}
    </div>
  );

  const itemStyle = (active: boolean): CSSProperties | undefined => (
    isDesktopShell
      ? undefined
      : {
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          width: '100%',
          minHeight: 31,
          padding: '6px 10px',
          background: active ? 'var(--overlay-hover)' : 'transparent',
          border: 'none',
          borderRadius: 6,
          color: active ? 'var(--text-body)' : 'var(--text-soft)',
          fontSize: 12,
          fontFamily: 'var(--font-sans)',
          letterSpacing: 'var(--track-ui)',
          cursor: 'pointer',
          textAlign: 'left',
        }
  );

  const mutedBadgeStyle: CSSProperties = isDesktopShell
    ? {
        fontSize: 11,
        color: 'hsl(var(--mn-ink-faint))',
        fontFamily: 'var(--font-ui)',
        letterSpacing: 0,
        flexShrink: 0,
      }
    : {
        fontSize: 11,
        color: 'var(--text-whisper)',
        fontFamily: 'var(--font-sans)',
        letterSpacing: '0.005em',
        flexShrink: 0,
      };

  const renderCheck = (active: boolean) => (
    isDesktopShell ? (
      <span className="poly-target-menu__check-slot" aria-hidden="true">
        {active ? <Check size={13} strokeWidth={2} className="poly-target-menu__check" /> : null}
      </span>
    ) : null
  );

  const agentRoleLabel = (agent: ChatTargetAgentOption, isLuca: boolean) => {
    if (isLuca || agent.id === 'anima') return isDesktopShell ? 'Companion' : 'Agent';
    if (!agent.role) return isDesktopShell ? 'Companion' : '';
    return isDesktopShell ? `${agent.role.charAt(0).toUpperCase()}${agent.role.slice(1)}` : agent.role;
  };

  const renderAgentsSection = () =>
    filteredAgents.length > 0 ? (
      <div className={isDesktopShell ? 'poly-target-menu__group' : undefined}>
        {isDesktopShell ? sectionHeader('Companions') : sectionHeader('Agents')}
        {filteredAgents.map((agent) => {
          const isActive = activeTarget.kind === 'agent' && activeTarget.id === agent.id;
          const isLuca = agent.id === 'luca';
          return (
            <button
              key={`agent-${agent.id}`}
              type="button"
              role="menuitemradio"
              aria-checked={isActive}
              className={isDesktopShell ? 'poly-target-menu__item' : undefined}
              data-active={isActive ? 'true' : undefined}
              onClick={() => {
                onSelectAgent(agent.id);
                closeMenu(false);
              }}
              style={itemStyle(isActive)}
              onMouseEnter={isDesktopShell ? undefined : (e) => {
                if (!isActive) e.currentTarget.style.background = 'var(--overlay-hover)';
              }}
              onMouseLeave={isDesktopShell ? undefined : (e) => {
                if (!isActive) e.currentTarget.style.background = 'transparent';
              }}
            >
              {isDesktopShell ? (
                <span
                  className="poly-target-menu__dot"
                  style={{
                    background: isLuca ? 'hsl(var(--mn-ink) / 0.86)' : resolveAgentColor(agent.avatar_color),
                  }}
                  aria-hidden="true"
                />
              ) : isLuca ? (
                <Ghost size={13} strokeWidth={1.5} style={{ color: 'var(--blue-accent)', flexShrink: 0 }} aria-hidden="true" />
              ) : (
                <span
                  style={{
                    width: 7,
                    height: 7,
                    borderRadius: '50%',
                    background: resolveAgentColor(agent.avatar_color),
                    display: 'inline-block',
                    flexShrink: 0,
                  }}
                  aria-hidden="true"
                />
              )}
              <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {normalizeAgentName(agent, agent.id)}
              </span>
              <span style={mutedBadgeStyle}>{agentRoleLabel(agent, isLuca)}</span>
              {renderCheck(isActive)}
            </button>
          );
        })}
      </div>
    ) : null;

  const renderFeaturedSection = () =>
    (isDesktopShell ? showFeatured : featured.length > 0) ? (
      <div className={isDesktopShell ? 'poly-target-menu__group' : undefined}>
        {sectionHeader(isDesktopShell ? 'Frontier models' : 'Just released')}
        {featured.map((model) => {
          const modelId = normalizeChatModelId(model.id);
          const isActive = activeTarget.kind === 'model' && normalizeChatModelId(activeTarget.id) === modelId;
          return (
            <button
              key={`featured-${model.id}`}
              type="button"
              role="menuitemradio"
              aria-checked={isActive}
              className={isDesktopShell ? 'poly-target-menu__item' : undefined}
              data-active={isActive ? 'true' : undefined}
              onClick={() => {
                onSelectModel(model.id);
                closeMenu(false);
              }}
              style={itemStyle(isActive)}
              onMouseEnter={isDesktopShell ? undefined : (e) => {
                if (!isActive) e.currentTarget.style.background = 'var(--overlay-hover)';
              }}
              onMouseLeave={isDesktopShell ? undefined : (e) => {
                if (!isActive) e.currentTarget.style.background = 'transparent';
              }}
            >
              {isDesktopShell ? null : (
                <span
                  style={{
                    width: 6,
                    height: 6,
                    borderRadius: '50%',
                    background: 'var(--blue-accent)',
                    boxShadow: '0 0 8px color-mix(in srgb, var(--blue-accent) 60%, transparent)',
                    flexShrink: 0,
                  }}
                  aria-hidden="true"
                />
              )}
              <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {model.name}
              </span>
              <span
                className={isDesktopShell ? 'poly-target-menu__pill' : undefined}
                style={
                  isDesktopShell
                    ? undefined
                    : {
                        fontSize: 10,
                        color: 'var(--blue-accent)',
                        fontFamily: 'var(--font-sans)',
                        letterSpacing: '0.005em',
                        padding: '2px 8px',
                        border: '1px solid color-mix(in srgb, var(--blue-accent) 45%, transparent)',
                        background: 'color-mix(in srgb, var(--blue-accent) 10%, transparent)',
                        borderRadius: 999,
                        flexShrink: 0,
                      }
                }
              >
                New
              </span>
              {renderCheck(isActive)}
            </button>
          );
        })}
      </div>
    ) : null;

  const preferModelsFirst = isDesktopShell && activeTarget.kind === 'model' && activeLab === 'all' && !normalizedQuery;

  const renderMenuBody = () => (
    <>
      {preferModelsFirst ? (
        <>
          {renderFeaturedSection()}
          {showFeatured && filteredAgents.length > 0 ? (
            <div className="poly-target-menu__rule" role="separator" />
          ) : null}
          {renderAgentsSection()}
          {filteredAgents.length > 0 && modelGroups.length > 0 ? (
            <div className="poly-target-menu__rule" role="separator" />
          ) : null}
        </>
      ) : (
        <>
          {renderAgentsSection()}
          {isDesktopShell && filteredAgents.length > 0 && (showFeatured || modelGroups.length > 0) ? (
            <div className="poly-target-menu__rule" role="separator" />
          ) : null}
          {renderFeaturedSection()}
        </>
      )}

      {modelGroups.map(([lab, models]) => (
        <div key={lab} className={isDesktopShell ? 'poly-target-menu__group' : undefined}>
          {sectionHeader(LAB_LABELS[lab] || lab)}
          {models.map((model) => {
            const modelId = normalizeChatModelId(model.id);
            const isActive = activeTarget.kind === 'model' && normalizeChatModelId(activeTarget.id) === modelId;
            const flag = displayModelFlag(model, false);
            return (
              <button
                key={`model-${model.id}`}
                type="button"
                role="menuitemradio"
                aria-checked={isActive}
                className={isDesktopShell ? 'poly-target-menu__item' : undefined}
                data-active={isActive ? 'true' : undefined}
                onClick={() => {
                  onSelectModel(model.id);
                  closeMenu(false);
                }}
                style={itemStyle(isActive)}
                onMouseEnter={isDesktopShell ? undefined : (e) => {
                  if (!isActive) e.currentTarget.style.background = 'var(--overlay-hover)';
                }}
                onMouseLeave={isDesktopShell ? undefined : (e) => {
                  if (!isActive) e.currentTarget.style.background = 'transparent';
                }}
              >
                <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {model.name}
                </span>
                {flag && (
                  <span
                    style={{
                      ...mutedBadgeStyle,
                      color: !isDesktopShell && flag.variant === 'default'
                        ? 'var(--blue-accent)'
                        : mutedBadgeStyle.color,
                    }}
                  >
                    {flag.label}
                  </span>
                )}
                {renderCheck(isActive)}
              </button>
            );
          })}
        </div>
      ))}

      {isDesktopShell && !hasDesktopResults ? (
        <div className="poly-target-menu__empty">
          <span>No matching agents or models</span>
          <button
            type="button"
            className="poly-target-menu__empty-reset"
            onClick={() => {
              setQuery('');
              setActiveLab('all');
              searchInputRef.current?.focus({ preventScroll: true });
            }}
          >
            Clear filter
          </button>
        </div>
      ) : null}
    </>
  );

  return (
    <div ref={wrapRef} className={`agent-picker-wrap agent-picker-wrap--${variant}${isDesktopComposer ? ' poly-cmp-target-wrap' : ''}`}>
      <button
        ref={triggerRef}
        type="button"
        className={`agent-pill targeted agent-picker-trigger agent-picker-trigger--${variant}${isDesktopComposer ? ' poly-cmp-target-trigger' : ''}${open ? ' open' : ''}`}
        onClick={() => {
          if (open) closeMenu(false);
          else setOpen(true);
        }}
        title={isDesktopComposer ? `Switch agent or model (${activeName})` : 'Choose chat target'}
        aria-label="Choose chat target"
        aria-haspopup="menu"
        aria-expanded={open}
        style={
          isDesktopComposer
            ? undefined
            : {
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                color: 'var(--text-body)',
                maxWidth: variant === 'header' ? 220 : undefined,
              }
        }
      >
        {isDesktopComposer || neutralLabel ? null : activeTarget.kind === 'agent' && activeTarget.id === 'luca' ? (
          <Ghost size={14} strokeWidth={1.5} style={{ color: activeIconColor, flexShrink: 0 }} aria-hidden="true" />
        ) : activeTarget.kind === 'agent' ? (
          <span
            style={{
              width: 7,
              height: 7,
              borderRadius: '50%',
              background: activeIconColor,
              display: 'inline-block',
              flexShrink: 0,
            }}
            aria-hidden="true"
          />
        ) : (
          <Bot size={14} strokeWidth={1.55} style={{ color: activeIconColor, flexShrink: 0 }} aria-hidden="true" />
        )}
        <span className={isDesktopComposer ? 'poly-cmp-target-label' : undefined} style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {neutralLabel ?? activeName}
        </span>
        <ChevronDown
          size={isDesktopComposer ? 12 : 11}
          strokeWidth={1.7}
          className={isDesktopComposer ? 'poly-cmp-target-chev' : undefined}
          style={isDesktopComposer ? undefined : { flexShrink: 0, opacity: 0.65 }}
          aria-hidden="true"
        />
      </button>

      {open && pos && createPortal(
        isDesktopShell ? (
          <>
            {pos.sheet ? (
              <div
                className="poly-target-backdrop"
                aria-hidden="true"
                onClick={() => closeMenu(false)}
              />
            ) : null}
            <div
              ref={popRef}
              role="menu"
              aria-label="Choose agent or model"
              className="poly-target-menu"
              data-side={pos.side}
              data-sheet={pos.sheet ? 'true' : undefined}
              style={{
                position: 'fixed',
                top: pos.sheet ? undefined : pos.top,
                bottom: pos.sheet ? 0 : pos.bottom,
                left: pos.sheet ? 0 : pos.left,
                right: pos.sheet ? 0 : undefined,
                width: pos.sheet ? '100%' : pos.width,
                maxWidth: pos.sheet ? '100vw' : 'calc(100vw - 16px)',
                maxHeight: 'min(420px, calc(100vh - 72px))',
                ['--picker-max-h' as string]: `${pos.maxHeight}px`,
                zIndex: 9999,
              }}
            >
              {pos.sheet ? (
                <div className="poly-target-menu__sheet-bar">
                  <span className="poly-target-menu__grabber" aria-hidden="true" />
                </div>
              ) : null}

              <div className="poly-target-menu__header">
                <div className="poly-target-menu__search">
                  <Search size={13} strokeWidth={1.75} className="poly-target-menu__search-icon" aria-hidden="true" />
                  <input
                    ref={searchInputRef}
                    type="text"
                    inputMode="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && normalizedQuery) {
                        const firstItem = popRef.current?.querySelector<HTMLButtonElement>('[role="menuitemradio"]');
                        if (firstItem) {
                          e.preventDefault();
                          firstItem.click();
                        }
                      }
                    }}
                    placeholder="Search agents or models…"
                    aria-label="Search agents or models"
                    autoComplete="off"
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    className="poly-target-menu__search-input"
                  />
                  {query ? (
                    <button
                      type="button"
                      className="poly-target-menu__search-clear"
                      aria-label="Clear search"
                      onClick={() => {
                        setQuery('');
                        searchInputRef.current?.focus({ preventScroll: true });
                      }}
                    >
                      <X size={12} strokeWidth={2} aria-hidden="true" />
                    </button>
                  ) : null}
                </div>

                <div
                  ref={tabsRef}
                  className="poly-target-menu__tabs"
                  role="tablist"
                  aria-label="Filter by provider"
                  data-fade-left={tabsFade.left ? 'true' : undefined}
                  data-fade-right={tabsFade.right ? 'true' : undefined}
                  onScroll={syncTabsFade}
                >
                  {labTabs.map((tab) => {
                    const selected = activeLab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={selected}
                        className="poly-target-menu__tab"
                        data-active={selected ? 'true' : undefined}
                        onClick={() => setActiveLab(tab.id)}
                      >
                        {tab.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div
                ref={scrollRef}
                className="poly-target-menu__scroll"
                data-fade-top={scrollFade.top ? 'true' : undefined}
                data-fade-bottom={scrollFade.bottom ? 'true' : undefined}
                onScroll={syncScrollFade}
              >
                {renderMenuBody()}
              </div>

              {showModelMindNotice ? (
                <div className="poly-target-menu__notice" role="note">
                  <span className="poly-target-menu__notice-text">
                    Each model now keeps their own separate memory. Companions stay unchanged.
                  </span>
                  <button
                    type="button"
                    className="poly-target-menu__notice-dismiss"
                    aria-label="Dismiss memory notice"
                    onClick={(e) => {
                      e.stopPropagation();
                      dismissModelMindNotice();
                    }}
                  >
                    <X size={11} strokeWidth={2} aria-hidden="true" />
                  </button>
                </div>
              ) : null}

              {startsNewChat ? (
                <div className="poly-target-menu__hint">Switching starts a new chat</div>
              ) : null}
            </div>
          </>
        ) : (
          <div
            ref={popRef}
            role="menu"
            style={{
              position: 'fixed',
              top: pos.top,
              bottom: pos.bottom,
              left: pos.left,
              width: 316,
              maxWidth: 'calc(100vw - 16px)',
              maxHeight: 'min(420px, calc(100vh - 72px))',
              overflowY: 'auto',
              padding: 4,
              background: 'var(--bg-elevated, #15161a)',
              border: '1px solid var(--border-subtle, rgba(255,255,255,0.08))',
              borderRadius: 10,
              boxShadow: '0 12px 32px rgba(0,0,0,0.55)',
              zIndex: 9999,
              animation: 'viewFadeIn 0.12s var(--ease-out)',
            }}
          >
            {renderMenuBody()}
            {showModelMindNotice ? (
              <div
                role="note"
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  justifyContent: 'space-between',
                  gap: 8,
                  marginTop: 4,
                  padding: '7px 8px 6px 10px',
                  borderTop: '1px solid var(--border-subtle, rgba(255,255,255,0.08))',
                  color: 'var(--text-whisper)',
                  fontSize: 11,
                  lineHeight: 1.38,
                  fontFamily: 'var(--font-sans)',
                }}
              >
                <span>Each model now keeps their own separate memory. Companions stay unchanged.</span>
                <button
                  type="button"
                  aria-label="Dismiss memory notice"
                  onClick={(e) => {
                    e.stopPropagation();
                    dismissModelMindNotice();
                  }}
                  style={{
                    flexShrink: 0,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    width: 20,
                    height: 20,
                    marginTop: -2,
                    border: 'none',
                    borderRadius: 6,
                    background: 'transparent',
                    color: 'var(--text-whisper)',
                    cursor: 'pointer',
                  }}
                >
                  <X size={11} strokeWidth={2} aria-hidden="true" />
                </button>
              </div>
            ) : null}
          </div>
        ),
        document.body,
      )}
    </div>
  );
}
