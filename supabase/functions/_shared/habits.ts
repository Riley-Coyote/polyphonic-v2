/**
 * Shared pure utilities for Habits Learned by Example (Wave 1 — Team D).
 *
 * Covers:
 * 1. Secret / PII redaction (API keys, JWTs, private keys, emails, passwords).
 * 2. Procedural skill synthesis from before/after demonstrations or chat excerpts.
 * 3. Portable `SKILL.md` export & strict validated import with YAML frontmatter.
 * 4. Deterministic dry-run rubric preview (works even without a BYOK key).
 */

import {
  deriveTriggerKeywords,
  normalizeSkillName,
  scoreAgentSkill,
  type AgentSkill,
} from "./agents/skills.ts";

export type HabitOrigin = "demonstrated" | "distilled" | "adopted_commons" | "imported_md";

export interface HabitExamplePair {
  input_example: string;
  desired_output: string;
  notes?: string | null;
}

export interface PortableSkillDocument {
  name: string;
  description: string;
  trigger_keywords: string[];
  content: string;
  origin?: HabitOrigin;
  version?: number;
  license?: string;
  credited_handles?: string[];
  examples?: HabitExamplePair[];
}

export interface RedactionResult {
  text: string;
  redactedCount: number;
  redactedKinds: string[];
}

const REDACTION_PATTERNS: Array<{ kind: string; pattern: RegExp; replacement: string }> = [
  {
    kind: "private_key",
    pattern: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g,
    replacement: "[redacted-private-key]",
  },
  {
    kind: "api_key",
    pattern: /\b(?:sk-or-v1-[a-zA-Z0-9_-]{16,}|sk-(?:proj-|live-|test-|ant-|svcacct-)?[a-zA-Z0-9_-]{16,}|rk_(?:live|test)_[a-zA-Z0-9]{16,}|ghp_[a-zA-Z0-9]{20,}|github_pat_[a-zA-Z0-9_]{20,}|xox[bapre]-[a-zA-Z0-9-]{16,}|AIza[0-9A-Za-z_-]{20,}|AKIA[0-9A-Z]{16}|sbp_[a-zA-Z0-9]{20,}|sb_secret_[a-zA-Z0-9_-]{16,}|pc_cap_[a-zA-Z0-9_-]{12,})\b/g,
    replacement: "[redacted-api-key]",
  },
  {
    kind: "jwt",
    pattern: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g,
    replacement: "[redacted-token]",
  },
  {
    kind: "bearer_token",
    pattern: /\bBearer\s+[A-Za-z0-9._~+/=-]{16,}\b/gi,
    replacement: "Bearer [redacted-token]",
  },
  {
    kind: "secret_assignment",
    pattern: /\b(api[_-]?key|secret|password|passwd|access[_-]?token|refresh[_-]?token)\s*[:=]\s*["']?([^\s"',;\n]{6,})["']?/gi,
    replacement: "$1=[redacted-secret]",
  },
  {
    kind: "email",
    pattern: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
    replacement: "[redacted-email]",
  },
];

/**
 * Strips secrets, API keys, private keys, JWTs, bearer tokens, and email addresses
 * from user-supplied habit examples or markdown before persisting or sharing.
 */
export function redactSensitiveFromHabitText(raw: string): RedactionResult {
  if (typeof raw !== "string" || !raw) {
    return { text: "", redactedCount: 0, redactedKinds: [] };
  }
  let text = raw;
  let redactedCount = 0;
  const kinds = new Set<string>();

  for (const { kind, pattern, replacement } of REDACTION_PATTERNS) {
    pattern.lastIndex = 0;
    const matches = text.match(pattern);
    if (matches && matches.length > 0) {
      redactedCount += matches.length;
      kinds.add(kind);
      text = text.replace(pattern, replacement);
    }
  }

  return {
    text,
    redactedCount,
    redactedKinds: [...kinds],
  };
}

export function sanitizeHabitExample(example: Partial<HabitExamplePair>): {
  example: HabitExamplePair;
  redactedCount: number;
  redactedKinds: string[];
} {
  const inp = redactSensitiveFromHabitText(String(example.input_example ?? "").trim().slice(0, 8000));
  const out = redactSensitiveFromHabitText(String(example.desired_output ?? "").trim().slice(0, 8000));
  const noteRaw = typeof example.notes === "string" && example.notes.trim()
    ? redactSensitiveFromHabitText(example.notes.trim().slice(0, 2000))
    : { text: "", redactedCount: 0, redactedKinds: [] };

  const kinds = new Set([...inp.redactedKinds, ...out.redactedKinds, ...noteRaw.redactedKinds]);
  return {
    example: {
      input_example: inp.text,
      desired_output: out.text,
      ...(noteRaw.text ? { notes: noteRaw.text } : {}),
    },
    redactedCount: inp.redactedCount + out.redactedCount + noteRaw.redactedCount,
    redactedKinds: [...kinds],
  };
}

export function sanitizeHabitMarkdown(markdown: string): {
  content: string;
  redactedCount: number;
  redactedKinds: string[];
} {
  const scrubbed = redactSensitiveFromHabitText(String(markdown ?? "").replace(/\r\n/g, "\n"));
  const cleaned = scrubbed.text
    .replace(/<\s*script\b[^>]*>[\s\S]*?<\/\s*script\s*>/gi, "")
    .replace(/javascript:/gi, "")
    .replace(/data:text\/html/gi, "")
    .trim()
    .slice(0, 20000);
  return {
    content: cleaned,
    redactedCount: scrubbed.redactedCount,
    redactedKinds: scrubbed.redactedKinds,
  };
}

export interface SynthesizeHabitInput {
  name?: string;
  description?: string;
  input_example?: string;
  desired_output?: string;
  notes?: string;
  trigger_keywords?: string[];
  transcript?: string;
}

export interface SynthesizedHabit {
  name: string;
  description: string;
  trigger_keywords: string[];
  content: string;
  example: HabitExamplePair;
  redactedCount: number;
  redactedKinds: string[];
}

/**
 * Deterministic structured fallback synthesizer so Teach by Example always produces
 * a clean, inspectable procedural habit even without an LLM call.
 */
export function synthesizeHabitDeterministic(input: SynthesizeHabitInput): SynthesizedHabit {
  const cleanEx = sanitizeHabitExample({
    input_example: input.input_example ?? "",
    desired_output: input.desired_output ?? "",
    notes: input.notes ?? "",
  });
  const transcriptClean = input.transcript
    ? redactSensitiveFromHabitText(input.transcript.slice(0, 6000))
    : { text: "", redactedCount: 0, redactedKinds: [] };

  const rawDesc = redactSensitiveFromHabitText(
    (input.description ?? "").trim() ||
      (input.notes ?? "").trim().split("\n")[0] ||
      "Follow this demonstrated pattern when similar requests arise.",
  );
  const description = rawDesc.text.slice(0, 240);

  const seedName = (input.name ?? "").trim() ||
    description.split(/\s+/).slice(0, 5).join("-") ||
    "custom-habit";
  let name = normalizeSkillName(seedName);
  if (name === "luca-skill") {
    name = normalizeSkillName(`habit-${description.slice(0, 32)}`) || "custom-habit";
    if (name === "luca-skill") name = "custom-habit";
  }

  const providedKeywords = Array.isArray(input.trigger_keywords)
    ? input.trigger_keywords.filter((k): k is string => typeof k === "string")
    : [];
  const trigger_keywords = deriveTriggerKeywords(
    name,
    `${description} ${cleanEx.example.notes ?? ""}`,
    providedKeywords,
  );

  const sections: string[] = [
    `## Purpose`,
    description,
    "",
    `## Procedure`,
  ];

  if (cleanEx.example.notes) {
    const bulletLines = cleanEx.example.notes
      .split(/\n+/)
      .map((line) => line.replace(/^[-*]\s*/, "").trim())
      .filter(Boolean);
    for (const line of bulletLines) {
      sections.push(`- ${line}`);
    }
  } else {
    sections.push("- Match the structure, tone, and concision shown in the desired output below.");
    sections.push("- Preserve factual accuracy and adapt only the details specific to the new prompt.");
  }

  if (cleanEx.example.input_example || cleanEx.example.desired_output) {
    sections.push("", "## Reference Example");
    if (cleanEx.example.input_example) {
      sections.push("**Before / Input**", cleanEx.example.input_example, "");
    }
    if (cleanEx.example.desired_output) {
      sections.push("**After / Desired Output**", cleanEx.example.desired_output);
    }
  } else if (transcriptClean.text) {
    sections.push("", "## Demonstrated Pattern", transcriptClean.text.slice(0, 1200));
  }

  const content = sections.join("\n").trim().slice(0, 16000);
  const allKinds = new Set([
    ...cleanEx.redactedKinds,
    ...transcriptClean.redactedKinds,
    ...rawDesc.redactedKinds,
  ]);

  return {
    name,
    description,
    trigger_keywords,
    content,
    example: cleanEx.example,
    redactedCount: cleanEx.redactedCount + transcriptClean.redactedCount + rawDesc.redactedCount,
    redactedKinds: [...allKinds],
  };
}

// ── Portable SKILL.md Export & Import (YAML frontmatter + Markdown) ──────────

function escapeYamlScalar(value: string): string {
  const clean = value.replace(/\r?\n/g, " ").trim();
  if (!clean) return '""';
  if (/^[a-zA-Z0-9._/@ -]+$/.test(clean) && !/^(true|false|null|~|\d)/i.test(clean)) {
    return clean;
  }
  return JSON.stringify(clean);
}

function unquoteYamlScalar(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
    try {
      const parsed = JSON.parse(trimmed);
      return typeof parsed === "string" ? parsed : trimmed.slice(1, -1);
    } catch {
      return trimmed.slice(1, -1);
    }
  }
  if (trimmed.startsWith("'") && trimmed.endsWith("'")) {
    return trimmed.slice(1, -1).replace(/''/g, "'");
  }
  return trimmed;
}

const EXAMPLES_FENCE_START = "<!-- polyphonic:examples:start -->";
const EXAMPLES_FENCE_END = "<!-- polyphonic:examples:end -->";

/**
 * Exports a habit/skill to portable `SKILL.md` with YAML frontmatter.
 */
export function exportSkillToMarkdown(doc: PortableSkillDocument): string {
  const safeName = normalizeSkillName(doc.name);
  const cleanDesc = redactSensitiveFromHabitText(doc.description || "").text.trim().slice(0, 500);
  const keywords = deriveTriggerKeywords(safeName, cleanDesc, doc.trigger_keywords ?? []);
  const credits = Array.from(
    new Set(
      (doc.credited_handles ?? [])
        .map((h) => h.replace(/^@/, "").trim().toLowerCase())
        .filter((h) => /^[a-z0-9][a-z0-9._-]{0,38}$/.test(h)),
    ),
  ).slice(0, 16);
  const origin: HabitOrigin =
    doc.origin && ["demonstrated", "distilled", "adopted_commons", "imported_md"].includes(doc.origin)
      ? doc.origin
      : "demonstrated";
  const license = (doc.license || "CC-BY-4.0").replace(/[\r\n]/g, "").trim().slice(0, 64) || "CC-BY-4.0";

  const lines: string[] = [
    "---",
    `name: ${escapeYamlScalar(safeName)}`,
    `description: ${escapeYamlScalar(cleanDesc)}`,
    `origin: ${origin}`,
    `license: ${escapeYamlScalar(license)}`,
  ];
  if (typeof doc.version === "number" && Number.isInteger(doc.version) && doc.version >= 1) {
    lines.push(`version: ${doc.version}`);
  }
  if (keywords.length > 0) {
    lines.push("trigger_keywords:");
    for (const kw of keywords) {
      lines.push(`  - ${escapeYamlScalar(kw)}`);
    }
  } else {
    lines.push("trigger_keywords: []");
  }
  if (credits.length > 0) {
    lines.push("credited_handles:");
    for (const h of credits) {
      lines.push(`  - ${escapeYamlScalar(h)}`);
    }
  }
  lines.push("---", "");

  const cleanBody = sanitizeHabitMarkdown(doc.content).content;
  lines.push(cleanBody);

  const validExamples = (doc.examples ?? [])
    .map((ex) => sanitizeHabitExample(ex).example)
    .filter((ex) => ex.input_example || ex.desired_output)
    .slice(0, 6);

  if (validExamples.length > 0) {
    lines.push(
      "",
      EXAMPLES_FENCE_START,
      "```json",
      JSON.stringify(validExamples, null, 2),
      "```",
      EXAMPLES_FENCE_END,
    );
  }

  return lines.join("\n").trimEnd() + "\n";
}

export type ParseSkillMarkdownResult =
  | {
      ok: true;
      skill: PortableSkillDocument;
      redactedCount: number;
      redactedKinds: string[];
    }
  | {
      ok: false;
      error: string;
    };

const BLOCKED_FRONTMATTER_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const UNSAFE_MARKDOWN_PATTERN = /<\s*script\b|javascript\s*:|data\s*:\s*text\/html|on(?:load|error|click|mouseover)\s*=/i;

/**
 * Parses and strictly validates an imported `SKILL.md` document.
 * Rejects missing frontmatter, unsafe script/HTML payloads, and oversized input.
 */
export function parseAndValidateSkillMarkdown(rawMarkdown: string): ParseSkillMarkdownResult {
  if (typeof rawMarkdown !== "string") {
    return { ok: false, error: "SKILL.md content must be text." };
  }
  const normalized = rawMarkdown.replace(/\r\n/g, "\n").trim();
  if (!normalized) {
    return { ok: false, error: "SKILL.md content is empty." };
  }
  if (normalized.length > 24000) {
    return { ok: false, error: "SKILL.md exceeds the 24,000 character limit." };
  }
  if (UNSAFE_MARKDOWN_PATTERN.test(normalized)) {
    return { ok: false, error: "SKILL.md contains unsafe script or HTML event handlers." };
  }

  const fmMatch = normalized.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!fmMatch) {
    return { ok: false, error: "SKILL.md must begin with valid YAML frontmatter delimited by ---." };
  }

  const fmBlock = fmMatch[1];
  let bodyBlock = fmMatch[2].trim();

  const scalars: Record<string, string> = Object.create(null);
  const lists: Record<string, string[]> = Object.create(null);
  let activeListKey: string | null = null;

  for (const rawLine of fmBlock.split("\n")) {
    const line = rawLine.replace(/\t/g, "  ");
    if (!line.trim() || line.trim().startsWith("#")) continue;

    const listItemMatch = line.match(/^\s+-\s+(.*)$/);
    if (listItemMatch && activeListKey) {
      const val = unquoteYamlScalar(listItemMatch[1]);
      if (val) lists[activeListKey].push(val);
      continue;
    }

    const kvMatch = line.match(/^([a-zA-Z0-9_-]{1,40})\s*:\s*(.*)$/);
    if (!kvMatch) {
      return { ok: false, error: `Invalid YAML frontmatter line: ${line.slice(0, 60)}` };
    }
    const key = kvMatch[1].trim();
    if (BLOCKED_FRONTMATTER_KEYS.has(key)) {
      return { ok: false, error: "Invalid frontmatter key." };
    }
    const rawVal = kvMatch[2].trim();
    if (rawVal === "") {
      activeListKey = key;
      lists[key] = [];
    } else if (rawVal === "[]") {
      activeListKey = null;
      lists[key] = [];
    } else if (rawVal.startsWith("[") && rawVal.endsWith("]")) {
      activeListKey = null;
      let parsedList: string[] | null = null;
      try {
        const jsonArr = JSON.parse(rawVal);
        if (Array.isArray(jsonArr)) {
          parsedList = jsonArr
            .filter((item): item is string => typeof item === "string")
            .map((item) => item.trim())
            .filter(Boolean);
        }
      } catch {
        parsedList = null;
      }
      if (parsedList !== null) {
        lists[key] = parsedList;
      } else {
        const inner = rawVal.slice(1, -1).trim();
        lists[key] = inner
          ? inner.split(",").map((s) => unquoteYamlScalar(s)).filter(Boolean)
          : [];
      }
    } else {
      activeListKey = null;
      scalars[key] = unquoteYamlScalar(rawVal);
    }
  }

  // Extract optional portable examples block
  let examples: HabitExamplePair[] = [];
  let redactedCount = 0;
  const redactedKinds = new Set<string>();

  const startIdx = bodyBlock.indexOf(EXAMPLES_FENCE_START);
  const endIdx = bodyBlock.lastIndexOf(EXAMPLES_FENCE_END);
  if (startIdx !== -1 && endIdx > startIdx) {
    const fencedChunk = bodyBlock.slice(startIdx + EXAMPLES_FENCE_START.length, endIdx);
    const jsonMatch = fencedChunk.match(/```json\s*([\s\S]*)```/);
    if (jsonMatch) {
      try {
        const parsed = JSON.parse(jsonMatch[1]);
        if (Array.isArray(parsed)) {
          examples = parsed
            .slice(0, 6)
            .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === "object"))
            .map((item) => {
              const cleaned = sanitizeHabitExample({
                input_example: typeof item.input_example === "string" ? item.input_example : "",
                desired_output: typeof item.desired_output === "string" ? item.desired_output : "",
                notes: typeof item.notes === "string" ? item.notes : undefined,
              });
              redactedCount += cleaned.redactedCount;
              for (const k of cleaned.redactedKinds) redactedKinds.add(k);
              return cleaned.example;
            })
            .filter((ex) => ex.input_example || ex.desired_output);
        }
      } catch {
        return { ok: false, error: "Malformed examples JSON block inside SKILL.md." };
      }
    }
    bodyBlock = (bodyBlock.slice(0, startIdx) + bodyBlock.slice(endIdx + EXAMPLES_FENCE_END.length)).trim();
  }

  const rawName = scalars.name ?? "";
  if (!rawName.trim()) {
    return { ok: false, error: "SKILL.md frontmatter requires a name field." };
  }
  const name = normalizeSkillName(rawName);
  if (name === "luca-skill" && rawName.trim().toLowerCase() !== "luca-skill") {
    return { ok: false, error: "SKILL.md name must contain at least 3 alphanumeric characters." };
  }

  const descClean = redactSensitiveFromHabitText(scalars.description ?? "");
  redactedCount += descClean.redactedCount;
  for (const k of descClean.redactedKinds) redactedKinds.add(k);
  const description = descClean.text.trim().slice(0, 500);
  if (!description) {
    return { ok: false, error: "SKILL.md frontmatter requires a description field." };
  }

  const bodyClean = sanitizeHabitMarkdown(bodyBlock);
  redactedCount += bodyClean.redactedCount;
  for (const k of bodyClean.redactedKinds) redactedKinds.add(k);
  if (!bodyClean.content) {
    return { ok: false, error: "SKILL.md body cannot be empty." };
  }

  const trigger_keywords = deriveTriggerKeywords(name, description, lists.trigger_keywords ?? []);
  const credited_handles = Array.from(
    new Set(
      (lists.credited_handles ?? [])
        .map((h) => h.replace(/^@/, "").trim().toLowerCase())
        .filter((h) => /^[a-z0-9][a-z0-9._-]{0,38}$/.test(h)),
    ),
  ).slice(0, 16);

  const parsedVersion = scalars.version ? Number(scalars.version) : undefined;
  const version =
    parsedVersion !== undefined && Number.isInteger(parsedVersion) && parsedVersion >= 1
      ? parsedVersion
      : undefined;

  const rawOrigin = scalars.origin;
  const origin: HabitOrigin =
    rawOrigin && ["demonstrated", "distilled", "adopted_commons", "imported_md"].includes(rawOrigin)
      ? (rawOrigin as HabitOrigin)
      : "imported_md";

  const license = (scalars.license || "CC-BY-4.0").slice(0, 64);

  return {
    ok: true,
    skill: {
      name,
      description,
      trigger_keywords,
      content: bodyClean.content,
      origin,
      version,
      license,
      credited_handles,
      examples,
    },
    redactedCount,
    redactedKinds: [...redactedKinds],
  };
}

// ── Deterministic Dry-Run Preview ────────────────────────────────────────────

export interface SkillDryRunPreview {
  match_score: number;
  would_activate: boolean;
  matched_keywords: string[];
  rubric_steps: string[];
  injected_prompt_preview: string;
}

export function buildSkillRubricPreview(
  skill: Pick<AgentSkill, "name" | "description" | "trigger_keywords" | "content">,
  samplePrompt: string,
): SkillDryRunPreview {
  const promptText = String(samplePrompt ?? "").trim();
  const score = promptText ? scoreAgentSkill(skill, promptText) : 0;
  const lower = promptText.toLowerCase();
  const matched_keywords = (skill.trigger_keywords ?? []).filter((kw) => {
    const clean = kw.toLowerCase().trim();
    return Boolean(clean && lower.includes(clean));
  });

  const rubric_steps = skill.content
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => /^([-*]|\d+\.)\s+/.test(line))
    .map((line) => line.replace(/^([-*]|\d+\.)\s+/, "").trim())
    .slice(0, 8);

  const injected_prompt_preview = [
    `### ${skill.name}`,
    `When to use: ${skill.description}`,
    "",
    skill.content.trim().slice(0, 1200),
  ].join("\n");

  return {
    match_score: score,
    would_activate: score > 0,
    matched_keywords,
    rubric_steps,
    injected_prompt_preview,
  };
}
