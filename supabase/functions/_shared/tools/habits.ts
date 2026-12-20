/**
 * Team D Backend Tool Plugin: `teach_habit` (Habits Learned by Example).
 *
 * When a user says "remember how I do this", "always do it like this", or
 * demonstrates a before/after example in chat, this tool synthesizes a clean,
 * secret-scrubbed Habit/Skill draft in `agent_skill_candidates` (+ example pair
 * & provenance) AND creates an inspectable `external_drafts` approval card
 * (`polyphonic_habits:approve_habit`) so the user can review, edit, and approve
 * with 1 click — never silently mutating active `agent_skills`.
 */

import {
  deriveTriggerKeywords,
  normalizeSkillName,
} from "../agents/skills.ts";
import {
  createExternalDraft,
  type DraftDbClient,
  type DraftExecutor,
} from "../external-vault/drafts.ts";
import {
  exportSkillToMarkdown,
  redactSensitiveFromHabitText,
  sanitizeHabitMarkdown,
  synthesizeHabitDeterministic,
} from "../habits.ts";
import { isMacMemoryMode, type MemoryLocationClient } from "../memory-location.ts";
import type { TaintDbClient } from "../untrusted-input.ts";
import type { ToolPluginDefinition } from "./types.ts";

// Minimal structural Supabase query helper so both Supabase JS clients and test mocks work.
interface HabitQueryResult {
  data: unknown;
  error: { code?: string; message?: string } | null;
}

interface HabitQuery extends PromiseLike<HabitQueryResult> {
  select(columns?: string): HabitQuery;
  eq(column: string, value: unknown): HabitQuery;
  order(column: string, opts?: { ascending?: boolean }): HabitQuery;
  limit(count: number): HabitQuery;
  single(): HabitQuery;
  maybeSingle(): HabitQuery;
  insert(value: Record<string, unknown>): HabitQuery;
  upsert(value: Record<string, unknown>, opts?: { onConflict?: string }): HabitQuery;
  update(value: Record<string, unknown>): HabitQuery;
}

type DynamicClient = {
  from: (table: string) => HabitQuery;
};

export const approveHabitDraftExecutor: DraftExecutor = async ({ db, userId, draft }) => {
  const macMode = await isMacMemoryMode(db as unknown as MemoryLocationClient, userId);
  if (macMode) {
    return {
      ok: false,
      error: "Mac memory mode is active — export this habit as SKILL.md for local Mnemos instead of writing to cloud memory.",
    };
  }

  const client = db as unknown as DynamicClient;
  const payload = draft.payload ?? {};
  const candidateId = typeof payload.candidate_id === "string" ? payload.candidate_id.trim() : "";
  const agentId = typeof payload.agent_id === "string" && payload.agent_id.trim()
    ? payload.agent_id.trim()
    : (draft.agent_id || "luca");
  const rawName = typeof payload.name === "string" ? payload.name.trim() : "";
  const name = normalizeSkillName(rawName);
  const rawDesc = typeof payload.description === "string" ? payload.description.trim() : "";
  const rawContent = typeof payload.content === "string" ? payload.content.trim() : "";
  const rawKeywords = Array.isArray(payload.trigger_keywords)
    ? payload.trigger_keywords.filter((k): k is string => typeof k === "string")
    : [];

  if (!rawName || (name === "luca-skill" && rawName.toLowerCase() !== "luca-skill") || !rawDesc || !rawContent) {
    return { ok: false, error: "Habit draft payload is incomplete (valid name, description, and content required)." };
  }

  const description = redactSensitiveFromHabitText(rawDesc).text.trim().slice(0, 500);
  const content = sanitizeHabitMarkdown(rawContent).content;
  if (!description || !content) {
    return { ok: false, error: "Habit draft description and markdown content cannot be empty after sanitization." };
  }
  const triggerKeywords = deriveTriggerKeywords(name, description, rawKeywords);

  // If overwriting an existing live skill with the same (user_id, agent_id, name),
  // snapshot its previous state first so no version is ever lost.
  const { data: existingSkillRaw } = await client
    .from("agent_skills")
    .select("id, description, trigger_keywords, content")
    .eq("user_id", userId)
    .eq("agent_id", agentId)
    .eq("name", name)
    .maybeSingle();

  const existingSkill = existingSkillRaw as {
    id?: string;
    description?: string;
    trigger_keywords?: string[];
    content?: string;
  } | null;

  if (existingSkill?.id) {
    const { data: latestVerRaw } = await client
      .from("agent_skill_versions")
      .select("version, content, description")
      .eq("skill_id", existingSkill.id)
      .eq("user_id", userId)
      .order("version", { ascending: false })
      .limit(1);
    const latestVer = Array.isArray(latestVerRaw)
      ? (latestVerRaw[0] as { version?: number; content?: string; description?: string } | undefined)
      : undefined;
    const matchesLatest =
      latestVer &&
      latestVer.content === existingSkill.content &&
      latestVer.description === existingSkill.description;
    if (!matchesLatest) {
      const nextVersion = (typeof latestVer?.version === "number" ? latestVer.version : 0) + 1;
      await client.from("agent_skill_versions").insert({
        user_id: userId,
        skill_id: existingSkill.id,
        version: nextVersion,
        content: existingSkill.content ?? "",
        description: existingSkill.description ?? null,
        trigger_keywords: existingSkill.trigger_keywords || [],
        change_note: "Snapshot before approving chat habit draft",
      });
    }
  }

  const { data: upsertedSkillRaw, error: upsertErr } = await client
    .from("agent_skills")
    .upsert(
      {
        user_id: userId,
        agent_id: agentId,
        name,
        description,
        trigger_keywords: triggerKeywords,
        content,
        source_thread_id: draft.thread_id ?? null,
      },
      { onConflict: "user_id,agent_id,name" },
    )
    .select("id, name, description, trigger_keywords, content")
    .single();

  const upsertedSkill = upsertedSkillRaw as {
    id?: string;
    name?: string;
    description?: string;
    trigger_keywords?: string[];
    content?: string;
  } | null;

  if (upsertErr || !upsertedSkill?.id) {
    return { ok: false, error: "Could not save approved habit into agent_skills." };
  }

  await client
    .from("agent_skill_provenance")
    .upsert(
      {
        skill_id: upsertedSkill.id,
        user_id: userId,
        origin: "demonstrated",
        credited_handles: [],
      },
      { onConflict: "skill_id" },
    );

  if (candidateId) {
    await client
      .from("agent_skill_examples")
      .update({ skill_id: upsertedSkill.id })
      .eq("candidate_id", candidateId)
      .eq("user_id", userId);

    await client
      .from("agent_skill_candidates")
      .update({ status: "approved", reviewed_at: new Date().toISOString() })
      .eq("id", candidateId)
      .eq("user_id", userId);
  }

  if (!existingSkill?.id) {
    const { data: existingVersions } = await client
      .from("agent_skill_versions")
      .select("version")
      .eq("skill_id", upsertedSkill.id)
      .eq("user_id", userId)
      .order("version", { ascending: false })
      .limit(1);

    if (!Array.isArray(existingVersions) || existingVersions.length === 0) {
      await client.from("agent_skill_versions").insert({
        user_id: userId,
        skill_id: upsertedSkill.id,
        version: 1,
        content: upsertedSkill.content,
        description: upsertedSkill.description,
        trigger_keywords: upsertedSkill.trigger_keywords || [],
        change_note: "Approved from chat habit draft",
      });
    }
  }

  return {
    ok: true,
    result: {
      skill_id: upsertedSkill.id,
      name: upsertedSkill.name,
      agent_id: agentId,
    },
  };
};

export const teachHabitTool: ToolPluginDefinition = {
  name: "teach_habit",
  aliases: ["remember_habit", "save_habit"],
  schema: {
    type: "function",
    function: {
      name: "teach_habit",
      description:
        "Capture a repeatable habit or procedural skill when the user demonstrates how they want something done ('remember how I do this', 'do it like I just showed you', or a before/after pair). Produces an inspectable Habit Draft card for 1-click approval — never silently overwrites active skills.",
      parameters: {
        type: "object",
        properties: {
          name: {
            type: "string",
            description: "Short descriptive name or kebab-case slug (optional).",
          },
          description: {
            type: "string",
            description: "Concise 1-sentence description of when to apply this habit.",
          },
          input_example: {
            type: "string",
            description: "Before / input example illustrating the starting situation (optional).",
          },
          desired_output: {
            type: "string",
            description: "After / desired output illustrating how the user wants it done (optional).",
          },
          notes: {
            type: "string",
            description: "Specific rules, tone preferences, formatting constraints, or edge cases (optional).",
          },
          trigger_keywords: {
            type: "array",
            items: { type: "string" },
            description: "Keywords or short phrases that should activate this habit (optional).",
          },
        },
        required: ["description"],
      },
    },
  },
  promptLine:
    "- teach_habit: Capture a repeatable habit or procedural skill when the user says 'remember how I do this', 'do it like I just showed you', or provides a before/after example. Creates an inspectable draft card for confirmation.",
  promptRule:
    "- When the user explicitly teaches a repeatable format, workflow, or style ('remember how I do this'), call teach_habit with sanitized examples and clear procedural steps so they can review and confirm the draft card.",
  execute: async (args, ctx) => {
    if (!ctx.userId) {
      return { error: "Sign in required to save a habit draft." };
    }

    const description = typeof args.description === "string" ? args.description.trim() : "";
    const inputExample = typeof args.input_example === "string" ? args.input_example : "";
    const desiredOutput = typeof args.desired_output === "string" ? args.desired_output : "";
    const notes = typeof args.notes === "string" ? args.notes : "";
    const rawName = typeof args.name === "string" ? args.name : "";
    const triggerKeywords = Array.isArray(args.trigger_keywords)
      ? args.trigger_keywords.filter((k): k is string => typeof k === "string")
      : [];

    if (!description && !inputExample && !desiredOutput && !notes) {
      return { error: "Provide a description or before/after example to draft a habit." };
    }

    const synthesized = synthesizeHabitDeterministic({
      name: rawName,
      description,
      input_example: inputExample,
      desired_output: desiredOutput,
      notes,
      trigger_keywords: triggerKeywords,
    });

    const skillMd = exportSkillToMarkdown({
      name: synthesized.name,
      description: synthesized.description,
      trigger_keywords: synthesized.trigger_keywords,
      content: synthesized.content,
      origin: "demonstrated",
      examples:
        synthesized.example.input_example || synthesized.example.desired_output
          ? [synthesized.example]
          : [],
    });

    const macMode = await isMacMemoryMode(
      ctx.supabase as unknown as MemoryLocationClient,
      ctx.userId,
    );
    if (macMode) {
      return {
        ok: true,
        card_kind: "habit_draft",
        mac_memory_mode: true,
        local_portable_export: true,
        draft: {
          agent_id: ctx.agentId,
          name: synthesized.name,
          description: synthesized.description,
          trigger_keywords: synthesized.trigger_keywords,
          content: synthesized.content,
          example: synthesized.example,
        },
        skill_md: skillMd,
        redacted_count: synthesized.redactedCount,
        note: "Mac memory mode is active, so this habit was prepared as a portable SKILL.md without writing to cloud memory.",
      };
    }

    const client = ctx.supabase as unknown as DynamicClient;
    let candidateRow: Record<string, unknown> | null = null;
    const slugCandidates = [
      synthesized.name,
      `${synthesized.name.slice(0, 56)}-${crypto.randomUUID().slice(0, 5)}`,
    ];

    for (const candidateName of slugCandidates) {
      const { data: cand, error: candErr } = await client
        .from("agent_skill_candidates")
        .insert({
          user_id: ctx.userId,
          agent_id: ctx.agentId,
          name: candidateName,
          description: synthesized.description,
          trigger_keywords: synthesized.trigger_keywords,
          content: synthesized.content,
          confidence: 1.0,
          status: "pending",
          source_thread_id: ctx.threadId,
          source_message_id: ctx.sourceMessageId,
        })
        .select("*")
        .single();

      if (!candErr && cand) {
        candidateRow = cand as Record<string, unknown>;
        break;
      }
      const isDup = candErr?.code === "23505" || String(candErr?.message ?? "").includes("duplicate");
      if (!isDup) {
        return { error: "Could not create habit draft candidate." };
      }
    }

    if (!candidateRow) {
      return { error: "Could not create habit draft candidate." };
    }

    const finalName = String(candidateRow.name ?? synthesized.name);
    const finalSkillMd = finalName === synthesized.name
      ? skillMd
      : exportSkillToMarkdown({
          name: finalName,
          description: synthesized.description,
          trigger_keywords: synthesized.trigger_keywords,
          content: synthesized.content,
          origin: "demonstrated",
          examples:
            synthesized.example.input_example || synthesized.example.desired_output
              ? [synthesized.example]
              : [],
        });

    if (synthesized.example.input_example || synthesized.example.desired_output || synthesized.example.notes) {
      await client.from("agent_skill_examples").insert({
        user_id: ctx.userId,
        agent_id: ctx.agentId,
        candidate_id: candidateRow.id,
        input_example: synthesized.example.input_example,
        desired_output: synthesized.example.desired_output,
        notes: synthesized.example.notes ?? null,
        source_message_id: ctx.sourceMessageId,
      });
    }

    await client.from("agent_skill_candidate_provenance").upsert(
      {
        candidate_id: candidateRow.id,
        user_id: ctx.userId,
        origin: "demonstrated",
        credited_handles: [],
      },
      { onConflict: "candidate_id" },
    );

    // Best-effort creation of an inspectable Wave 0 ExternalDraftCard record
    let externalDraft: Record<string, unknown> | null = null;
    try {
      const created = await createExternalDraft(
        ctx.supabase as unknown as DraftDbClient & TaintDbClient,
        {
          userId: ctx.userId,
          agentId: ctx.agentId,
          threadId: ctx.threadId,
          sourceMessageId: ctx.sourceMessageId,
          provider: "polyphonic_habits",
          actionKind: "approve_habit",
          title: `Habit draft: ${finalName}`,
          summary: synthesized.description,
          payload: {
            candidate_id: candidateRow.id,
            agent_id: ctx.agentId,
            name: finalName,
            description: synthesized.description,
            trigger_keywords: synthesized.trigger_keywords,
            content: synthesized.content,
            example: synthesized.example,
          },
        },
      );
      externalDraft = created as unknown as Record<string, unknown>;
    } catch {
      // Candidate row is already persisted for Settings -> Self-model review.
    }

    return {
      ok: true,
      card_kind: "habit_draft",
      candidate: candidateRow,
      external_draft: externalDraft,
      skill_md: finalSkillMd,
      redacted_count: synthesized.redactedCount,
      note:
        `Drafted habit '${finalName}' for review. Tell the user they can inspect, test, edit, or confirm it in one click (and mention if any secrets/emails were automatically redacted).`,
    };
  },
};
