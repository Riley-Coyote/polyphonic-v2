/**
 * Linear Provider Adapter (Wave 2 — Team F, Cap #9).
 *
 * - Read: `listLinearAssignedIssues()` reads assigned open issues & active cycles.
 * - Write (Draft Executor ONLY): `executeCreateLinearIssue()` &
 *   `executeCreateLinearComment()` run strictly after steward approval.
 */

import type { ExternalVaultDatabase } from "../external-vault/store.ts";
import { fetchWithProviderAuth, resolveProviderAccessToken } from "./oauth-token.ts";

const LINEAR_GRAPHQL_URL = "https://api.linear.app/graphql";

export interface NormalizedTaskItem {
  id: string;
  identifier?: string | null;
  title: string;
  status: string;
  priority: number | null;
  dueDate: string | null;
  overdue: boolean;
  projectOrTeam: string | null;
  cycle: string | null;
  url: string | null;
  source: "linear" | "todoist";
}

export type LinearIssuesResult =
  | { ok: true; tasks: NormalizedTaskItem[] }
  | {
      ok: false;
      code: "not_connected" | "vault_configuration_required" | "needs_reconnect" | "api_error";
      error: string;
    };

async function linearGraphQL<T>(opts: {
  token: Extract<Awaited<ReturnType<typeof resolveProviderAccessToken>>, { status: "ok" }>;
  query: string;
  variables?: Record<string, unknown>;
  fetchImpl?: typeof fetch;
}): Promise<
  | { ok: true; data: T }
  | { ok: false; status: number; error: string }
> {
  const fetched = await fetchWithProviderAuth({
    token: opts.token,
    url: LINEAR_GRAPHQL_URL,
    init: {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({ query: opts.query, variables: opts.variables ?? {} }),
    },
    fetchImpl: opts.fetchImpl,
  });
  if ('error' in fetched) {
    return { ok: false, status: 503, error: `Linear request failed: ${fetched.error}` };
  }
  const { response } = fetched;

  if (!response.ok) {
    return { ok: false, status: response.status, error: `Linear API returned HTTP ${response.status}.` };
  }

  const parsed = (await response.json().catch(() => null)) as {
    data?: T;
    errors?: Array<{ message?: string }>;
  } | null;

  if (!parsed || (Array.isArray(parsed.errors) && parsed.errors.length > 0 && !parsed.data)) {
    const msg = parsed?.errors?.[0]?.message ?? "Linear GraphQL request failed";
    return { ok: false, status: 400, error: msg };
  }

  return { ok: true, data: parsed.data as T };
}

export async function listLinearAssignedIssues(opts: {
  db: ExternalVaultDatabase;
  userId: string;
  maxResults?: number;
  connectionId?: string | null;
  now?: Date;
  fetchImpl?: typeof fetch;
}): Promise<LinearIssuesResult> {
  const token = await resolveProviderAccessToken({
    db: opts.db,
    userId: opts.userId,
    provider: "linear",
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

  const first = Math.max(1, Math.min(30, Math.round(opts.maxResults ?? 20)));
  const gql = await linearGraphQL<{
    viewer?: {
      assignedIssues?: {
        nodes?: Array<{
          id: string;
          identifier?: string;
          title?: string;
          priority?: number;
          dueDate?: string | null;
          url?: string | null;
          state?: { name?: string; type?: string } | null;
          team?: { id?: string; name?: string; key?: string } | null;
          cycle?: { name?: string; number?: number; endsAt?: string } | null;
        }>;
      };
    };
  }>({
    token,
    query: `
      query AssignedOpenIssues($first: Int!) {
        viewer {
          assignedIssues(
            first: $first
            filter: { state: { type: { nin: ["completed", "canceled"] } } }
          ) {
            nodes {
              id
              identifier
              title
              priority
              dueDate
              url
              state { name type }
              team { id name key }
              cycle { name number endsAt }
            }
          }
        }
      }
    `,
    variables: { first },
    fetchImpl: opts.fetchImpl,
  });

  if ('error' in gql) {
    return {
      ok: false,
      code: gql.status === 401 || gql.status === 403 ? "needs_reconnect" : "api_error",
      error: gql.error,
    };
  }

  const todayIso = (opts.now ?? new Date()).toISOString().slice(0, 10);
  const nodes = gql.data?.viewer?.assignedIssues?.nodes ?? [];
  const tasks: NormalizedTaskItem[] = nodes.map((n) => {
    const due = typeof n.dueDate === "string" && n.dueDate ? n.dueDate : null;
    return {
      id: n.id,
      identifier: n.identifier ?? null,
      title: (n.title ?? "(Untitled issue)").slice(0, 300),
      status: n.state?.name ?? "Open",
      priority: typeof n.priority === "number" ? n.priority : null,
      dueDate: due,
      overdue: Boolean(due && due < todayIso),
      projectOrTeam: n.team?.name ?? n.team?.key ?? null,
      cycle: n.cycle?.name ?? (n.cycle?.number ? `Cycle ${n.cycle.number}` : null),
      url: n.url ?? null,
      source: "linear",
    };
  });

  return { ok: true, tasks };
}

/**
 * Draft Executor ONLY: creates a Linear issue after steward approval.
 */
export async function executeCreateLinearIssue(opts: {
  db: ExternalVaultDatabase;
  userId: string;
  connectionId?: string | null;
  payload: Record<string, unknown>;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: true; result: Record<string, unknown> } | { ok: false; error: string }> {
  const title = typeof opts.payload.title === "string" ? opts.payload.title.trim() : "";
  if (!title) {
    return { ok: false, error: "Linear issue requires a non-empty title." };
  }

  const token = await resolveProviderAccessToken({
    db: opts.db,
    userId: opts.userId,
    provider: "linear",
    connectionId: opts.connectionId,
    fetchImpl: opts.fetchImpl,
  });
  if (token.status !== "ok") {
    return { ok: false, error: token.message };
  }

  let teamId = typeof opts.payload.team_id === "string" && opts.payload.team_id.trim()
    ? opts.payload.team_id.trim()
    : "";

  if (!teamId) {
    const teamsRes = await linearGraphQL<{
      viewer?: { teams?: { nodes?: Array<{ id?: string }> } };
    }>({
      token,
      query: `query ViewerTeams { viewer { teams(first: 1) { nodes { id } } } }`,
      fetchImpl: opts.fetchImpl,
    });
    if (teamsRes.ok) {
      teamId = teamsRes.data?.viewer?.teams?.nodes?.[0]?.id ?? "";
    }
  }

  if (!teamId) {
    return { ok: false, error: "Could not resolve a Linear team_id for issue creation." };
  }

  const input: Record<string, unknown> = {
    teamId,
    title: title.slice(0, 240),
    ...(typeof opts.payload.description === "string" && opts.payload.description.trim()
      ? { description: opts.payload.description.trim().slice(0, 8000) }
      : {}),
    ...(typeof opts.payload.priority === "number" && Number.isInteger(opts.payload.priority)
      ? { priority: Math.max(0, Math.min(4, opts.payload.priority)) }
      : {}),
    ...(typeof opts.payload.due_date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(opts.payload.due_date.trim())
      ? { dueDate: opts.payload.due_date.trim() }
      : {}),
  };

  const created = await linearGraphQL<{
    issueCreate?: {
      success?: boolean;
      issue?: { id?: string; identifier?: string; url?: string; title?: string };
    };
  }>({
    token,
    query: `
      mutation IssueCreate($input: IssueCreateInput!) {
        issueCreate(input: $input) {
          success
          issue { id identifier url title }
        }
      }
    `,
    variables: { input },
    fetchImpl: opts.fetchImpl,
  });

  if (!created.ok || !created.data?.issueCreate?.success) {
    return {
      ok: false,
      error: 'error' in created ? created.error : "Linear rejected issue creation.",
    };
  }

  return {
    ok: true,
    result: {
      provider: "linear",
      issue_id: created.data.issueCreate.issue?.id ?? null,
      identifier: created.data.issueCreate.issue?.identifier ?? null,
      url: created.data.issueCreate.issue?.url ?? null,
      title: created.data.issueCreate.issue?.title ?? title,
    },
  };
}

/**
 * Draft Executor ONLY: creates a comment on an existing Linear issue after steward approval.
 */
export async function executeCreateLinearComment(opts: {
  db: ExternalVaultDatabase;
  userId: string;
  connectionId?: string | null;
  payload: Record<string, unknown>;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: true; result: Record<string, unknown> } | { ok: false; error: string }> {
  const issueId = typeof opts.payload.issue_id === "string" ? opts.payload.issue_id.trim() : "";
  const body = typeof opts.payload.body === "string" ? opts.payload.body.trim() : "";
  if (!issueId || !body) {
    return { ok: false, error: "Linear comment requires issue_id and body." };
  }

  const token = await resolveProviderAccessToken({
    db: opts.db,
    userId: opts.userId,
    provider: "linear",
    connectionId: opts.connectionId,
    fetchImpl: opts.fetchImpl,
  });
  if (token.status !== "ok") {
    return { ok: false, error: token.message };
  }

  const created = await linearGraphQL<{
    commentCreate?: {
      success?: boolean;
      comment?: { id?: string; url?: string };
    };
  }>({
    token,
    query: `
      mutation CommentCreate($input: CommentCreateInput!) {
        commentCreate(input: $input) {
          success
          comment { id url }
        }
      }
    `,
    variables: {
      input: {
        issueId,
        body: body.slice(0, 8000),
      },
    },
    fetchImpl: opts.fetchImpl,
  });

  if (!created.ok || !created.data?.commentCreate?.success) {
    return {
      ok: false,
      error: 'error' in created ? created.error : "Linear rejected comment creation.",
    };
  }

  return {
    ok: true,
    result: {
      provider: "linear",
      comment_id: created.data.commentCreate.comment?.id ?? null,
      url: created.data.commentCreate.comment?.url ?? null,
      issue_id: issueId,
    },
  };
}
