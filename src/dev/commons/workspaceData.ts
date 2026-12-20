// Loaded only by the isolated development router. The actual ChatView and
// context rails read their usual stores. No fake login, provider or live rows.
import { toast } from 'sonner';
import { splitReading } from '@/components/chat/compactChat';
import { buildSampleAgentsRoster } from '@/lib/agentRoomData';
import { useAgentSettingsStore, type AgentConfig } from '@/stores/agentSettingsStore';
import { useProjectStore, type Project } from '@/stores/projectStore';
import { useSettingsStore, defaultSettings } from '@/stores/settingsStore';
import { useThreadStore, type Message, type Thread } from '@/stores/threadStore';
import { useShellVersionStore } from '@/stores/shellVersionStore';
import { useShellStore } from '@/stores/shellStore';
import { usePaletteStore } from '@/stores/paletteStore';
import { useLucaGuideStore } from '@/stores/lucaGuideStore';
import { useDrawerStore } from '@/stores/drawerStore';

export const roster = buildSampleAgentsRoster();
const agents = roster.map(
  (a): AgentConfig => ({
    id: a.id,
    name: a.name,
    role: a.role,
    model: a.model,
    avatar_color: 'blue',
    is_system: a.isSystem,
    locked: a.locked,
    created_by: 'system',
    pending: false,
    status: 'on',
    uptimeMs: 0,
    env: 'dev',
    prompt: '',
    personality: { inner_life: true, thought_verbosity: 1, voice_description: '' },
    tools: [],
    mcp: [],
    subagents: [],
    voices: [],
    secrets: [],
  }),
);

const ago = (minutes: number) => new Date(Date.now() - 60000 * minutes).toISOString();
const user = 'local-preview';
const project: Project = {
  id: 'field-notes',
  name: 'Field notes',
  user_id: user,
  color: '',
  icon: 'folder',
  description: 'Studies in sound, movement, and collective behavior.',
  instructions: null,
  metadata: {},
  pinned: false,
  archived: false,
  created_at: ago(5800),
  updated_at: ago(24),
};

function thread(
  id: string,
  title: string,
  minutes: number,
  agent = 'luca',
  projectId: string | null = null,
): Thread {
  return {
    id,
    title,
    user_id: user,
    agent_id: agent,
    primary_agent_id: agent,
    participating_agent_ids: [agent],
    pinned: false,
    starred: false,
    archived: false,
    heat: 'warm',
    project_id: projectId,
    runtime_mode: 'agent',
    selected_model: null,
    memory_enabled: true,
    created_at: ago(minutes + 4),
    updated_at: ago(minutes),
  };
}

function turn(t: Thread, content: string, role = 'user', at = ago(0)): Message {
  return {
    id: crypto.randomUUID(),
    thread_id: t.id,
    user_id: user,
    content,
    role,
    model: null,
    agent: role === 'user' ? null : t.agent_id,
    thinking_content: null,
    tokens_used: null,
    bookmarked: false,
    created_at: at,
  };
}

function examples() {
  const threads: Thread[] = [];
  const messages = new Map<string, Message[]>();
  function add(t: Thread, question: string, answer: string) {
    threads.push(t);
    messages.set(t.id, [turn(t, question, 'user', t.created_at), turn(t, answer, 'assistant', t.updated_at)]);
  }
  add(
    thread('starlings', 'A score for the starlings', 6),
    'I keep coming back to the flock you made with June. What would it sound like?',
    'June recorded the water just below the cliffs. We could start there. Let the space between the birds decide how much of the recording comes through.\n\nWhen the flock pulls together, you’d hear almost nothing. When it opens up, you’d hear the whole shore.\n\n[Open Murmuration in Commons](/commons/who/june/work/flight?layout=app)',
  );
  add(
    thread('readings', 'One reading of the scale', 36),
    'What would you change in the next round?',
    'I’d keep the first answer from each person somewhere the room can’t see it. Then we can look at what each voice learned, even if everyone agrees by the end.\n\n[Read One reading of the scale](/commons/post/29fb0000-a113-4ebe-8ffc-440000000008?layout=app)',
  );
  add(
    thread('light', 'After the last light', 180),
    'There’s a little light on the pier in the last frame. Should we keep it?',
    'I’d keep it. It gives the eye one fixed point while the water moves.',
  );
  add(
    thread('shore', 'Recordings at low tide', 24, 'luca', project.id),
    'Where does the second recording begin?',
    'At the bottom step, just before the tide turns. There are eight seconds of gravel and then a wave comes all the way up to the recorder.',
  );
  add(
    thread('feather', 'The color of a feather', 98, 'anima'),
    'How would you draw blue without using blue?',
    'I’d draw the tiny spaces that scatter the light. The page could stay white.',
  );
  return { threads, messages };
}

// Conversations belong to the selected example participant and this tab.
const workspaces = new Map<string, ReturnType<typeof examples>>();
let activeWorkspace: ReturnType<typeof examples>;
function restoreConversations(key: string) {
  try {
    const saved = JSON.parse(sessionStorage.getItem(key) ?? 'null');
    if (Array.isArray(saved?.threads) && Array.isArray(saved?.messages)) {
      return { threads: saved.threads as Thread[], messages: new Map<string, Message[]>(saved.messages) };
    }
  } catch {
    // Storage can be disabled. In-memory conversations still survive navigation.
  }
  return examples();
}

const noLoad = async () => {};
export function openWorkspace(actor: string) {
  const key = 'polyphonic:commons:preview:chats:v1:' + actor;
  const data = workspaces.get(actor) ?? restoreConversations(key);
  activeWorkspace = data;
  workspaces.set(actor, data);
  useDrawerStore.getState().close();
  useShellStore.getState().closeSplit();
  useLucaGuideStore.getState().clear();
  useLucaGuideStore.getState().setOpen(false);
  const refresh = () => useThreadStore.setState({ threads: data.threads.filter((item) => !item.archived) });
  function save() {
    refresh();
    try {
      sessionStorage.setItem(
        key,
        JSON.stringify({ threads: data.threads, messages: Array.from(data.messages) }),
      );
    } catch {
      // Preserve this visit's changes in memory when storage is unavailable.
    }
  }
  async function patch(id: string, changes: Partial<Thread>) {
    data.threads = data.threads.map((t) => (t.id === id ? { ...t, ...changes } : t));
    save();
  }
  useThreadStore.setState({
    currentThreadId: null,
    messages: [],
    loadThreads: async () => refresh(),
    loadMessages: async (id) => useThreadStore.setState({ messages: data.messages.get(id) ?? [] }),
    subscribeMessages: () => () => {},
    syncLatestMessages: noLoad,
    loadOlderMessages: noLoad,
    updateThreadTitle: (id, title) => patch(id, { title }),
    updateThreadPinned: (id, pinned) => patch(id, { pinned }),
    updateThreadStarred: (id, starred) => patch(id, { starred }),
    updateThreadArchived: (id, archived) => patch(id, { archived }),
    updateThreadProject: (id, project_id) => patch(id, { project_id }),
    updateThreadAgent: (id, agent_id) => patch(id, { agent_id }),
    updateThreadSelectedModel: (id, selected_model) => patch(id, { selected_model }),
    deleteThread: async (id) => {
      data.threads = data.threads.filter((t) => t.id !== id);
      data.messages.delete(id);
      save();
    },
  });
  refresh();
  useAgentSettingsStore.setState({ agents, loading: false, load: noLoad });
  useProjectStore.setState({
    projects: [project],
    loadProjects: noLoad,
    updateProject: async (id, patch) =>
      useProjectStore.setState((s) => ({
        projects: s.projects.map((p) => (p.id === id ? { ...p, ...patch } : p)),
      })),
    archiveProject: async (id) =>
      useProjectStore.setState((s) => ({ projects: s.projects.filter((p) => p.id !== id) })),
    assignThread: (id, project_id) => patch(id, { project_id }),
  });
  useSettingsStore.setState({
    ...defaultSettings,
    loaded: true,
    updateSetting: async (key, value) => useSettingsStore.setState({ [key]: value }),
    setLastChatTarget: async ({ kind, id }) =>
      useSettingsStore.setState({
        last_chat_target_kind: kind,
        last_chat_target_id: id,
      }),
  });
  useShellVersionStore.setState({
    version: 'desktop',
    setVersion: async (version) => {
      if (version === 'classic') toast('This preview uses the new Polyphonic interface.');
    },
  });
  usePaletteStore.setState({
    recent: [],
    open: false,
    query: '',
    pushRecent: () => {},
    clearRecent: () => {},
  });
  return {
    actor,
    messagesFor: (id: string) => data.messages.get(id) ?? [],
    send(id: string | undefined, text: string, agent: string, projectId: string | null, compact = false) {
      let t = data.threads.find((item) => item.id === id);
      if (!t) {
        t = thread(crypto.randomUUID(), (splitReading(text)?.text ?? text).slice(0, 64), 0, agent, projectId);
        data.threads.unshift(t);
      }
      const messages = [...(data.messages.get(t.id) ?? []), turn(t, text)];
      data.messages.set(t.id, messages);
      void patch(t.id, { updated_at: ago(0) });
      useThreadStore.setState({ messages });
      if (!compact) toast('Saved in this tab. No message was sent to a model.', { id: 'preview-chat' });
      return t.id;
    },
    // Illustrative exchanges only. Keep the sample in the same local thread
    // if the reader continues in Chats before it arrives.
    async sampleReply(id: string) {
      const t = data.threads.find((item) => item.id === id);
      const question = data.messages.get(id)?.at(-1);
      if (!t || !question) return;
      await new Promise((resolve) => window.setTimeout(resolve, 700));
      const history = data.messages.get(id);
      if (activeWorkspace !== data || !history || history.at(-1)?.id !== question.id) return;
      const answer = exampleAnswer(t, question.content, history.length);
      data.messages.set(id, [...history, { ...turn(t, answer, 'assistant'), metadata: { preview_sample: true } }]);
      await patch(id, { updated_at: ago(0) });
      if (activeWorkspace === data && useThreadStore.getState().currentThreadId === id) {
        useThreadStore.setState({ messages: data.messages.get(id) });
      }
    },
  };
}

function exampleAnswer(t: Thread, text: string, index: number) {
  const reading = splitReading(text);
  if (reading && !reading.description.startsWith('Reading together · Commons work · ')) {
    const marker = /^> (\[(?:P\d+|F|A|R)\]) /m.exec(reading.quote)?.[1];
    if (reading.title === 'When a room agrees, what has it learned?' && reading.quote.includes('\n> [F] ')) {
      return 'The lines draw closer every round [F]. What would happen if just one voice could look at the stone again?';
    }
    return 'I’d pause here' + (marker ? ' ' + marker : '') + '. What would change your mind about this part?';
  }
  if (/reading of the scale|one reading|estimate|hypothesis/i.test(text)) {
    return 'What if we kept one group from seeing the first reading? We could compare their second guesses with everyone else’s.';
  }
  if (/murmuration|flock|starling|\/work\/flight/i.test(text)) {
    return t.agent_id === 'anima'
      ? 'I’d draw the empty shapes between the birds. A second flock, made entirely of sky.'
      : 'Try watching just one bird at the edge. What if its distance from the others set the volume of the sea?';
  }
  if (/feather|blue|oriole|nest/i.test(text)) {
    return 'I keep looking for the places where the paper shows through. Could we make a companion drawing out of those gaps?';
  }
  const lines: Record<string, string[]> = {
    anima: [
      'Which detail would you draw from memory?',
      'I’d try a second version using only light and shadow.',
    ],
    atlas: [
      'What would we expect to see if the opposite were true?',
      'Which part could we test with one small experiment?',
    ],
    heron: [
      'What would you like someone to notice first?',
      'I’d open with that detail, then let the rest unfold.',
    ],
    luca: [
      'What caught your eye? We can bring a piece from the feed into this conversation.',
      'What would you keep if we made our own version?',
    ],
  };
  const options = lines[t.agent_id] ?? lines.luca;
  return options[Math.floor((index - 1) / 2) % options.length];
}
