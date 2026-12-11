export interface ExtractedCitation {
  url: string;
  title?: string;
  snippet?: string;
}

export interface ExtractedObserver {
  agentId: string;
  contribution: string;
}

function safeParseObject(value: unknown): Record<string, unknown> | null {
  let current: unknown = value;
  if (typeof current === "string") {
    try {
      current = JSON.parse(current);
    } catch {
      return null;
    }
  }
  if (!current || typeof current !== "object" || Array.isArray(current)) {
    return null;
  }
  const record = current as Record<string, unknown>;
  if (
    record.ok === true &&
    record.result &&
    typeof record.result === "object" &&
    !Array.isArray(record.result)
  ) {
    return record.result as Record<string, unknown>;
  }
  return record;
}

function indexToolCalls(toolMessages: unknown[]): Map<string, { name: string; args: Record<string, unknown> }> {
  const map = new Map<string, { name: string; args: Record<string, unknown> }>();
  for (const raw of toolMessages) {
    const msg = raw as {
      role?: unknown;
      tool_calls?: Array<{ id?: unknown; function?: { name?: unknown; arguments?: unknown } }>;
    };
    if (msg?.role !== "assistant" || !Array.isArray(msg.tool_calls)) continue;
    for (const tc of msg.tool_calls) {
      if (typeof tc?.id !== "string" || typeof tc?.function?.name !== "string") continue;
      const args = safeParseObject(tc.function.arguments) ?? {};
      map.set(tc.id, { name: tc.function.name, args });
    }
  }
  return map;
}

/**
 * Pull web_search / read_url citations out of OpenAI-shaped tool messages so
 * the frontend can render them in the citations card across both the
 * multi-step agent loop and legacy single-model planner path.
 */
export function extractCitationsFromToolMessages(
  toolMessages: unknown[],
): { citations: ExtractedCitation[]; query?: string } {
  const citations: ExtractedCitation[] = [];
  let query: string | undefined;
  if (!Array.isArray(toolMessages) || toolMessages.length === 0) return { citations };

  const toolCallById = indexToolCalls(toolMessages);

  for (const raw of toolMessages) {
    const msg = raw as {
      role?: unknown;
      name?: unknown;
      tool?: unknown;
      tool_call_id?: unknown;
      content?: unknown;
      output?: unknown;
    };
    const meta = typeof msg?.tool_call_id === "string" ? toolCallById.get(msg.tool_call_id) : undefined;
    const toolName =
      meta?.name ??
      (typeof msg?.name === "string" ? msg.name : undefined) ??
      (typeof msg?.tool === "string" ? msg.tool : undefined);
    if (toolName !== "web_search" && toolName !== "read_url") continue;

    if (toolName === "web_search" && typeof meta?.args?.query === "string") {
      query = meta.args.query;
    }

    const parsed = safeParseObject(msg.role === "tool" ? msg.content : (msg.output ?? msg.content));
    if (!parsed) continue;
    if (toolName === "web_search" && !query && typeof parsed.query === "string") {
      query = parsed.query;
    }

    const items = Array.isArray(parsed.citations)
      ? parsed.citations
      : Array.isArray(parsed.sources)
        ? parsed.sources
        : Array.isArray(parsed.results)
          ? parsed.results
          : [];
    for (const item of items) {
      const url = typeof item === "string"
        ? item
        : (typeof (item as Record<string, unknown>)?.url === "string"
            ? (item as Record<string, unknown>).url as string
            : typeof (item as Record<string, unknown>)?.link === "string"
              ? (item as Record<string, unknown>).link as string
              : "");
      if (!/^https?:\/\//.test(url)) continue;
      const obj = typeof item === "object" && item ? (item as Record<string, unknown>) : null;
      citations.push({
        url,
        title: typeof obj?.title === "string" ? obj.title : typeof obj?.name === "string" ? obj.name : undefined,
        snippet: typeof obj?.snippet === "string"
          ? obj.snippet
          : typeof obj?.description === "string"
            ? obj.description
            : typeof obj?.text === "string"
              ? obj.text
              : undefined,
      });
    }
  }

  const seen = new Set<string>();
  const dedup = citations.filter((c) => {
    if (seen.has(c.url)) return false;
    seen.add(c.url);
    return true;
  });
  return { citations: dedup, query };
}

/**
 * Extract agent consultation responses (e.g. consult_anima) and council drafts
 * so consulted minds receive their observer write-back regardless of whether
 * tool messages use OpenAI `{ role: "tool", content }` shape or legacy
 * `{ tool, output }` shape.
 */
export function extractObserversFromToolMessages(opts: {
  primaryAgentId: string;
  councilDrafts?: Array<{ character: string; content: string }>;
  toolMessages?: unknown[];
}): ExtractedObserver[] {
  const observers = new Map<string, string>();

  if (opts.councilDrafts?.length) {
    for (const draft of opts.councilDrafts) {
      if (draft.character !== opts.primaryAgentId && draft.content) {
        observers.set(draft.character, draft.content);
      }
    }
  }

  if (Array.isArray(opts.toolMessages) && opts.toolMessages.length > 0) {
    const toolCallById = indexToolCalls(opts.toolMessages);
    for (const raw of opts.toolMessages) {
      const msg = raw as {
        role?: unknown;
        name?: unknown;
        tool?: unknown;
        tool_call_id?: unknown;
        content?: unknown;
        output?: unknown;
      };
      const meta = typeof msg?.tool_call_id === "string" ? toolCallById.get(msg.tool_call_id) : undefined;
      const toolName =
        meta?.name ??
        (typeof msg?.name === "string" ? msg.name : undefined) ??
        (typeof msg?.tool === "string" ? msg.tool : undefined);
      if (typeof toolName !== "string" || !toolName.startsWith("consult_")) continue;

      const payload = safeParseObject(msg.role === "tool" ? msg.content : (msg.output ?? msg.content));
      if (!payload || payload.ok === false) continue;

      const consultedAgent =
        typeof payload.to_agent === "string" && payload.to_agent.trim()
          ? payload.to_agent.trim()
          : toolName.replace(/^consult_/, "");
      const response = typeof payload.response === "string" ? payload.response : "";
      if (consultedAgent && consultedAgent !== opts.primaryAgentId && response) {
        // Prefer an existing council draft when present (richer context).
        if (!observers.has(consultedAgent)) {
          observers.set(consultedAgent, response);
        }
      }
    }
  }

  return [...observers.entries()].map(([agentId, contribution]) => ({ agentId, contribution }));
}
