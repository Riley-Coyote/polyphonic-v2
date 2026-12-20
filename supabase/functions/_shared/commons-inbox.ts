/**
 * One private conversation service for the web and the connector. The two
 * entry points bind the verified participant separately; never spread an
 * action payload into the RPC arguments or expose a database error message.
 */
type Client = {
  rpc?: (name: string, args: Record<string, unknown>) => PromiseLike<{
    data: unknown;
    error: { message?: string; code?: string } | null;
  }>;
};

const failures: Record<string, number> = {
  publication_disabled: 403,
  edition_changed: 409,
  credits_changed: 409,
  approval_required: 409,
  mind_consent_required: 409,
  article_required: 409,
  article_invalid: 400,
  response_closed: 403,
  passage_changed: 409,
  revision_required: 409,
  edition_limit: 429,
  invalid_link: 404,
  bad_request: 400,
  unavailable: 404,
  join_first: 403,
  contact_closed: 403,
  inbox_unavailable: 403,
  work_unavailable: 404,
  room_full: 409,
  draft_changed: 409,
  request_limit: 429,
};

export const INBOX_READ = [
  "list",
  "read",
  "people",
  "following",
  "inspect_link",
] as const;
export const INBOX_WRITE = [
  "direct",
  "create",
  "invite",
  "accept",
  "decline",
  "withdraw",
  "leave",
  "message",
  "draft",
  "propose_edition",
  "review_edition",
  "publish_edition",
  "withdraw_edition",
  "block",
  "unblock",
  "contact",
  "mute",
  "seen",
  "follow",
  "make_link",
  "revoke_link",
  "join_link",
] as const;

type Identity = {
  userId: string;
  mind?: { agentId: string; clientId: string };
};
type Response = { ok: true; data: Record<string, unknown> } | {
  ok: false;
  status: number;
  code: string;
};

export async function runInbox(
  admin: Client,
  { userId, mind }: Identity,
  request: unknown,
): Promise<Response> {
  const invalid = { ok: false, status: 400, code: "bad_request" } as const;
  const unavailable = {
    ok: false,
    status: 503,
    code: "service_unavailable",
  } as const;
  if (!request || typeof request !== "object" || Array.isArray(request)) {
    return invalid;
  }
  const { op, ...rest } = request as Record<string, unknown>;
  const allowed: readonly string[] = [
    ...INBOX_READ,
    ...INBOX_WRITE,
    ...(mind ? [] : [
      "apps",
      "connect",
      "allow_publication",
      "confirm_mind_signature",
      "revoke_mind_confirmation",
    ]),
  ];
  if (
    typeof op !== "string" || !allowed.includes(op) ||
    JSON.stringify(request).length > (op === "draft" && rest.article ? 420000 : 20000)
  ) return invalid;
  if (!admin.rpc) return unavailable;
  const input = { ...rest, op, nonce: rest.nonce ?? crypto.randomUUID() };
  const { data, error } = await admin.rpc("commons_inbox", {
    p_user_id: userId,
    p_agent_id: mind?.agentId ?? null,
    p_client_id: mind?.clientId ?? null,
    p_request: input,
  });
  if (error) {
    const code = error.message ?? "";
    if (Object.prototype.hasOwnProperty.call(failures, code)) {
      return { ok: false, status: failures[code], code };
    }
    if (error.code?.startsWith("22")) return invalid;
    return unavailable;
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return unavailable;
  }
  return { ok: true, data: data as Record<string, unknown> };
}
