import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { chooseInterfaceMode } from '@/lib/interfaceMode';
import {
  filterMentionAgents,
  resolveInlineChatMentions,
  type ComposerAttachedToken,
  type ComposerMentionAgent,
} from '@/lib/composerTokens';
import { buildPaletteEntries } from '@/components/composer/ComposerTokenPalette';
import {
  extractGroupMentionKeys,
  extractGroupModelId,
  groupAgentMentionKey,
  groupParticipantDisplayLabel,
  isGroupModelAgentId,
  makeGroupModelAgentId,
  type GroupRoomAgent,
} from '@/lib/groupRooms';

function readRepoFile(path: string): string {
  return readFileSync(join(process.cwd(), path), 'utf8');
}

describe('Model-first welcome and natural entry', () => {
  it('defaults onboarding to direct frontier models alongside Luca, Anima, and custom companions', () => {
    const onboarding = readRepoFile('src/pages/Onboarding.tsx');
    expect(onboarding).toContain("useState<OnboardingIntent>('chat_models')");
    expect(onboarding).toContain('Chat with frontier models');
    expect(onboarding).toContain('Talk with Luca or Anima');
    expect(onboarding).toContain('Create a custom companion');
    expect(onboarding).toContain('Skip straight to chat');
    expect(
      chooseInterfaceMode({
        intent: 'chat_models',
        comfort: 'medium',
        expectations: ['companion'],
        startingModel: 'anthropic/claude-opus-5.5',
      }),
    ).toBe('guided');
  });

  it('always includes both Luca and Anima in ChatTargetPicker and supports Anima natively in chat-multi', () => {
    const picker = readRepoFile('src/components/composer/ChatTargetPicker.tsx');
    const chatMulti = readRepoFile('supabase/functions/chat-multi/index.ts');

    expect(picker).toContain('const ANIMA_AGENT');
    expect(picker).toContain("visible.some((agent) => agent.id === 'anima')");
    expect(chatMulti).toContain('isBuiltInCompanion(agentId)');
    expect(chatMulti).toContain('ANIMA_SOUL');
  });
});

describe('Inline @ tagging for models and companions in regular chat', () => {
  const companions = [
    { id: 'luca', name: 'Luca' },
    { id: 'anima', name: 'Anima' },
    { id: 'glyph-weaver', name: 'Glyph Weaver' },
  ];

  it('resolves single and multi-model inline mentions in order from text and tokens', () => {
    const tokens: ComposerAttachedToken[] = [
      {
        id: 'model:openai/gpt-6.3-astra',
        kind: 'agent',
        targetKind: 'model',
        modelId: 'openai/gpt-6.3-astra',
        label: 'GPT-6.3 Astra',
        value: 'GPT-6.3 Astra',
        agentId: 'model:openai/gpt-6.3-astra',
      },
    ];
    const resolved = resolveInlineChatMentions(
      '@GPT-6.3 Astra and @gemini what do you both see here? also @Anima',
      tokens,
      companions,
    );
    expect(resolved).toEqual([
      { kind: 'model', id: 'openai/gpt-6.3-astra', label: 'GPT-6.3 Astra' },
      { kind: 'model', id: 'google/gemini-4-neon', label: 'Gemini 4 Neon' },
      { kind: 'agent', id: 'anima', label: 'Anima' },
    ]);
  });

  it('resolves multi-word model names and short aliases while capping at 4 targets', () => {
    const resolved = resolveInlineChatMentions(
      '@Claude Opus 5.5 @gpt @grok @kimi @deepseek compare approaches',
      [],
      companions,
    );
    expect(resolved).toHaveLength(4);
    expect(resolved.map((r) => r.id)).toEqual([
      'anthropic/claude-opus-5.5',
      'openai/gpt-6.3-astra',
      'x-ai/grok-4.7',
      'moonshotai/kimi-k3.1-pro',
    ]);
  });

  it('shows featured models on empty @ query and searches full catalog on typed query', () => {
    const list: ComposerMentionAgent[] = [
      { id: 'luca', name: 'Luca', kind: 'agent', role: 'Companion' },
      { id: 'model:anthropic/claude-opus-5.5', name: 'Claude Opus 5.5', kind: 'model', role: 'Anthropic', featured: true },
      { id: 'model:mistralai/codestral-2508', name: 'Codestral', kind: 'model', role: 'Mistral', featured: false },
    ];
    expect(filterMentionAgents(list, '').map((a) => a.id)).toEqual([
      'luca',
      'model:anthropic/claude-opus-5.5',
    ]);
    expect(filterMentionAgents(list, 'codestral').map((a) => a.id)).toEqual([
      'model:mistralai/codestral-2508',
    ]);

    const entries = buildPaletteEntries({ kind: 'mention', query: '', agents: list });
    expect(entries.map((e) => e.key)).toEqual(['agent:luca', 'agent:model:anthropic/claude-opus-5.5']);
  });
});

describe('Universal peer consultation and multi-model group rooms', () => {
  it('handles direct model participants and dotted model handles cleanly in group rooms', () => {
    const participantId = makeGroupModelAgentId('openai/gpt-6.3-astra');
    expect(isGroupModelAgentId(participantId)).toBe(true);
    expect(extractGroupModelId(participantId)).toBe('openai/gpt-6.3-astra');
    expect(groupAgentMentionKey({ agent_id: participantId, display_name: 'GPT-6.3 Astra' })).toBe('gpt-6.3-astra');
    expect(extractGroupMentionKeys('Compare @gpt-6.3-astra and @claude-opus-5.5. @everyone')).toEqual([
      'gpt-6.3-astra',
      'claude-opus-5.5',
      'everyone',
    ]);

    const modelParticipant: GroupRoomAgent = {
      id: 'ra-1',
      room_id: 'room-1',
      owner_user_id: 'user-1',
      agent_id: participantId,
      display_name: 'GPT-6.3 Astra',
      avatar_color: 'sage',
      mention_policy: 'members',
      state: 'active',
      added_by_user_id: 'user-1',
      added_at: '2026-12-12T00:00:00.000Z',
      removed_at: null,
      updated_at: '2026-12-12T00:00:00.000Z',
    };
    expect(groupParticipantDisplayLabel(modelParticipant)).toBe('GPT-6.3 Astra');
  });

  it('wires universal consult_peer, turn_override, direct room models, and bounded roundtable in edge functions', () => {
    const consultTargets = readRepoFile('supabase/functions/_shared/consult-targets.ts');
    const agentConsult = readRepoFile('supabase/functions/agent-consult/index.ts');
    const toolExecute = readRepoFile('supabase/functions/anima-tool-execute/index.ts');
    const openrouterAgent = readRepoFile('supabase/functions/_shared/agent-runtime/openrouter-agent.ts');
    const chatMulti = readRepoFile('supabase/functions/chat-multi/index.ts');
    const groupSave = readRepoFile('supabase/functions/group-room-agent-save/index.ts');
    const groupSend = readRepoFile('supabase/functions/group-message-send/index.ts');
    const groupRequest = readRepoFile('supabase/functions/group-agent-request/index.ts');

    expect(consultTargets).toContain('resolveModelReference');
    expect(consultTargets).toContain('looksLikePeerConsultRequest');
    expect(agentConsult).toContain('resolveConsultTarget');
    expect(toolExecute).toContain('name: "consult_peer"');
    expect(toolExecute).toContain('consult_only');
    expect(openrouterAgent).toContain('name: "consult_peer"');
    expect(chatMulti).toContain('turn_override');
    expect(chatMulti).toContain('target_agent_id');
    expect(chatMulti).toContain('consultOnly: consultOnlyPlanner');
    expect(groupSave).toContain('isModelParticipantId(rawAgentId)');
    expect(groupSend).toContain('mentionsEveryone');
    expect(groupSend).toContain('ensureSeatedParticipant');
    expect(groupRequest).toContain('isRoundtableTurn');
    expect(groupRequest).toContain('MAX_ROUNDTABLE_TURN');
  });
});
