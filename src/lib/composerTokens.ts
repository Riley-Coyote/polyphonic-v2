import { CHAT_MODEL_OPTIONS, getChatModelLabel } from '@/lib/chatRuntime';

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
  kind?: 'agent' | 'model' | 'member';
  role?: string;
  model?: string;
  working?: boolean;
  featured?: boolean;
  section?: string;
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
  targetKind?: 'agent' | 'model';
  modelId?: string;
};

export interface ResolvedInlineChatMention {
  kind: 'agent' | 'model';
  id: string;
  label: string;
}

const MAX_TRIGGER_QUERY_LENGTH = 40;

const COMMAND_PROMPT_PREFIXES: Record<string, string> = {
  image: 'Generate an image:',
  edit: 'Edit the previous image:',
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
  // Re-enable /video (aliases: vid, clip, movie, motion) once backend video generation exists.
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
  if (!q) {
    // When empty query, keep the mention menu crisp: show all non-model entries
    // plus featured frontier models (typing any letter searches the full catalog).
    const hasFeaturedModels = agents.some((a) => a.kind === 'model' && a.featured);
    if (!hasFeaturedModels) return [...agents];
    return agents.filter((a) => a.kind !== 'model' || a.featured);
  }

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
  const pattern = new RegExp(`(^|\\s)@${escapeRegExp(clean)}(?=$|\\s|[,!?;:)\\]]|\\.(?!\\d))`, 'i');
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

const INLINE_MODEL_ALIASES: Record<string, string> = {
  gpt: 'openai/gpt-6.3-astra',
  chatgpt: 'openai/gpt-6.3-astra',
  openai: 'openai/gpt-6.3-astra',
  astra: 'openai/gpt-6.3-astra',
  'gpt-6.3': 'openai/gpt-6.3-astra',
  'gpt-6.3-astra': 'openai/gpt-6.3-astra',
  'gpt-6.2-astra': 'openai/gpt-6.2-astra',
  'gpt-5.5': 'openai/gpt-5.5',
  'gpt-5.4': 'openai/gpt-5.4',
  claude: 'anthropic/claude-opus-5.5',
  opus: 'anthropic/claude-opus-5.5',
  'claude-opus': 'anthropic/claude-opus-5.5',
  'claude-opus-5.5': 'anthropic/claude-opus-5.5',
  fable: 'anthropic/claude-fable-5.2',
  'claude-fable': 'anthropic/claude-fable-5.2',
  'claude-fable-5.2': 'anthropic/claude-fable-5.2',
  sonnet: 'anthropic/claude-sonnet-5.5',
  'claude-sonnet': 'anthropic/claude-sonnet-5.5',
  haiku: 'anthropic/claude-haiku-5.5',
  gemini: 'google/gemini-4-neon',
  neon: 'google/gemini-4-neon',
  'gemini-4-neon': 'google/gemini-4-neon',
  'gemini-4-carbon': 'google/gemini-4-carbon',
  carbon: 'google/gemini-4-carbon',
  grok: 'x-ai/grok-4.7',
  'grok-4.7': 'x-ai/grok-4.7',
  kimi: 'moonshotai/kimi-k3.1-pro',
  'kimi-k3': 'moonshotai/kimi-k3',
  'kimi-k3.1-pro': 'moonshotai/kimi-k3.1-pro',
  deepseek: 'deepseek/deepseek-v4-pro',
  'deepseek-v4': 'deepseek/deepseek-v4-pro',
  qwen: 'qwen/qwen4-max',
  qwen4: 'qwen/qwen4-max',
  glm: 'z-ai/glm-5.4',
  mistral: 'mistralai/mistral-large-4-0',
  minimax: 'minimax/minimax-m4',
  llama: 'meta-llama/llama-4-maverick',
  muse: 'meta/muse-wonder',
};

function normalizeMentionSlug(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^@+/, '')
    .replace(/[^a-z0-9.\s_-]/g, '')
    .replace(/[\s_]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

/**
 * Resolve explicit inline `@model` and `@companion` tags from attached composer
 * tokens and raw `@` mentions in message text. Preserves mention order and
 * caps at 4 targets per turn to avoid runaway multi-model bursts.
 */
export function resolveInlineChatMentions(
  text: string,
  attachedTokens: readonly ComposerAttachedToken[],
  companions: ReadonlyArray<{ id: string; name: string }>,
): ResolvedInlineChatMention[] {
  const results: ResolvedInlineChatMention[] = [];
  const seen = new Set<string>();

  const pushTarget = (target: ResolvedInlineChatMention) => {
    const key = `${target.kind}:${target.id.toLowerCase()}`;
    if (seen.has(key) || results.length >= 4) return;
    seen.add(key);
    results.push(target);
  };

  // 1. Honor explicit tokens selected from the `@` palette first.
  for (const token of attachedTokens) {
    if (token.kind !== 'agent') continue;
    if (token.targetKind === 'model' && token.modelId) {
      pushTarget({ kind: 'model', id: token.modelId, label: getChatModelLabel(token.modelId) });
      continue;
    }
    if (token.agentId?.startsWith('model:')) {
      const modelId = token.agentId.slice('model:'.length);
      pushTarget({ kind: 'model', id: modelId, label: getChatModelLabel(modelId) });
      continue;
    }
    if (token.agentId) {
      pushTarget({ kind: 'agent', id: token.agentId, label: token.label });
    }
  }

  // 2. Also detect typed `@Name` mentions in message prose (including multi-word
  //    model names like `@GPT-6.3 Astra` or short aliases like `@gpt` / `@anima`).
  const normalizedCompanions = [
    { id: 'luca', name: 'Luca' },
    { id: 'anima', name: 'Anima' },
    { id: 'vektor', name: 'Vektor' },
    ...companions,
  ];
  const companionByKey = new Map<string, { id: string; name: string }>();
  for (const c of normalizedCompanions) {
    companionByKey.set(normalizeMentionSlug(c.id), c);
    companionByKey.set(normalizeMentionSlug(c.name), c);
  }

  const modelByKey = new Map<string, { id: string; label: string }>();
  for (const m of CHAT_MODEL_OPTIONS) {
    modelByKey.set(normalizeMentionSlug(m.name), { id: m.id, label: m.name });
    modelByKey.set(normalizeMentionSlug(m.name).replace(/\./g, ''), { id: m.id, label: m.name });
    const tail = m.id.split('/').pop() || m.id;
    modelByKey.set(normalizeMentionSlug(tail), { id: m.id, label: m.name });
  }
  for (const [alias, modelId] of Object.entries(INLINE_MODEL_ALIASES)) {
    if (!modelByKey.has(alias)) {
      modelByKey.set(alias, { id: modelId, label: getChatModelLabel(modelId) });
    }
  }

  // Check multi-word exact model/companion labels (e.g. `@Claude Opus 5.5`) first,
  // masking matched spans so shorter prefixes (like `Claude Opus 5`) cannot double-match.
  let remainingText = text;
  const multiWordCandidates = [
    ...CHAT_MODEL_OPTIONS.map((m) => ({ kind: 'model' as const, id: m.id, label: m.name })),
    ...normalizedCompanions.map((c) => ({ kind: 'agent' as const, id: c.id, label: c.name })),
  ]
    .filter((item) => item.label.includes(' '))
    .sort((a, b) => b.label.length - a.label.length);

  for (const candidate of multiWordCandidates) {
    const spanRe = new RegExp(`(^|[\\s(\\[{])@${escapeRegExp(candidate.label)}(?=$|\\s|[,!?;:)\\]]|\\.(?!\\d))`, 'gi');
    if (spanRe.test(remainingText)) {
      pushTarget(candidate);
      remainingText = remainingText.replace(spanRe, '$1 ');
    }
  }

  // Then single-token `@handle` mentions (allowing dots/hyphens like `@gpt-6.3-astra`).
  const tokenRe = /(^|[\s([{])@([a-zA-Z0-9][a-zA-Z0-9._-]{1,62})(?=$|[\s,?!;:)\]])/g;
  let match: RegExpExecArray | null;
  while ((match = tokenRe.exec(remainingText)) !== null) {
    const raw = (match[2] ?? '').replace(/\.+$/, '');
    const slug = normalizeMentionSlug(raw);
    if (!slug) continue;
    const comp = companionByKey.get(slug);
    if (comp) {
      pushTarget({ kind: 'agent', id: comp.id, label: comp.name });
      continue;
    }
    const mod = modelByKey.get(slug) ?? modelByKey.get(slug.replace(/\./g, ''));
    if (mod) {
      pushTarget({ kind: 'model', id: mod.id, label: mod.label });
    }
  }

  return results;
}
