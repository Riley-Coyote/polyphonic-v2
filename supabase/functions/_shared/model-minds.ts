import { normalizeModelId } from "./models.ts";
import { getFriendlyModelLabel, labAvatarColorForModel } from "./consult-targets.ts";

export const MODEL_MIND_ID_PREFIX = "model-";
export const MODEL_MIND_ROLE = "model_mind";

export const KNOWN_MODEL_MIND_LABS = new Set([
  "anthropic",
  "openai",
  "google",
  "x-ai",
  "moonshotai",
  "deepseek",
  "qwen",
  "meta",
  "meta-llama",
  "z-ai",
  "mistralai",
  "minimax",
]);

const VALID_OPENROUTER_MODEL_RE = /^[a-z0-9][a-z0-9-]{0,38}\/[a-z0-9][a-z0-9._:-]{0,80}$/i;

export function isKnownCatalogModelId(rawModelId: unknown): rawModelId is string {
  if (typeof rawModelId !== "string") return false;
  const trimmed = rawModelId.trim();
  if (!trimmed || trimmed.length > 100 || !VALID_OPENROUTER_MODEL_RE.test(trimmed)) return false;
  const normalized = normalizeModelId(trimmed) || trimmed;
  const lab = normalized.split("/")[0]?.toLowerCase() ?? "";
  return KNOWN_MODEL_MIND_LABS.has(lab);
}

export function resolveCanonicalModelMindCreate(
  agentId: string,
  rawModelId: unknown,
): ModelMindDescriptor | null {
  if (!isKnownCatalogModelId(rawModelId)) return null;
  const descriptor = resolveModelMindDescriptor(rawModelId);
  if (descriptor.id !== agentId) return null;
  return descriptor;
}

export interface ModelMindDescriptor {
  id: string;
  modelId: string;
  defaultName: string;
  modelLine: string;
  lab: string;
  avatarColor: string;
}

export interface ModelMindConfigRow {
  id: string;
  name: string;
  role: string;
  model: string;
  prompt: string;
  avatar_color: string;
  is_system: boolean;
  locked: boolean;
  personality: Record<string, unknown>;
}

export const DEFAULT_MODEL_MIND_TOOLS = [
  { id: "browse", name: "browse", on: false, gated: true },
  { id: "workspace_file", name: "workspace.file", on: true },
  { id: "web_search", name: "web.search", on: true },
  { id: "read_url", name: "read.url", on: true },
  { id: "memory_read", name: "memory.read", on: true },
  { id: "memory_write", name: "memory.write", on: true },
  { id: "update_soul", name: "soul.update", on: false, gated: true },
  { id: "update_self_model", name: "self-model.update", on: false, gated: true },
];

function slugPart(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

/**
 * Mirrors src/lib/modelMinds.ts: maps a frontier model slug to a stable
 * model-line key so version upgrades preserve continuous self-authored memory
 * while distinct model architectures remain completely isolated.
 */
export function resolveModelLineSlug(rawModelId: string): string {
  const normalized = (normalizeModelId(rawModelId) || rawModelId || "openrouter/model").toLowerCase();
  const [rawLab = "model", rawTail = normalized] = normalized.split("/");
  const lab = rawLab === "meta-llama" ? "meta" : rawLab;
  const tail = rawTail.split(":")[0] || rawTail;

  if (lab === "anthropic") {
    if (tail.includes("fable")) return "claude-fable";
    if (tail.includes("opus")) return "claude-opus";
    if (tail.includes("sonnet")) return "claude-sonnet";
    if (tail.includes("haiku")) return "claude-haiku";
    return "claude";
  }
  if (lab === "openai") {
    if (tail.includes("astra")) return "gpt-astra";
    if (tail.includes("sol")) return "gpt-sol";
    if (tail.includes("terra")) return "gpt-terra";
    if (tail.includes("luna")) return "gpt-luna";
    if (tail.includes("mini") || tail.includes("nano")) return "gpt-mini";
    if (tail.startsWith("o1") || tail.startsWith("o3") || tail.startsWith("o4")) return "openai-o";
    return "gpt";
  }
  if (lab === "google") {
    if (tail.includes("gemma")) return "gemma";
    if (tail.includes("neon")) return "gemini-neon";
    if (tail.includes("carbon")) return "gemini-carbon";
    if (tail.includes("argon")) return "gemini-argon";
    if (tail.includes("hydrogen")) return "gemini-hydrogen";
    if (tail.includes("flash")) return "gemini-flash";
    return "gemini";
  }
  if (lab === "x-ai") return "grok";
  if (lab === "moonshotai") return tail.includes("code") ? "kimi-code" : "kimi";
  if (lab === "deepseek") {
    if (tail.includes("r1")) return "deepseek-r1";
    if (tail.includes("flash")) return "deepseek-flash";
    return "deepseek";
  }
  if (lab === "qwen") {
    if (tail.includes("coder")) return "qwen-coder";
    if (tail.includes("omni")) return "qwen-omni";
    return "qwen";
  }
  if (lab === "meta") {
    if (tail.includes("llama")) return "llama";
    if (tail.includes("muse")) return "muse";
    return "meta";
  }
  if (lab === "z-ai") return "glm";
  if (lab === "mistralai") return tail.includes("codestral") ? "codestral" : "mistral";
  if (lab === "minimax") return "minimax";

  const cleanLab = slugPart(lab) || "openrouter";
  const cleanTail = slugPart(tail.replace(/[-_.]?\d+(\.\d+)*/g, "")) || slugPart(tail) || "chat";
  return `${cleanLab}-${cleanTail}`.slice(0, 38);
}

export function resolveModelMindDescriptor(rawModelId: string): ModelMindDescriptor {
  const modelId = normalizeModelId(rawModelId) || rawModelId.trim();
  const rawLab = modelId.split("/")[0]?.toLowerCase() || "openrouter";
  const lab = rawLab === "meta-llama" ? "meta" : rawLab;
  const modelLine = resolveModelLineSlug(modelId);
  const id = `${MODEL_MIND_ID_PREFIX}${modelLine}`.slice(0, 48);
  return {
    id,
    modelId,
    defaultName: getFriendlyModelLabel(modelId),
    modelLine,
    lab,
    avatarColor: labAvatarColorForModel(modelId),
  };
}

export function resolveModelMindId(rawModelId: string): string {
  return resolveModelMindDescriptor(rawModelId).id;
}

export function isModelMindId(agentId: string | null | undefined): boolean {
  return typeof agentId === "string" && agentId.trim().toLowerCase().startsWith(MODEL_MIND_ID_PREFIX);
}

export function isModelMindRow(row: { id?: string | null; role?: string | null; personality?: unknown } | null | undefined): boolean {
  if (!row) return false;
  if (row.role === MODEL_MIND_ROLE) return true;
  if (row.personality && typeof row.personality === "object" && (row.personality as Record<string, unknown>).model_mind === true) {
    return true;
  }
  return isModelMindId(row.id);
}

/**
 * Lazily creates (or refreshes) the persistent Model-Mind `agent_configs` row
 * for `(userId, modelId)`.
 *
 * - On first contact with a model line, inserts a real `agent_configs` identity
 *   named after the model (e.g. "GPT-6.3 Astra") with its own isolated Mnemos
 *   agent_id (e.g. "model-gpt-astra").
 * - On later contacts with a newer release in the same model line, updates
 *   `model` and updates `name` ONLY if the user has not renamed the mind.
 */
export async function ensureModelMindConfig(
  // deno-lint-ignore no-explicit-any -- accepts service-role or user-scoped Supabase client
  supabase: any,
  userId: string,
  rawModelId: string,
): Promise<ModelMindConfigRow> {
  const descriptor = resolveModelMindDescriptor(rawModelId);
  const fallbackRow: ModelMindConfigRow = {
    id: descriptor.id,
    name: descriptor.defaultName,
    role: MODEL_MIND_ROLE,
    model: descriptor.modelId,
    prompt: "",
    avatar_color: descriptor.avatarColor,
    is_system: false,
    locked: false,
    personality: {
      inner_life: false,
      thought_verbosity: 1,
      voice_description: "",
      proactive_autonomy: false,
      model_mind: true,
      model_line: descriptor.modelLine,
      name_customized: false,
    },
  };

  if (!supabase || !userId) return fallbackRow;

  try {
    const { data: existing, error: fetchErr } = await supabase
      .from("agent_configs")
      .select("id, name, role, model, prompt, avatar_color, is_system, locked, personality")
      .eq("user_id", userId)
      .eq("id", descriptor.id)
      .maybeSingle();

    if (fetchErr) {
      console.warn("[model-minds] lookup failed:", fetchErr.message);
      return fallbackRow;
    }

    if (existing) {
      const existingPersonality =
        existing.personality && typeof existing.personality === "object" && !Array.isArray(existing.personality)
          ? (existing.personality as Record<string, unknown>)
          : {};
      const nameCustomized = existingPersonality.name_customized === true;
      const storedModel = typeof existing.model === "string" ? existing.model.trim() : "";
      const storedName = typeof existing.name === "string" ? existing.name.trim() : descriptor.defaultName;

      const patch: Record<string, unknown> = {};
      if (storedModel !== descriptor.modelId) {
        patch.model = descriptor.modelId;
        if (!nameCustomized && storedName !== descriptor.defaultName) {
          patch.name = descriptor.defaultName;
        }
      }
      if (existingPersonality.model_mind !== true || existingPersonality.model_line !== descriptor.modelLine) {
        patch.personality = {
          ...existingPersonality,
          model_mind: true,
          model_line: descriptor.modelLine,
          name_customized: nameCustomized,
        };
      }

      if (Object.keys(patch).length > 0) {
        await supabase
          .from("agent_configs")
          .update(patch)
          .eq("user_id", userId)
          .eq("id", descriptor.id);
      }

      return {
        id: String(existing.id),
        name: typeof patch.name === "string" ? patch.name : storedName || descriptor.defaultName,
        role: String(existing.role || MODEL_MIND_ROLE),
        model: descriptor.modelId,
        prompt: typeof existing.prompt === "string" ? existing.prompt : "",
        avatar_color: typeof existing.avatar_color === "string" ? existing.avatar_color : descriptor.avatarColor,
        is_system: Boolean(existing.is_system),
        locked: Boolean(existing.locked),
        personality: (patch.personality as Record<string, unknown>) ?? existingPersonality,
      };
    }

    const insertPayload = {
      user_id: userId,
      id: descriptor.id,
      name: descriptor.defaultName,
      role: MODEL_MIND_ROLE,
      avatar_color: descriptor.avatarColor,
      is_system: false,
      locked: false,
      created_by: "user",
      pending: false,
      env: "prod",
      model: descriptor.modelId,
      prompt: "",
      personality: fallbackRow.personality,
      tools: DEFAULT_MODEL_MIND_TOOLS,
      subagents: [],
      voices: [],
    };

    const { data: inserted, error: upsertErr } = await supabase
      .from("agent_configs")
      .upsert(insertPayload, { onConflict: "user_id,id", ignoreDuplicates: true })
      .select("id, name, role, model, prompt, avatar_color, is_system, locked, personality")
      .maybeSingle();

    if (upsertErr) {
      console.warn("[model-minds] upsert failed:", upsertErr.message);
      return fallbackRow;
    }

    if (inserted) {
      return {
        id: String(inserted.id),
        name: String(inserted.name || descriptor.defaultName),
        role: String(inserted.role || MODEL_MIND_ROLE),
        model: String(inserted.model || descriptor.modelId),
        prompt: typeof inserted.prompt === "string" ? inserted.prompt : "",
        avatar_color: String(inserted.avatar_color || descriptor.avatarColor),
        is_system: Boolean(inserted.is_system),
        locked: Boolean(inserted.locked),
        personality: (inserted.personality as Record<string, unknown>) ?? fallbackRow.personality,
      };
    }
  } catch (err) {
    console.warn("[model-minds] ensureModelMindConfig failed:", err);
  }

  return fallbackRow;
}
