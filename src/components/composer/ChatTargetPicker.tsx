import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { Bot, Check, ChevronDown, Ghost } from 'lucide-react';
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

const LUCA_AGENT: Pick<AgentConfig, 'id' | 'name' | 'role' | 'avatar_color' | 'locked'> = {
  id: 'luca',
  name: 'Luca',
  role: 'resident',
  avatar_color: 'blue',
  locked: true,
};

const LAB_LABELS: Record<string, string> = {
  anthropic: 'Anthropic',
  openai: 'OpenAI',
  google: 'Google',
  'x-ai': 'xAI',
  deepseek: 'DeepSeek',
  moonshotai: 'Moonshot',
  'meta-llama': 'Meta',
  qwen: 'Qwen',
};

const LAB_ORDER = ['anthropic', 'openai', 'google', 'x-ai', 'deepseek', 'moonshotai', 'meta-llama', 'qwen'];

function modelLab(modelId: string): string {
  return modelId.split('/')[0] || 'openrouter';
}

function groupModelsByLab() {
  const grouped = new Map<string, ChatModelOption[]>();
  for (const model of CHAT_MODEL_OPTIONS) {
    if (model.featured) continue;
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
  return fallbackId;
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
  const [pos, setPos] = useState<{
    top?: number;
    bottom?: number;
    left: number;
    side: 'top' | 'bottom';
    maxHeight: number;
    width: number;
  } | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!agentsOverride && user && allAgents.length === 0) void loadAgents(user.id);
  }, [agentsOverride, allAgents.length, loadAgents, user]);

  const agents = useMemo(() => {
    if (agentsOverride && agentsOverride.length > 0) return agentsOverride;
    const visible = allAgents.filter((agent) => agent.id !== 'observer' && agent.id !== 'guardian');
    if (visible.some((agent) => agent.id === 'luca')) return visible;
    return [LUCA_AGENT as AgentConfig, ...visible];
  }, [agentsOverride, allAgents]);

  const modelGroups = useMemo(groupModelsByLab, []);
  const activeModelId = normalizeChatModelId(
    activeTarget.kind === 'model' ? activeTarget.id : DEFAULT_CHAT_MODEL,
  );
  const activeAgent = activeTarget.kind === 'agent'
    ? agents.find((agent) => agent.id === activeTarget.id)
    : undefined;
  const activeName = activeTarget.kind === 'agent'
    ? normalizeAgentName(activeAgent, activeTarget.id)
    : getChatModelLabel(activeModelId);
  const activeIconColor = activeTarget.kind === 'agent'
    ? (activeTarget.id === 'luca' ? 'var(--blue-accent)' : resolveAgentColor(activeAgent?.avatar_color))
    : 'var(--blue-accent)';

  useLayoutEffect(() => {
    if (!open) return;
    const reposition = () => {
      const r = wrapRef.current?.getBoundingClientRect();
      if (!r) return;
      const menuWidth = 316;
      const isNarrowPhone = isDesktopShell && window.innerWidth <= 520;
      const edgePad = isNarrowPhone ? 12 : 8;
      const topEdgePad = isDesktopShell ? 44 : edgePad;
      const renderedWidth = isNarrowPhone
        ? Math.min(358, Math.max(240, window.innerWidth - edgePad * 2))
        : Math.min(menuWidth, Math.max(220, window.innerWidth - edgePad * 2));
      const gap = isDesktopComposer ? 10 : 8;
      const spaceAbove = Math.max(0, r.top - gap - topEdgePad);
      const spaceBelow = Math.max(0, window.innerHeight - r.bottom - gap - edgePad);
      const side: 'top' | 'bottom' =
        effectiveSide === 'top'
          ? (spaceAbove < 260 && spaceBelow > spaceAbove ? 'bottom' : 'top')
          : (spaceBelow < 260 && spaceAbove > spaceBelow ? 'top' : 'bottom');
      const available = side === 'top' ? spaceAbove : spaceBelow;
      const maxHeight = Math.max(180, Math.floor(Math.min(420, available)));
      const rawLeft = isNarrowPhone
        ? (window.innerWidth - renderedWidth) / 2
        : effectiveAlign === 'end'
          ? r.right - renderedWidth
          : r.left;
      const left = Math.max(edgePad, Math.min(window.innerWidth - renderedWidth - edgePad, rawLeft));
      if (side === 'top') {
        setPos({
          bottom: Math.max(edgePad, Math.round(window.innerHeight - r.top + gap)),
          left: Math.round(left),
          side,
          maxHeight,
          width: renderedWidth,
        });
      } else {
        setPos({
          top: Math.max(topEdgePad, Math.round(r.bottom + gap)),
          left: Math.round(left),
          side,
          maxHeight,
          width: renderedWidth,
        });
      }
    };
    reposition();
    window.addEventListener('scroll', reposition, true);
    window.addEventListener('resize', reposition);
    return () => {
      window.removeEventListener('scroll', reposition, true);
      window.removeEventListener('resize', reposition);
    };
  }, [open, effectiveAlign, effectiveSide, isDesktopComposer, isDesktopShell]);

  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (wrapRef.current?.contains(target)) return;
      if (popRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
        triggerRef.current?.focus({ preventScroll: true });
        return;
      }
      if (!popRef.current) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Home' || e.key === 'End') {
        const items = Array.from(
          popRef.current.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]'),
        );
        if (items.length === 0) return;
        e.preventDefault();
        const currentIndex = items.indexOf(document.activeElement as HTMLButtonElement);
        let nextIndex = 0;
        if (e.key === 'ArrowDown') {
          nextIndex = currentIndex >= 0 ? (currentIndex + 1) % items.length : 0;
        } else if (e.key === 'ArrowUp') {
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
  }, [open]);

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
    if (isLuca) return isDesktopShell ? 'Resident' : 'Agent';
    if (!agent.role) return isDesktopShell ? 'Resident' : '';
    return isDesktopShell ? `${agent.role.charAt(0).toUpperCase()}${agent.role.slice(1)}` : agent.role;
  };

  return (
    <div ref={wrapRef} className={`agent-picker-wrap agent-picker-wrap--${variant}${isDesktopComposer ? ' poly-cmp-target-wrap' : ''}`}>
      <button
        ref={triggerRef}
        type="button"
        className={`agent-pill targeted agent-picker-trigger agent-picker-trigger--${variant}${isDesktopComposer ? ' poly-cmp-target-trigger' : ''}${open ? ' open' : ''}`}
        onClick={() => setOpen((value) => !value)}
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
        <div
          ref={popRef}
          role="menu"
          aria-label="Choose agent or model"
          className={isDesktopShell ? 'poly-target-menu' : undefined}
          data-side={pos.side}
          style={{
            position: 'fixed',
            top: pos.top,
            bottom: pos.bottom,
            left: pos.left,
            width: pos.width,
            maxWidth: 'calc(100vw - 16px)',
            maxHeight: 'min(420px, calc(100vh - 72px))',
            ['--picker-max-h' as string]: `${pos.maxHeight}px`,
            overflowY: 'auto',
            ...(isDesktopShell
              ? { zIndex: 9999 }
              : {
                  padding: 4,
                  background: 'var(--bg-elevated, #15161a)',
                  border: '1px solid var(--border-subtle, rgba(255,255,255,0.08))',
                  borderRadius: 10,
                  boxShadow: '0 12px 32px rgba(0,0,0,0.55)',
                  zIndex: 9999,
                  animation: 'viewFadeIn 0.12s var(--ease-out)',
                }),
          }}
        >
          {sectionHeader('Agents')}
          {agents.map((agent) => {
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
                  setOpen(false);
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

          {isDesktopShell ? <div className="poly-target-menu__rule" role="separator" /> : null}

          {featuredModels().length > 0 && (
            <div>
              {sectionHeader('Just released')}
              {featuredModels().map((model) => {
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
                      setOpen(false);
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
          )}

          {modelGroups.map(([lab, models]) => (
            <div key={lab}>
              {sectionHeader(LAB_LABELS[lab] || lab)}
              {models.map((model) => {
                const modelId = normalizeChatModelId(model.id);
                const isActive = activeTarget.kind === 'model' && normalizeChatModelId(activeTarget.id) === modelId;
                const flag = model.flags[0];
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
                      setOpen(false);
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

          {isDesktopShell && startsNewChat ? (
            <div className="poly-target-menu__hint">Switching starts a new chat</div>
          ) : null}
        </div>,
        document.body,
      )}
    </div>
  );
}
