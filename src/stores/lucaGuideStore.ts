import { create } from 'zustand';
import { supabase } from '@/integrations/supabase/client';
import type { LucaGuideAction, LucaGuideContext, LucaGuideMessage } from '@/lib/lucaGuide';
import { guideAgentsPath, guidePath, routeInfo, sanitizeGuideAction, targetsForPath } from '@/lib/lucaGuide';
import { commonsAccount, isCommonsPreview } from '@/features/commons/session';

interface LucaGuideState {
  open: boolean;
  draft: string;
  edit: (draft: string) => void;
  messages: LucaGuideMessage[];
  sending: boolean;
  error: string | null;
  activeTargetId: string | null;
  setOpen: (open: boolean) => void;
  toggleOpen: () => void;
  clear: () => void;
  clearHighlight: () => void;
  highlight: (targetId: string | null) => void;
  send: (content: string, context?: Partial<LucaGuideContext>) => Promise<void>;
}

const GUIDE_RESPONSE_TIMEOUT_MS = 12000;

function nowMessage(role: LucaGuideMessage['role'], content: string, actions?: LucaGuideAction[]): LucaGuideMessage {
  return {
    id: crypto.randomUUID(),
    role,
    content,
    actions,
    createdAt: new Date().toISOString(),
  };
}

function readFunctionError(data: unknown, fallback: string): string {
  if (data && typeof data === 'object' && 'error' in data) {
    const message = (data as { error?: unknown }).error;
    if (typeof message === 'string' && message.trim()) return message;
  }
  return fallback;
}

export function sanitizeGuideReply(reply: string): string {
  return reply
    .replace(/\b(I\s+am|I'm|I’m)\s+Luca\b[^.!?\n]*(?:[.!?]|$)/gi, "I'm the Polyphonic Guide.")
    .replace(/\bLuca\s+here\b[^.!?\n]*(?:[.!?]|$)/gi, 'Polyphonic Guide here.')
    .replace(/\byour\s+guide,?\s+Luca\b/gi, 'the Polyphonic Guide')
    .replace(/\byour\s+guide\s+inside\s+Polyphonic\b/gi, 'the Polyphonic Guide')
    .replace(/\bWelcome\s+to\s+Polyphonic[.!]\s*/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function guideAction(target: string, label: string): LucaGuideAction {
  return { type: 'navigate', target, label };
}

function normalizeGuideContext(context?: Partial<LucaGuideContext>): LucaGuideContext {
  const browserPath =
    typeof window !== 'undefined' && window.location?.pathname
      ? window.location.pathname
      : '/chat';
  const browserSearch =
    typeof window !== 'undefined' && window.location?.search
      ? window.location.search
      : '';
  const path = guidePath(context?.path?.trim() || browserPath);
  const info = routeInfo(path);
  const commons = info.routeFamily === 'commons';
  // The Guide is for navigation. A reader's work, search and chat partner
  // belong exclusively to the conversation they chose, even on deep links.
  if (commons) {
    return {
      path,
      search: '',
      ...info,
      summary: info.summary + ' In Commons, Chat opens one window. Select the name at the top to switch between app help and a companion. The Guide has its own conversation and cannot see the paper. Choose Read together on a paper to return to your companion. The book by their name controls reading. Only sending a message shares published text, a passage or chart data. No screen capture is used.',
      activeAgentId: 'guide',
      activeAgentName: 'Polyphonic Guide',
      interfaceMode: context?.interfaceMode || 'guided',
      interfaceModeSummary: context?.interfaceModeSummary || '',
      interfaceModeInstruction: context?.interfaceModeInstruction || '',
      currentThreadId: null,
      availableTargets: targetsForPath(path),
    };
  }

  return {
    path,
    search: context?.search ?? browserSearch,
    pageTitle: context?.pageTitle?.trim() || info.pageTitle,
    routeFamily: context?.routeFamily?.trim() || info.routeFamily,
    summary: context?.summary?.trim() || info.summary,
    activeAgentId: context?.activeAgentId?.trim() || 'luca',
    activeAgentName: context?.activeAgentName?.trim() || 'Luca',
    interfaceMode: context?.interfaceMode || 'guided',
    interfaceModeSummary: context?.interfaceModeSummary?.trim() || 'A guided app surface for getting oriented without needing the full studio at once.',
    interfaceModeInstruction: context?.interfaceModeInstruction?.trim() || 'Start with the simplest visible path, and treat deeper Polyphonic features as optional.',
    currentThreadId: context?.currentThreadId ?? null,
    availableTargets: Array.isArray(context?.availableTargets) ? context.availableTargets : targetsForPath(path),
  };
}

function localGuideFallback(content: string, context: LucaGuideContext): { reply: string; actions?: LucaGuideAction[] } {
  const lower = content.toLowerCase();
  if (context.routeFamily === 'commons' && /\b(read|paper|papers|library)\b/.test(lower)) {
    return {
      reply: /\b(find|more|browse)\b/.test(lower)
        ? 'Open Library for papers, essays and hypotheses. Choose a piece to read it here.'
        : 'Open a paper and choose Read together. Pick a name at the top of this window, then ask your question. You can select a sentence or point to a value in a chart.',
      actions: [guideAction('/commons/library', 'Open Library')],
    };
  }
  if (/\b(rooms?)\b/.test(lower)) {
    return { reply: 'Open Rooms and choose New room. You can invite people and agents from there.', actions: [guideAction('/commons/rooms', 'Open Rooms')] };
  }
  if (/\b(commons|inbox|library|feed)\b/.test(lower)) {
    return {
      reply: 'Open the compass for Commons. You can browse the feed, read a paper in Library, or reach someone through Inbox. Choose Commons only to put the rest of the workspace away.',
      actions: [guideAction('/commons', 'Open Commons'), guideAction('/commons/library', 'Open Library'), guideAction('/commons/inbox', 'Open Inbox')],
    };
  }
  const uncertain = /\b(idk|don't know|dont know|not sure|confused|lost|start|first|begin|hello|hi|hey)\b/.test(lower);
  const wantsTour = /\b(show|tour|around|walk|where|what is this|what can|explain)\b/.test(lower);
  const wantsKey = /\b(openrouter|api key|model|connect|setup|set up)\b/.test(lower);
  const wantsAgent = /\b(agent|create|make|build|forge|entity|companion)\b/.test(lower);
  const wantsImport = /\b(import|migrate|bring|existing|export|openclaw)\b/.test(lower);
  const wantsMemory = /\b(memory|journal|notebook|mind|mnemos|profile)\b/.test(lower);

  if (wantsKey) {
    return {
      reply: "Open Models to connect OpenRouter and choose a default model. Then return to Chat and pick who to talk with.",
      actions: [guideAction('/settings/models', 'Open Models')],
    };
  }

  if (wantsImport) {
    return {
      reply: "Open Import to bring in an existing companion. If you’d like Luca’s help with the move, connect OpenRouter in Models first.",
      actions: [guideAction('/import', 'Open Import'), guideAction('/settings/models', 'Connect OpenRouter')],
    };
  }

  if (wantsAgent) {
    return {
      reply: "Open Agents to see who’s here or create someone new. You can also talk through the idea with Luca in Chat.",
      actions: [guideAction('/settings/models', 'Connect OpenRouter'), guideAction(guideAgentsPath(), 'View Agents')],
    };
  }

  if (wantsMemory) {
    return {
      reply: "Start in Notebook to read entries in order. Open Memory to look for a particular memory or Mind for a closer look at how it’s organized.",
      actions: [guideAction('/journal', 'Open Notebook'), guideAction('/memory', 'Open Memory'), guideAction('/mind', 'Open Mind')],
    };
  }

  if (wantsTour || uncertain) {
    return {
      reply: `You’re in ${context.pageTitle}. ${context.summary} What would you like to do here?`,
      actions: [
        guideAction('/settings/models', 'Connect OpenRouter'),
        guideAction('/journal', 'Open Notebook'),
        guideAction('/memory', 'Open Memory'),
        guideAction(guideAgentsPath(), 'View Agents'),
      ],
    };
  }

  return {
    reply: `What would you like to do in ${context.pageTitle}? I can help you find the right place.`,
  };
}

export const GUEST_SIGN_IN_ACTIONS: LucaGuideAction[] = [
  { type: 'navigate', target: '/signup', label: 'Create a free account' },
  { type: 'navigate', target: '/login', label: 'Sign in' },
];

async function invokeGuideWithTimeout(
  context: LucaGuideContext,
  messages: Array<{ role: LucaGuideMessage['role']; content: string }>,
) {
  const invokePromise = supabase.functions.invoke('luca-app-guide', {
    body: { context, messages },
  });

  let timer: number;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = window.setTimeout(() => reject(new Error('guide_timeout')), GUIDE_RESPONSE_TIMEOUT_MS);
  });
  try {
    return await Promise.race([invokePromise, timeoutPromise]);
  } finally {
    window.clearTimeout(timer);
  }
}

export const useLucaGuideStore = create<LucaGuideState>((set, get) => ({
  open: false,
  draft: '',
  edit: (draft) => set({ draft }),
  messages: [],
  sending: false,
  error: null,
  activeTargetId: null,

  setOpen: (open) => set({ open }),
  toggleOpen: () => set((s) => ({ open: !s.open })),
  clear: () => set({ messages: [], sending: false, draft: '', error: null, activeTargetId: null }),
  clearHighlight: () => set({ activeTargetId: null }),
  highlight: (targetId) => set({ activeTargetId: targetId }),

  send: async (content, context) => {
    const trimmed = content.trim();
    if (!trimmed || get().sending) return;
    const guideContext = normalizeGuideContext(context);

    const userMessage = nowMessage('user', trimmed);
    set((s) => ({
      messages: [...s.messages, userMessage],
      sending: true,
      error: null,
    }));

    try {
      const history = get().messages
        .slice(-10)
        .map((message) => ({ role: message.role, content: message.content }));

      const { data, error } = isCommonsPreview
        ? { data: null, error: null }
        : await invokeGuideWithTimeout(guideContext, history);

      if (!get().messages.includes(userMessage)) return;
      if (error || (data && typeof data === 'object' && 'error' in data)) {
        throw new Error(error?.message ?? readFunctionError(data, 'Polyphonic Guide is unavailable'));
      }

      if (data?.sign_in_required) {
        // The visitor has used the guest allowance: invite them to an account.
        set((s) => ({
          messages: [
            ...s.messages,
            nowMessage(
              'assistant',
              typeof data.reply === 'string' && data.reply.trim()
                ? sanitizeGuideReply(data.reply)
                : 'Create a free account to keep the conversation going.',
              GUEST_SIGN_IN_ACTIONS,
            ),
          ],
          sending: false,
        }));
        return;
      }

      const fallback = localGuideFallback(trimmed, guideContext);
      const reply =
        !data?.fallback && typeof data?.reply === 'string' && sanitizeGuideReply(data.reply).trim()
          ? sanitizeGuideReply(data.reply)
          : fallback.reply;
      const actions = !data?.fallback && Array.isArray(data?.actions)
        ? data.actions
            .map((action: LucaGuideAction) => sanitizeGuideAction(action))
            .filter(Boolean) as LucaGuideAction[]
        : undefined;

      set((s) => ({
        messages: [...s.messages, nowMessage('assistant', reply, actions?.length ? actions : fallback.actions)],
        sending: false,
      }));
    } catch (err) {
      if (!get().messages.includes(userMessage)) return;
      const message = err instanceof Error ? err.message : 'Polyphonic Guide is unavailable';
      const fallback = localGuideFallback(trimmed, guideContext);
      set((s) => ({
        messages: [
          ...s.messages,
          nowMessage('assistant', fallback.reply, fallback.actions),
        ],
        sending: false,
        error: message,
      }));
    }
  },
}));

// The Guide follows the signed-in reader across pages, never across accounts.
const stopGuideSession = commonsAccount.subscribe((account, previous) => {
  if (previous && account !== previous) {
    useLucaGuideStore.getState().clear();
    useLucaGuideStore.getState().setOpen(false);
  }
});
if (import.meta.hot) import.meta.hot.dispose(stopGuideSession);
