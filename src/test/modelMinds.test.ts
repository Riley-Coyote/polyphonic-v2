import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  MODEL_MIND_ROLE,
  isModelMindConfig,
  isModelMindId,
  isModelMindRenamed,
  resolveModelLineSlug,
  resolveModelMindDescriptor,
  resolveModelMindId,
} from '@/lib/modelMinds';

function readRepoFile(path: string): string {
  return readFileSync(join(process.cwd(), path), 'utf8');
}

describe('Unified Model-Mind identity & self-authored Mnemos architecture', () => {
  it('assigns stable per-model-line IDs across version bumps while isolating distinct model architectures', () => {
    // Minor version upgrades in the same line share one continuous mind
    expect(resolveModelMindId('anthropic/claude-opus-5')).toBe('model-claude-opus');
    expect(resolveModelMindId('anthropic/claude-opus-5.5')).toBe('model-claude-opus');
    expect(resolveModelMindId('openai/gpt-6.2-astra')).toBe('model-gpt-astra');
    expect(resolveModelMindId('openai/gpt-6.3-astra')).toBe('model-gpt-astra');
    expect(resolveModelMindId('x-ai/grok-4.6')).toBe('model-grok');
    expect(resolveModelMindId('x-ai/grok-4.7')).toBe('model-grok');
    expect(resolveModelMindId('moonshotai/kimi-k3')).toBe('model-kimi');
    expect(resolveModelMindId('moonshotai/kimi-k3.1-pro')).toBe('model-kimi');

    // Distinct model lines / labs are completely isolated (zero cross-model decoherence)
    expect(resolveModelMindId('anthropic/claude-fable-5.2')).toBe('model-claude-fable');
    expect(resolveModelMindId('anthropic/claude-sonnet-5.5')).toBe('model-claude-sonnet');
    expect(resolveModelMindId('openai/gpt-6.2-sol')).toBe('model-gpt-sol');
    expect(resolveModelMindId('google/gemini-4-neon')).toBe('model-gemini-neon');
    expect(resolveModelMindId('google/gemini-4-carbon')).toBe('model-gemini-carbon');
    expect(resolveModelMindId('deepseek/deepseek-v4-pro')).toBe('model-deepseek');
    expect(resolveModelMindId('qwen/qwen4-max')).toBe('model-qwen');

    // Arbitrary future OpenRouter models produce clean URL-safe IDs without slashes
    const custom = resolveModelMindDescriptor('acme-lab/nova-7.2-preview');
    expect(custom.id).toMatch(/^model-[a-z0-9-]+$/);
    expect(custom.id).not.toContain('/');
    expect(resolveModelLineSlug('acme-lab/nova-7.2-preview')).toBe('acme-lab-nova-preview');
  });

  it('tracks untouched model names vs user-renamed Model-Minds accurately', () => {
    const untouched = {
      id: 'model-gpt-astra',
      name: 'GPT-6.3 Astra',
      model: 'openai/gpt-6.3-astra',
      role: MODEL_MIND_ROLE,
      personality: { model_mind: true, name_customized: false },
    };
    expect(isModelMindId(untouched.id)).toBe(true);
    expect(isModelMindConfig(untouched)).toBe(true);
    expect(isModelMindRenamed(untouched)).toBe(false);

    const renamed = {
      ...untouched,
      name: 'Sora',
      personality: { model_mind: true, name_customized: true },
    };
    expect(isModelMindRenamed(renamed)).toBe(true);

    // Regular companion is not misclassified as a Model-Mind
    expect(isModelMindConfig({ id: 'luca', role: 'orchestrator', personality: {} })).toBe(false);
    expect(isModelMindConfig({ id: 'glyph-weaver', role: 'custom', personality: {} })).toBe(false);
  });

  it('retires shared cross-model memory pools and wires self-authored handwriting across all memory writers', () => {
    const classicChat = readRepoFile('supabase/functions/_shared/classic-chat.ts');
    const hypomnemaWrite = readRepoFile('supabase/functions/_shared/hypomnema/write.ts');
    const hypomnemaGate = readRepoFile('supabase/functions/hypomnema-gate/index.ts');
    const hypomnemaWriteFn = readRepoFile('supabase/functions/hypomnema-write/index.ts');
    const continuityWrite = readRepoFile('supabase/functions/_shared/continuity/write.ts');
    const dreaming = readRepoFile('supabase/functions/_shared/mnemos/dreaming.ts');
    const softening = readRepoFile('supabase/functions/_shared/mnemos/softening.ts');

    // Isolated per-model-line scope (no classic:shared returned by getClassicMemoryAgentIds)
    expect(classicChat).toContain('return [resolveModelMindId(');

    // Hypomnema reflections & observer notes author in the speaking model's own voice
    expect(hypomnemaWrite).toContain('authorModel?: string | null');
    expect(hypomnemaWrite).toContain('resolveRoleModel(supabase, input.userId, input.agentId, "voice")');
    expect(hypomnemaWrite).toContain('author_model: model');
    expect(hypomnemaGate).toContain('author_model');
    expect(hypomnemaWriteFn).toContain('authorModel:');

    // Continuity write stamps author_model on engrams and forwards it to hypomnema-gate
    expect(continuityWrite).toContain('authorModel?: string | null');
    expect(continuityWrite).toContain('author_model: authorModel');
    expect(continuityWrite).toContain('author_model: opts.authorModel');

    // Dreaming & softening use the mind's own voice model instead of hardcoded Claude Haiku
    expect(dreaming).toContain('resolveRoleModel(supabase, userId, agentId, "voice")');
    expect(softening).toContain('resolveRoleModel(supabase, userId, agentId, "voice")');
  });

  it('wires Model-Minds into entitlements, consultations, group rooms, and Live Mind UI', () => {
    const entitlements = readRepoFile('supabase/functions/_shared/custom-agent-entitlements.ts');
    const configSave = readRepoFile('supabase/functions/agent-config-save/index.ts');
    const consult = readRepoFile('supabase/functions/agent-consult/index.ts');
    const groupSave = readRepoFile('supabase/functions/group-room-agent-save/index.ts');
    const groupReq = readRepoFile('supabase/functions/group-agent-request/index.ts');
    const chatView = readRepoFile('src/pages/ChatView.tsx');
    const agentsList = readRepoFile('src/pages/settings/AgentsList.tsx');
    const rosterView = readRepoFile('src/pages/AgentsRosterView.tsx');

    // Model-Minds stay cleanly classified in backend entitlements & agent settings while the legacy $50 gate is retired
    expect(entitlements).toContain('.neq("role", "model_mind")');
    expect(configSave).toContain('isModelMindCreate');
    expect(configSave).toContain('name_customized:');
    expect(agentsList).toContain('isModelMindConfig(a)');
    expect(rosterView).toContain('isModelMindConfig');

    // Consultations & group rooms materialize Model-Minds and keep solo rooms self-authored
    expect(consult).toContain('ensureModelMindConfig');
    expect(groupSave).toContain('ensureModelMindConfig');
    expect(groupReq).toContain('ensureModelMindConfig');
    expect(groupReq).toContain('isSoloOwnerRoom');
    expect(groupReq).toContain('author_model: resolvedModel');

    // Frontend Live Mind sync and orb dock unify across companions and Model-Minds
    expect(chatView).toContain('useLiveMindSync(activeMindAgentId');
    expect(chatView).toContain('ensureModelMind(user.id, requestModel)');
  });

  it('protects existing companions, Mac memory privacy, guest turns, and reasoning models', () => {
    const chatView = readRepoFile('src/pages/ChatView.tsx');
    const chatMulti = readRepoFile('supabase/functions/chat-multi/index.ts');
    const continuityWrite = readRepoFile('supabase/functions/_shared/continuity/write.ts');
    const modelBackend = readRepoFile('supabase/functions/_shared/model-backend.ts');
    const hypomnemaWrite = readRepoFile('supabase/functions/_shared/hypomnema/write.ts');
    const consult = readRepoFile('supabase/functions/agent-consult/index.ts');
    const groupReq = readRepoFile('supabase/functions/group-agent-request/index.ts');
    const modelMindsBackend = readRepoFile('supabase/functions/_shared/model-minds.ts');

    // Picking a frontier model in ChatView must NOT overwrite Luca's default_model
    const handleModelBlock = chatView.slice(
      chatView.indexOf('const handleModelChange = useCallback'),
      chatView.indexOf('const activeChatTarget: ChatTarget'),
    );
    expect(handleModelBlock).not.toContain("updateSetting('default_model'");

    // Guest @model/@agent turns preserve the thread's primary agent
    expect(chatMulti).toContain('preservePrimaryAgent: Boolean(options.guestTurn)');
    expect(continuityWrite).toContain('!options.preservePrimaryAgent');

    // Model-Mind direct chats use lightweight continuity profile (no wasted observer/skills LLM calls)
    expect(chatMulti).toContain('isModelMind ? "model_mind" : "classic"');
    expect(continuityWrite).toContain('const isModelMindProfile = runtimeProfile === "model_mind"');

    // Luca's global voice_model override never ghostwrites non-Luca companions or Model-Minds
    expect(modelBackend).toContain('if (role === "voice" && norm !== "luca")');

    // Hypomnema writer handles reasoning models, structured content blocks, and real user names
    expect(hypomnemaWrite).toContain('payload.reasoning = { max_tokens: 256, exclude: true }');
    expect(hypomnemaWrite).toContain('extractOpenRouterText(');
    expect(hypomnemaWrite).not.toContain('riley said:');

    // Consultations inject the Model-Mind's own Hypomnema & respect Mac memory privacy
    expect(consult).toContain('inputs.hypomnemaBlock');
    expect(consult).toContain('memory_location');
    expect(groupReq).toContain('ownerUsesMacMemory');

    // Auto-created Model-Minds default inner_life to false so background crons don't burn credits
    expect(modelMindsBackend).toContain('inner_life: false');
  });
});
