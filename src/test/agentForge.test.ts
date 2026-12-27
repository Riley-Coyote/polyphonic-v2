import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

function readRepoFile(path: string): string {
  return readFileSync(join(process.cwd(), path), 'utf8');
}

describe('Agent Forge runtime', () => {
  it('ships a migration-free agent-forge edge function with proposal, commit, and cancel actions', () => {
    const source = readRepoFile('supabase/functions/agent-forge/index.ts');
    const config = readRepoFile('supabase/config.toml');

    expect(config).toMatch(/\[functions\.agent-forge\]\s+verify_jwt = false/);
    expect(source).toContain('action === "propose_create" || action === "propose_update"');
    expect(source).toContain('action === "cancel"');
    expect(source).toContain('action !== "commit"');
    expect(source).not.toContain('Forge requires a saved signed-in account');
    expect(source).toContain('ensureCanCreateCustomAgent');
    expect(source).toContain('RESERVED_AGENT_IDS');
    expect(source).toContain('agent_configs');
    expect(source).toContain('agent_identity');
    expect(source).toContain('kind: "permission_request"');
    expect(source).toContain('forge_kind: "agent_forge_proposal"');
  });

  it('validates complete Open Clause blueprints before any persistent write', () => {
    const source = readRepoFile('supabase/functions/agent-forge/index.ts');

    expect(source).toContain('identity_docs');
    expect(source).toContain('"soul", "convictions", "user_model", "self_model"');
    expect(source).toContain('Blueprint runtime instructions are required');
    expect(source).toContain('Blueprint model is not allowed');
    expect(source).toContain('Resident or locked agents cannot be modified by Forge');
    expect(source).toContain('createUniqueAgentId');
  });

  it('exposes forge_agent through both Luca tool paths and updates prompt guidance', () => {
    const planner = readRepoFile('supabase/functions/anima-tool-execute/index.ts');
    const sdk = readRepoFile('supabase/functions/_shared/agent-runtime/openrouter-agent.ts');
    const chatMulti = readRepoFile('supabase/functions/chat-multi/index.ts');
    const lucaSoul = readRepoFile('supabase/functions/_shared/agents/luca-soul.ts');

    expect(planner).toContain('name: "forge_agent"');
    expect(planner).toContain('edgeFn = "agent-forge"');
    expect(planner).toContain('draft the full Open Clause shape');
    expect(planner).toContain('forceForgeOnly');
    expect(planner).toContain('max_tokens: planningModel === "moonshotai/kimi-k3"');
    expect(planner).toContain(': options.maxTokens ?? (forceForgeOnly ? 12_000 : 700)');
    expect(planner).toContain('force_forge_only === true');
    expect(planner).toContain('If the user asks for a generic agent, companion agent, test agent');
    expect(planner).toContain('The only valid tool path is forge_agent. Do not create an artifact.');
    expect(planner).toContain('raw === "ForgeAgentBlueprint"');
    expect(planner).toContain('normalizeForgeArgs(args)');
    expect(planner).toContain('Do not call ForgeAgentBlueprint or invent another tool name');

    expect(sdk).toContain('name: "forge_agent"');
    expect(sdk).toContain('invokeEdgeJson(options, "agent-forge"');
    expect(sdk).toContain('Never changes agent data directly');

    expect(chatMulti).toContain('const agentIsSystemLuca = agentId === "luca"');
    expect(chatMulti).toContain('!onboardingHandoff && !forceForgeRequest && !likelyGeneratedMediaRequest && agentIsSystemLuca && backend.allowTools && sdkRuntimeRequested');
    expect(chatMulti).toContain('force_forge_only: forceForgeOnly');
    expect(chatMulti).toContain('function looksLikeLegacyToolPlannerRequest');
    expect(chatMulti).toContain('const classicK3ToolsEnabled = classicRuntime && selectedClassicModel === "moonshotai/kimi-k3" && backend.allowTools');
    expect(chatMulti).toContain('const likelyToolRequest = (agentRuntimeActive || classicK3ToolsEnabled) && agentIsSystemLuca && looksLikeLegacyToolPlannerRequest');
    expect(chatMulti).toContain('(agentRuntimeActive && explicitAgentRuntime) || likelyToolRequest');
    expect(chatMulti).toContain('digital\\s+(entity|companion|being|mind)');
    expect(chatMulti).toContain('character\\s+card');
    expect(chatMulti).toContain('const onboardingHandoff');
    expect(chatMulti).toContain('!simulationRequestWithoutForgeSubject');
    expect(chatMulti).toContain('looksLikeAgentForgeRequest(visibleMessageForRouting)');
    expect(chatMulti).toContain('Do not mention the hidden handoff, do not call Forge yet');
    expect(chatMulti).toContain('tool_planner_fallback: true');
    expect(chatMulti).toContain('findForgeToolError');
    expect(chatMulti).toContain('forge_proposal_failed');
    expect(chatMulti).toContain('forge_agent (draft complete custom-agent blueprints as inline approval cards)');
    expect(chatMulti).toContain('findForgeProposalResult');
    expect(chatMulti).toContain('return sseDoneResponse(corsHeaders, { duplicate: true, ...donePayload })');
    expect(planner).toContain('function looksLikeForgeFallbackLeak');
    expect(planner).toContain('Tool planning, image generation, and Forge all');
    expect(planner).toContain('decrypt_user_api_key');
    expect(planner).toContain('missing_api_key');
    expect(planner).toContain('const mcpTools = !consultOnly && !forceForgeOnly && userId');
    expect(planner).toContain('body.tool_choice = { type: "function", function: { name: "forge_agent" } }');
    expect(planner).toContain('retrying with forced forge_agent tool choice');
    expect(planner).toContain('loadAnchoredForgeProposal');
    expect(planner).toContain('unapproved create proposals must remain propose_create');
    expect(planner).toContain('anchoredForgeProposal.action === "update" ? "propose_update" : "propose_create"');
    expect(lucaSoul).toContain('Forge shows the user a proposal card');
  });

  it('renders Forge proposal messages before the generic permission card and refreshes agents on approval', () => {
    const chatView = readRepoFile('src/pages/ChatView.tsx');
    const card = readRepoFile('src/components/agents/AgentForgeCard.tsx');

    const forgeBranchIndex = chatView.indexOf('const forgeProposal = getForgeProposalMetadata(msg)');
    const permissionBranchIndex = chatView.indexOf("if (msg.kind === 'permission_request')");

    expect(chatView).toContain("supabase.functions.invoke('agent-forge'");
    expect(chatView).toContain('await loadAgentSettings(user.id)');
    expect(chatView).toContain('onSwitch={(agentId) => { void switchToForgedAgent(agentId); }}');
    expect(chatView).toContain('<div className="msg-body">\n                    <AgentForgeCard');
    expect(forgeBranchIndex).toBeGreaterThan(-1);
    expect(permissionBranchIndex).toBeGreaterThan(-1);
    expect(forgeBranchIndex).toBeLessThan(permissionBranchIndex);

    expect(card).toContain('Create agent');
    expect(card).toContain('Update agent');
    expect(card).toContain('Switch to agent');
    expect(card).toContain('Review full blueprint');
  });

  it('prevents Forge approval follow-ups from leaking raw tool-call JSON into chat', () => {
    const chatMulti = readRepoFile('supabase/functions/chat-multi/index.ts');

    expect(chatMulti).toContain('function looksLikeForgeApprovalFollowup');
    expect(chatMulti).toContain('loadLatestForgeProposalForThread');
    expect(chatMulti).toContain('commitForgeProposalFromChat');
    expect(chatMulti).toContain('forge_acknowledgement');
    expect(chatMulti).toContain('RAW_FORGE_TOOL_LEAK_MESSAGE');
    expect(chatMulti).toContain('function looksLikeRawForgeToolLeak');
    expect(chatMulti).toContain('pendingContent');
    expect(chatMulti).toContain('Please try again; I should show a Forge proposal card, not a forge_agent text block.');
  });

  it('uses live OpenRouter planner models with cross-provider fallback instead of retired Gemini 2.5 IDs', () => {
    const planner = readRepoFile('supabase/functions/anima-tool-execute/index.ts');
    const modelBackend = readRepoFile('supabase/functions/_shared/model-backend.ts');
    const attachments = readRepoFile('supabase/functions/_shared/attachments.ts');
    const sensory = readRepoFile('supabase/functions/_shared/sensory-memory/encoding.ts');
    const initiate = readRepoFile('supabase/functions/anima-initiate/index.ts');
    const observe = readRepoFile('supabase/functions/anima-observe/index.ts');
    const quickCapture = readRepoFile('supabase/functions/quick-capture/index.ts');

    expect(planner).not.toContain('"google/gemini-2.5-flash"');
    expect(planner).toContain('const DEFAULT_PLANNING_MODEL = "google/gemini-3.5-flash-lite"');
    expect(planner).toContain('const FORGE_PLANNING_MODEL = "google/gemini-3.8-flash"');
    expect(planner).toContain('const FALLBACK_PLANNING_MODEL = "openai/gpt-5.4-mini"');
    expect(planner).toContain('planningModelCandidates');

    for (const source of [modelBackend, attachments, sensory, initiate, observe]) {
      expect(source).not.toContain('"google/gemini-2.5-flash"');
      expect(source).not.toContain('"google/gemini-2.5-pro"');
    }
    expect(observe).not.toContain('"x-ai/grok-4"');
    expect(observe).not.toContain('"google/gemini-3-pro-preview"');
    expect(quickCapture).not.toContain('"anthropic/claude-3.5-haiku"');
  });
});
