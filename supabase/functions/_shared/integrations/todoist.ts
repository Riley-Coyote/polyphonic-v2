/**
 * Todoist Provider Adapter (Wave 2 — Team F, Cap #9).
 *
 * - Read: `listTodoistTasks()` reads today / overdue / upcoming tasks.
 * - Write (Draft Executor ONLY): `executeCreateTodoistTask()` &
 *   `executeCompleteTodoistTask()` run strictly after steward approval.
 */

import type { ExternalVaultDatabase } from "../external-vault/store.ts";
import type { NormalizedTaskItem } from "./linear.ts";
import { fetchWithProviderAuth, resolveProviderAccessToken } from "./oauth-token.ts";

const TODOIST_API_BASE = "https://api.todoist.com/rest/v2";

export type TodoistListResult =
  | { ok: true; tasks: NormalizedTaskItem[] }
  | {
      ok: false;
      code: "not_connected" | "vault_configuration_required" | "needs_reconnect" | "api_error";
      error: string;
    };

export async function listTodoistTasks(opts: {
  db: ExternalVaultDatabase;
  userId: string;
  filter?: string;
  maxResults?: number;
  connectionId?: string | null;
  now?: Date;
  fetchImpl?: typeof fetch;
}): Promise<TodoistListResult> {
  const token = await resolveProviderAccessToken({
    db: opts.db,
    userId: opts.userId,
    provider: "todoist",
    connectionId: opts.connectionId,
    fetchImpl: opts.fetchImpl,
  });

  if (token.status !== "ok") {
    return {
      ok: false,
      code: token.status === "error" ? "api_error" : token.status,
      error: token.message,
    };
  }

  const maxResults = Math.max(1, Math.min(30, Math.round(opts.maxResults ?? 20)));
  const url = new URL(`${TODOIST_API_BASE}/tasks`);
  if (opts.filter && opts.filter.trim()) {
    url.searchParams.set("filter", opts.filter.trim());
  }

  const fetched = await fetchWithProviderAuth({
    token,
    url: url.toString(),
    init: { method: "GET", headers: { Accept: "application/json" } },
    fetchImpl: opts.fetchImpl,
  });
  if ('error' in fetched) {
    return { ok: false, code: "api_error", error: `Todoist request failed: ${fetched.error}` };
  }
  const { response } = fetched;

  if (response.status === 401 || response.status === 403) {
    return {
      ok: false,
      code: "needs_reconnect",
      error: "Todoist access expired or revoked; please reconnect.",
    };
  }
  if (!response.ok) {
    return { ok: false, code: "api_error", error: `Todoist returned HTTP ${response.status}.` };
  }

  const raw = await response.json().catch(() => null);
  const items = (Array.isArray(raw) ? raw : []).slice(0, maxResults) as Array<{
    id?: string;
    content?: string;
    priority?: number;
    due?: { date?: string; string?: string } | null;
    url?: string;
    project_id?: string;
  }>;

  const todayIso = (opts.now ?? new Date()).toISOString().slice(0, 10);
  const tasks: NormalizedTaskItem[] = items.map((item) => {
    const dueDate = item.due?.date ?? null;
    const dueDay = dueDate ? dueDate.slice(0, 10) : null;
    return {
      id: String(item.id ?? ""),
      identifier: null,
      title: (item.content ?? "(Untitled task)").slice(0, 300),
      status: "Open",
      priority: typeof item.priority === "number" ? item.priority : null,
      dueDate,
      overdue: Boolean(dueDay && dueDay < todayIso),
      projectOrTeam: item.project_id ?? null,
      cycle: item.due?.string ?? null,
      url: item.url ?? null,
      source: "todoist",
    };
  });

  return { ok: true, tasks };
}

/**
 * Draft Executor ONLY: creates a Todoist task after steward approval.
 */
export async function executeCreateTodoistTask(opts: {
  db: ExternalVaultDatabase;
  userId: string;
  connectionId?: string | null;
  payload: Record<string, unknown>;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: true; result: Record<string, unknown> } | { ok: false; error: string }> {
  const content = typeof opts.payload.content === "string"
    ? opts.payload.content.trim()
    : typeof opts.payload.title === "string"
      ? opts.payload.title.trim()
      : "";
  if (!content) {
    return { ok: false, error: "Todoist task requires content or title." };
  }

  const token = await resolveProviderAccessToken({
    db: opts.db,
    userId: opts.userId,
    provider: "todoist",
    connectionId: opts.connectionId,
    fetchImpl: opts.fetchImpl,
  });
  if (token.status !== "ok") {
    return { ok: false, error: token.message };
  }

  const taskBody: Record<string, unknown> = {
    content: content.slice(0, 300),
    ...(typeof opts.payload.description === "string" && opts.payload.description.trim()
      ? { description: opts.payload.description.trim().slice(0, 4000) }
      : {}),
    ...(typeof opts.payload.due_string === "string" && opts.payload.due_string.trim()
      ? { due_string: opts.payload.due_string.trim().slice(0, 120) }
      : {}),
    ...(typeof opts.payload.due_date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(opts.payload.due_date.trim())
      ? { due_date: opts.payload.due_date.trim() }
      : {}),
    ...(typeof opts.payload.priority === "number" && Number.isInteger(opts.payload.priority)
      ? { priority: Math.max(1, Math.min(4, opts.payload.priority)) }
      : {}),
    ...(typeof opts.payload.project_id === "string" && opts.payload.project_id.trim()
      ? { project_id: opts.payload.project_id.trim() }
      : {}),
  };

  const fetched = await fetchWithProviderAuth({
    token,
    url: `${TODOIST_API_BASE}/tasks`,
    init: {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(taskBody),
    },
    fetchImpl: opts.fetchImpl,
  });
  if ('error' in fetched) {
    return { ok: false, error: `Todoist create task failed: ${fetched.error}` };
  }
  const { response } = fetched;

  if (!response.ok) {
    return { ok: false, error: `Todoist create task failed (HTTP ${response.status}).` };
  }

  const created = (await response.json().catch(() => ({}))) as {
    id?: string;
    content?: string;
    url?: string;
  };
  return {
    ok: true,
    result: {
      provider: "todoist",
      task_id: created.id ?? null,
      content: created.content ?? content,
      url: created.url ?? null,
    },
  };
}

/**
 * Draft Executor ONLY: completes a Todoist task after steward approval.
 */
export async function executeCompleteTodoistTask(opts: {
  db: ExternalVaultDatabase;
  userId: string;
  connectionId?: string | null;
  payload: Record<string, unknown>;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: true; result: Record<string, unknown> } | { ok: false; error: string }> {
  const taskId = typeof opts.payload.task_id === "string" ? opts.payload.task_id.trim() : "";
  if (!taskId || !/^[A-Za-z0-9_-]{1,64}$/.test(taskId)) {
    return { ok: false, error: "Todoist complete task requires a valid task_id." };
  }

  const token = await resolveProviderAccessToken({
    db: opts.db,
    userId: opts.userId,
    provider: "todoist",
    connectionId: opts.connectionId,
    fetchImpl: opts.fetchImpl,
  });
  if (token.status !== "ok") {
    return { ok: false, error: token.message };
  }

  const fetched = await fetchWithProviderAuth({
    token,
    url: `${TODOIST_API_BASE}/tasks/${encodeURIComponent(taskId)}/close`,
    init: { method: "POST" },
    fetchImpl: opts.fetchImpl,
  });
  if ('error' in fetched) {
    return { ok: false, error: `Todoist complete task failed: ${fetched.error}` };
  }
  const { response } = fetched;

  if (!response.ok) {
    return { ok: false, error: `Todoist complete task failed (HTTP ${response.status}).` };
  }

  return {
    ok: true,
    result: {
      provider: "todoist",
      task_id: taskId,
      completed: true,
    },
  };
}
