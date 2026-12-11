export type ComposerTriggerKind = 'slash' | 'mention';

export type ComposerTrigger = {
  kind: ComposerTriggerKind;
  query: string;
  start: number;
  end: number;
};

export type ComposerSlashCommand = {
  id: string;
  command: string;
  label: string;
  description: string;
  hint?: string;
  shortcut?: string;
  icon:
    | 'image'
    | 'edit'
    | 'video'
    | 'search'
    | 'observer'
    | 'details'
    | 'split'
    | 'new'
    | 'remember'
    | 'clear';
  mode: 'action' | 'token' | 'prefill';
  prefill?: string;
  aliases?: readonly string[];
};

export type ComposerSkillItem = {
  id: string;
  name: string;
  description: string;
  triggerKeywords?: string[];
  content?: string;
};

export type ComposerMentionAgent = {
  id: string;
  name: string;
  role?: string;
  model?: string;
  working?: boolean;
};

export type ComposerContextItem = {
  id: string;
  kind: 'project' | 'thread' | 'file';
  label: string;
  meta?: string;
};

export type ComposerAttachedToken = {
  id: string;
  kind: 'skill' | 'agent' | 'context' | 'command';
  label: string;
  subtitle?: string;
  value: string;
  content?: string;
  agentId?: string;
};

const MAX_TRIGGER_QUERY_LENGTH = 40;

const COMMAND_PROMPT_PREFIXES: Record<string, string> = {
  image: 'Generate an image:',
  edit: 'Edit the previous image:',
  video: 'Create a short video clip:',
  search: 'Search the web:',
};

export const BUILT_IN_SLASH_COMMANDS: readonly ComposerSlashCommand[] = [
  {
    id: 'image',
    command: '/image',
    label: '/image',
    description: 'Generate an image',
    hint: 'Create',
    icon: 'image',
    mode: 'token',
    aliases: ['img', 'photo', 'picture', 'draw'],
  },
  {
    id: 'edit',
    command: '/edit',
    label: '/edit',
    description: 'Edit the previous image',
    hint: 'Edit',
    icon: 'edit',
    mode: 'token',
  },
  {
    id: 'video',
    command: '/video',
    label: '/video',
    description: 'Create a short video clip',
    hint: 'Create',
    icon: 'video',
    mode: 'token',
    aliases: ['vid', 'clip', 'movie', 'motion'],
  },
  {
    id: 'search',
    command: '/search',
    label: '/search',
    description: 'Search the web with sources',
    hint: 'Web',
    icon: 'search',
    mode: 'token',
    aliases: ['web', 'find', 'lookup'],
  },
  {
    id: 'remember',
    command: '/remember',
    label: '/remember',
    description: 'Save something to their memory',
    hint: 'Memory',
    icon: 'remember',
    mode: 'prefill',
    prefill: 'Remember this: ',
    aliases: ['memo', 'note', 'save', 'memory'],
  },
  {
    id: 'observer',
    command: '/observer',
    label: '/observer',
    description: 'Open Observer side note',
    shortcut: '⌘⇧O',
    icon: 'observer',
    mode: 'action',
    aliases: ['obs', 'side'],
  },
  {
    id: 'details',
    command: '/details',
    label: '/details',
    description: 'Show conversation details',
    shortcut: '⌘⌥I',
    icon: 'details',
    mode: 'action',
    aliases: ['info', 'inspect'],
  },
  {
    id: 'split',
    command: '/split',
    label: '/split',
    description: 'Toggle split view',
    icon: 'split',
    mode: 'action',
  },
  {
    id: 'new',
    command: '/new',
    label: '/new',
    description: 'Start a new chat',
    shortcut: '⌘N',
    icon: 'new',
    mode: 'action',
  },
  {
    id: 'clear',
    command: '/clear',
    label: '/clear',
    description: 'Clear attached tags and skills',
    icon: 'clear',
    mode: 'action',
  },
];

function escapeRegExp(source: string): string {
  return source.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matchRank(primary: string, query: string): number {
  const normalized = primary.toLowerCase();
  if (normalized.startsWith(query)) return 0;
  if (normalized.includes(query)) return 1;
  return -1;
}

function rankText(fields: readonly { text: string | undefined; weight: number }[], query: string): number {
  let best = Number.POSITIVE_INFINITY;
  for (const field of fields) {
    if (!field.text) continue;
    const rank = matchRank(field.text, query);
    if (rank !== -1) {
      const score = field.weight * 2 + rank;
      if (score < best) best = score;
    }
  }
  return best;
}

export function detectComposerTrigger(value: string, caret: number): ComposerTrigger | null {
  const end = Math.max(0, Math.min(value.length, Number.isFinite(caret) ? Math.floor(caret) : value.length));
  let start = end;
  while (start > 0 && !/\s/.test(value[start - 1])) {
    start -= 1;
  }
  if (end - start < 1) return null;

  const lead = value[start];
  if (lead !== '/' && lead !== '@') return null;
  if (start > 0 && !/\s/.test(value[start - 1])) return null;

  const query = value.slice(start + 1, end);
  if (query.length > MAX_TRIGGER_QUERY_LENGTH) return null;
  if (query.includes('/') || query.includes('@')) return null;

  return {
    kind: lead === '/' ? 'slash' : 'mention',
    query,
    start,
    end,
  };
}

export function replaceTriggerRange(
  value: string,
  trigger: ComposerTrigger,
  replacement: string,
): { value: string; caret: number } {
  const before = value.slice(0, trigger.start);
  const after = value.slice(trigger.end);
  return {
    value: `${before}${replacement}${after}`,
    caret: before.length + replacement.length,
  };
}

export function filterSlashCommands(
  commands: readonly ComposerSlashCommand[],
  query: string,
  options: { hasTokens: boolean; hasThread: boolean },
): ComposerSlashCommand[] {
  const visible = commands.filter((cmd) => {
    if (cmd.id === 'clear' && !options.hasTokens) return false;
    if (cmd.id === 'details' && !options.hasThread) return false;
    return true;
  });

  const q = query.trim().toLowerCase().replace(/^\/+/, '');
  if (!q) return visible;

  return visible
    .map((cmd, index) => {
      const bareCommand = cmd.command.replace(/^\/+/, '');
      const bareLabel = cmd.label.replace(/^\/+/, '');
      const score = rankText(
        [
          { text: bareCommand, weight: 0 },
          { text: cmd.id, weight: 0 },
          { text: bareLabel, weight: 0 },
          ...(cmd.aliases ?? []).map((alias) => ({ text: alias, weight: 0.5 })),
          { text: cmd.hint, weight: 1 },
          { text: cmd.description, weight: 2 },
        ],
        q,
      );
      return { cmd, index, score };
    })
    .filter((entry) => Number.isFinite(entry.score))
    .sort((a, b) => a.score - b.score || a.index - b.index)
    .map((entry) => entry.cmd);
}

export function filterSkills(
  skills: readonly ComposerSkillItem[],
  query: string,
): ComposerSkillItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...skills];

  return skills
    .map((skill, index) => {
      const keywordFields = (skill.triggerKeywords ?? []).map((kw) => ({ text: kw, weight: 1 }));
      const score = rankText(
        [
          { text: skill.name, weight: 0 },
          ...keywordFields,
          { text: skill.description, weight: 2 },
        ],
        q,
      );
      return { skill, index, score };
    })
    .filter((entry) => Number.isFinite(entry.score))
    .sort((a, b) => a.score - b.score || a.index - b.index)
    .map((entry) => entry.skill);
}

export function filterMentionAgents(
  agents: readonly ComposerMentionAgent[],
  query: string,
): ComposerMentionAgent[] {
  const q = query.trim().toLowerCase().replace(/^@+/, '');
  if (!q) return [...agents];

  return agents
    .map((agent, index) => {
      const score = rankText(
        [
          { text: agent.name, weight: 0 },
          { text: agent.id, weight: 0 },
          { text: agent.role, weight: 1 },
          { text: agent.model, weight: 2 },
        ],
        q,
      );
      return { agent, index, score };
    })
    .filter((entry) => Number.isFinite(entry.score))
    .sort((a, b) => a.score - b.score || a.index - b.index)
    .map((entry) => entry.agent);
}

export function filterContextItems(
  items: readonly ComposerContextItem[],
  query: string,
): ComposerContextItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...items];

  return items
    .map((item, index) => {
      const score = rankText(
        [
          { text: item.label, weight: 0 },
          { text: item.meta, weight: 1 },
          { text: item.kind, weight: 2 },
        ],
        q,
      );
      return { item, index, score };
    })
    .filter((entry) => Number.isFinite(entry.score))
    .sort((a, b) => a.score - b.score || a.index - b.index)
    .map((entry) => entry.item);
}

function hasMentionInText(text: string, label: string): boolean {
  const clean = label.trim();
  if (!clean) return true;
  const pattern = new RegExp(`(^|\\s)@${escapeRegExp(clean)}(?=$|\\s|[.,!?;:)\\]])`, 'i');
  return pattern.test(text);
}

export function buildPromptWithTokens(
  text: string,
  tokens: readonly ComposerAttachedToken[],
): string {
  if (tokens.length === 0) return text;

  const trimmed = text.trim();
  const commandParts: string[] = [];
  const skillParts: string[] = [];
  const contextParts: string[] = [];
  const agentParts: string[] = [];
  const seen = new Set<string>();

  const pushUnique = (bucket: string[], part: string) => {
    const key = part.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    bucket.push(part);
  };

  for (const token of tokens) {
    if (token.kind === 'command') {
      const normalizedKey = token.value.replace(/^\/+/, '').toLowerCase();
      const phrase = COMMAND_PROMPT_PREFIXES[normalizedKey] ?? `${token.subtitle || token.label}:`;
      pushUnique(commandParts, phrase);
    } else if (token.kind === 'skill') {
      pushUnique(skillParts, `[Skill: ${token.label}]`);
    } else if (token.kind === 'context') {
      pushUnique(contextParts, `[Context: ${token.label}]`);
    } else if (token.kind === 'agent') {
      if (!hasMentionInText(trimmed, token.label)) {
        pushUnique(agentParts, `@${token.label}`);
      }
    }
  }

  const prefix = [...commandParts, ...skillParts, ...contextParts, ...agentParts].join(' ');
  if (!prefix) return text;
  return trimmed ? `${prefix} ${trimmed}` : prefix;
}
