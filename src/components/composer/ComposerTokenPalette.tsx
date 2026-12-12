import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import {
  BookmarkPlus,
  Columns2,
  Cpu,
  Eye,
  FileText,
  Film,
  Folder,
  Globe,
  Image,
  MessageSquare,
  PanelRight,
  Plus,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';
import { AgentDendrite } from '@/components/shell/AgentDendrite';
import {
  BUILT_IN_SLASH_COMMANDS,
  filterContextItems,
  filterMentionAgents,
  filterSkills,
  filterSlashCommands,
  type ComposerAttachedToken,
  type ComposerContextItem,
  type ComposerMentionAgent,
  type ComposerSkillItem,
  type ComposerSlashCommand,
  type ComposerTriggerKind,
} from '@/lib/composerTokens';

export type ComposerPaletteEntry =
  | { type: 'command'; key: string; command: ComposerSlashCommand }
  | { type: 'skill'; key: string; skill: ComposerSkillItem }
  | { type: 'agent'; key: string; agent: ComposerMentionAgent }
  | { type: 'context'; key: string; item: ComposerContextItem };

export interface BuildPaletteEntriesInput {
  kind: ComposerTriggerKind;
  query: string;
  commands?: readonly ComposerSlashCommand[];
  skills?: readonly ComposerSkillItem[];
  agents?: readonly ComposerMentionAgent[];
  contextItems?: readonly ComposerContextItem[];
  hasTokens?: boolean;
  hasThread?: boolean;
}

export function buildPaletteEntries({
  kind,
  query,
  commands = BUILT_IN_SLASH_COMMANDS,
  skills = [],
  agents = [],
  contextItems = [],
  hasTokens = false,
  hasThread = false,
}: BuildPaletteEntriesInput): ComposerPaletteEntry[] {
  if (kind === 'slash') {
    const matchedCommands = filterSlashCommands(commands, query, { hasTokens, hasThread });
    const matchedSkills = filterSkills(skills, query);
    return [
      ...matchedCommands.map((command): ComposerPaletteEntry => ({
        type: 'command',
        key: `command:${command.id}`,
        command,
      })),
      ...matchedSkills.map((skill): ComposerPaletteEntry => ({
        type: 'skill',
        key: `skill:${skill.id}`,
        skill,
      })),
    ];
  }

  const matchedMentions = filterMentionAgents(agents, query);
  const matchedParticipants = matchedMentions.filter((entry) => entry.kind !== 'member');
  const matchedMembers = matchedMentions.filter((entry) => entry.kind === 'member');
  const matchedContext = filterContextItems(contextItems, query);
  return [
    ...matchedParticipants.map((agent): ComposerPaletteEntry => ({
      type: 'agent',
      key: `agent:${agent.id}`,
      agent,
    })),
    ...matchedMembers.map((agent): ComposerPaletteEntry => ({
      type: 'agent',
      key: `agent:${agent.id}`,
      agent,
    })),
    ...matchedContext.map((item): ComposerPaletteEntry => ({
      type: 'context',
      key: `context:${item.kind}:${item.id}`,
      item,
    })),
  ];
}

export function paletteOptionId(listboxId: string, index: number): string {
  return `${listboxId}-opt-${index}`;
}

function renderCommandIcon(icon: string, size = 14): ReactNode {
  const props = { size, strokeWidth: 1.75, 'aria-hidden': true as const };
  switch (icon) {
    case 'image':
      return <Image {...props} />;
    case 'edit':
      return <Wand2 {...props} />;
    case 'video':
      return <Film {...props} />;
    case 'search':
      return <Globe {...props} />;
    case 'remember':
      return <BookmarkPlus {...props} />;
    case 'observer':
      return <Eye {...props} />;
    case 'details':
      return <PanelRight {...props} />;
    case 'split':
      return <Columns2 {...props} />;
    case 'new':
      return <Plus {...props} />;
    case 'clear':
      return <X {...props} />;
    default:
      return <Sparkles {...props} />;
  }
}

function renderContextIcon(kind: string | undefined, size = 14): ReactNode {
  const props = { size, strokeWidth: 1.75, 'aria-hidden': true as const };
  if (kind === 'project') return <Folder {...props} />;
  if (kind === 'thread') return <MessageSquare {...props} />;
  return <FileText {...props} />;
}

function initialsOf(name: string): string {
  const cleaned = name.trim().replace(/^@+/, '');
  if (!cleaned) return '?';
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 1) {
    return Array.from(parts[0])[0]?.toUpperCase() ?? '?';
  }
  const first = Array.from(parts[0])[0] ?? '';
  const second = Array.from(parts[1])[0] ?? '';
  return `${first}${second}`.toUpperCase();
}

function highlightMatch(text: string, query: string): ReactNode {
  const clean = query.trim().replace(/^[/ @]+/, '');
  if (!clean) return text;
  const idx = text.toLowerCase().indexOf(clean.toLowerCase());
  if (idx === -1) return text;
  return (
    <span>
      {text.slice(0, idx)}
      <mark className="poly-cmp-palette__match">{text.slice(idx, idx + clean.length)}</mark>
      {text.slice(idx + clean.length)}
    </span>
  );
}

export interface ComposerTokenPaletteProps {
  open: boolean;
  kind: ComposerTriggerKind;
  query: string;
  commands?: readonly ComposerSlashCommand[];
  skills?: readonly ComposerSkillItem[];
  agents?: readonly ComposerMentionAgent[];
  contextItems?: readonly ComposerContextItem[];
  hasTokens?: boolean;
  hasThread?: boolean;
  highlightedIndex: number;
  onHighlightChange: (index: number) => void;
  onSelectCommand: (cmd: ComposerSlashCommand) => void;
  onSelectSkill: (skill: ComposerSkillItem) => void;
  onSelectAgent: (agent: ComposerMentionAgent) => void;
  onSelectContext: (item: ComposerContextItem) => void;
  listboxId?: string;
  placement?: 'top' | 'bottom';
}

export function ComposerTokenPalette({
  open,
  kind,
  query,
  commands = BUILT_IN_SLASH_COMMANDS,
  skills = [],
  agents = [],
  contextItems = [],
  hasTokens = false,
  hasThread = false,
  highlightedIndex,
  onHighlightChange,
  onSelectCommand,
  onSelectSkill,
  onSelectAgent,
  onSelectContext,
  listboxId = 'poly-cmp-palette',
  placement = 'top',
}: ComposerTokenPaletteProps) {
  const listRef = useRef<HTMLDivElement | null>(null);

  const entries = useMemo(
    () => buildPaletteEntries({ kind, query, commands, skills, agents, contextItems, hasTokens, hasThread }),
    [kind, query, commands, skills, agents, contextItems, hasTokens, hasThread],
  );

  const sections = useMemo(() => {
    const groups: Array<{ title: string; items: Array<{ entry: ComposerPaletteEntry; flatIndex: number }> }> = [];
    const pushTo = (title: string, entry: ComposerPaletteEntry, flatIndex: number) => {
      const last = groups[groups.length - 1];
      if (last && last.title === title) {
        last.items.push({ entry, flatIndex });
      } else {
        groups.push({ title, items: [{ entry, flatIndex }] });
      }
    };
    entries.forEach((entry, flatIndex) => {
      if (entry.type === 'command') pushTo('Commands', entry, flatIndex);
      else if (entry.type === 'skill') pushTo('Skills', entry, flatIndex);
      else if (entry.type === 'agent') {
        const defaultSection = entry.agent.kind === 'member'
          ? 'Members'
          : entry.agent.kind === 'model'
          ? 'Models'
          : 'Companions';
        pushTo(entry.agent.section || defaultSection, entry, flatIndex);
      } else pushTo('Context', entry, flatIndex);
    });
    return groups;
  }, [entries]);

  useEffect(() => {
    if (!open || entries.length === 0) return;
    const active = listRef.current?.querySelector<HTMLElement>('[data-highlighted="true"]');
    if (active && typeof active.scrollIntoView === 'function') {
      active.scrollIntoView({ block: 'nearest' });
    }
  }, [open, highlightedIndex, entries.length]);

  if (!open) return null;

  const pickEntry = (entry: ComposerPaletteEntry) => {
    if (entry.type === 'command') onSelectCommand(entry.command);
    else if (entry.type === 'skill') onSelectSkill(entry.skill);
    else if (entry.type === 'agent') onSelectAgent(entry.agent);
    else onSelectContext(entry.item);
  };

  return (
    <div
      id={listboxId}
      className="poly-cmp-palette"
      role="listbox"
      aria-label={kind === 'slash' ? 'Commands and skills' : 'Mention model, companion, or context'}
      data-kind={kind}
      data-placement={placement}
    >
      <div className="poly-cmp-palette__list" ref={listRef}>
        {entries.length === 0 ? (
          <div className="poly-cmp-palette__empty">
            {kind === 'slash' ? 'No matching commands or skills' : 'No matching models, companions, or context'}
          </div>
        ) : (
          sections.map((section) => (
            <div key={section.title} role="group" aria-label={section.title}>
              <div className="poly-cmp-palette__section" role="presentation">
                {section.title}
              </div>
              {section.items.map(({ entry, flatIndex }) => {
                const active = flatIndex === highlightedIndex;
                let icon: ReactNode;
                let title: ReactNode;
                let desc = '';
                let hint: string | undefined;
                let shortcut: string | undefined;
                let working = false;

                if (entry.type === 'command') {
                  icon = renderCommandIcon(entry.command.icon, 14);
                  title = highlightMatch(entry.command.label, query);
                  desc = entry.command.description;
                  hint = entry.command.hint;
                  shortcut = entry.command.shortcut;
                } else if (entry.type === 'skill') {
                  icon = <Sparkles size={14} strokeWidth={1.75} aria-hidden="true" />;
                  title = highlightMatch(entry.skill.name, query);
                  desc = entry.skill.description;
                  hint = 'Skill';
                } else if (entry.type === 'agent') {
                  icon =
                    entry.agent.kind === 'member' ? (
                      <span className="poly-cmp-palette__member-avatar" aria-hidden="true">
                        {initialsOf(entry.agent.name)}
                      </span>
                    ) : entry.agent.kind === 'model' ? (
                      <Cpu size={14} strokeWidth={1.65} aria-hidden="true" />
                    ) : (
                      <AgentDendrite
                        residentKey={entry.agent.id}
                        size={20}
                        group="palette"
                        working={entry.agent.working}
                      />
                    );
                  title = highlightMatch(entry.agent.name, query);
                  desc = entry.agent.role || entry.agent.model || '';
                  hint = entry.agent.kind === 'model' ? (entry.agent.section === 'Bring into room' ? 'Add' : 'Model') : undefined;
                  working = Boolean(entry.agent.working);
                } else {
                  icon = renderContextIcon(entry.item.kind, 14);
                  title = highlightMatch(entry.item.label, query);
                  desc = entry.item.meta || '';
                }

                return (
                  <button
                    key={entry.key}
                    type="button"
                    role="option"
                    id={paletteOptionId(listboxId, flatIndex)}
                    aria-selected={active}
                    data-highlighted={active ? 'true' : undefined}
                    className="poly-cmp-palette__item"
                    tabIndex={-1}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      pickEntry(entry);
                    }}
                    onMouseEnter={() => onHighlightChange(flatIndex)}
                  >
                    <span className="poly-cmp-palette__icon" aria-hidden="true">
                      {icon}
                    </span>
                    <span className="poly-cmp-palette__body">
                      <span className="poly-cmp-palette__title">
                        {title}
                        {working ? <span className="poly-cmp-palette__live-dot" aria-hidden="true" /> : null}
                      </span>
                      {desc ? <span className="poly-cmp-palette__desc">{desc}</span> : null}
                    </span>
                    {hint ? (
                      <span className="poly-cmp-palette__hint">{hint}</span>
                    ) : shortcut ? (
                      <kbd className="poly-cmp-palette__kbd">{shortcut}</kbd>
                    ) : null}
                  </button>
                );
              })}
            </div>
          ))
        )}
      </div>
      <div className="poly-cmp-palette__foot" aria-hidden="true">
        <span>↑↓ Navigate</span>
        <span>↵ Select</span>
        <span>Esc Dismiss</span>
      </div>
    </div>
  );
}

export interface ComposerTokenTrayProps {
  tokens: readonly ComposerAttachedToken[];
  onRemove: (id: string) => void;
}

export function ComposerTokenTray({ tokens, onRemove }: ComposerTokenTrayProps) {
  if (tokens.length === 0) return null;

  return (
    <div className="poly-cmp-token-row" aria-label="Attached skills and tags">
      {tokens.map((token) => {
        let icon: ReactNode;
        if (token.kind === 'skill') {
          icon = <Sparkles size={12} strokeWidth={1.75} aria-hidden="true" />;
        } else if (token.kind === 'agent' && token.targetKind === 'model') {
          icon = <Cpu size={12} strokeWidth={1.7} aria-hidden="true" />;
        } else if (token.kind === 'agent' && token.agentId) {
          icon = <AgentDendrite residentKey={token.agentId} size={14} group="token" />;
        } else if (token.kind === 'context') {
          icon = renderContextIcon(token.subtitle?.toLowerCase(), 12);
        } else {
          icon = renderCommandIcon(token.value.replace(/^\/+/, '').toLowerCase(), 12);
        }

        return (
          <span key={token.id} className="poly-cmp-token-chip" data-kind={token.kind}>
            {icon}
            <span className="poly-cmp-token-chip__label">
              {token.kind === 'agent' ? `@${token.label}` : token.label}
            </span>
            <button
              type="button"
              className="poly-cmp-token-chip__remove"
              aria-label={`Remove ${token.label}`}
              onClick={() => onRemove(token.id)}
            >
              <X size={11} strokeWidth={2} aria-hidden="true" />
            </button>
          </span>
        );
      })}
    </div>
  );
}
