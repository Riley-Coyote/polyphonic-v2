/**
 * Extracts structured inline Mind Mail cards from chat tool execution messages
 * (`read_mind_mail` and `draft_mind_email`) so assistant messages can render
 * interactive Apple-Mail-grade email previews and approval cards inline in chat.
 */

export interface InlineMindMailPreviewItem {
  id: string;
  thread_id: string;
  direction: "inbound" | "outbound";
  status: string;
  from: string;
  from_name?: string | null;
  to: string[];
  subject: string;
  snippet: string;
  text_body: string;
  created_at: string;
  auth_verified?: boolean;
  matched_trust_level?: string | null;
  attachments_count?: number;
  is_forwarded_capture?: boolean;
}

export interface InlineMindMailReadCard {
  kind: "mail_read";
  mailbox: string;
  mailbox_id?: string | null;
  mailbox_display_name?: string | null;
  agent_id?: string | null;
  messages: InlineMindMailPreviewItem[];
}

export interface InlineMindMailDraftCard {
  kind: "mail_draft";
  message_id: string;
  mail_thread_id: string;
  mailbox_id?: string | null;
  external_draft_id?: string | null;
  approved_version_hash: string;
  from: string;
  from_name?: string | null;
  to: string[];
  subject: string;
  text_body: string;
  agent_id?: string | null;
  taint_downgraded?: boolean;
}

export type InlineMindMailCard = InlineMindMailReadCard | InlineMindMailDraftCard;

function stripUntrustedWrapper(raw: string): string {
  const trimmed = raw.trim();
  const match = trimmed.match(/^<untrusted_external\b[^>]*>([\s\S]*?)<\/untrusted_external>$/i);
  return match ? match[1].trim() : trimmed;
}

function cleanSnippet(raw: string, maxLen = 220): string {
  return stripUntrustedWrapper(raw).replace(/\s+/g, " ").trim().slice(0, maxLen);
}

export function extractMindMailCardsFromToolMessages(
  toolMessages: unknown[],
): InlineMindMailCard[] {
  if (!Array.isArray(toolMessages) || toolMessages.length === 0) return [];

  const toolNameByCallId = new Map<string, string>();
  for (const msg of toolMessages) {
    const m = msg as {
      role?: string;
      tool_calls?: Array<{ id?: string; function?: { name?: string } }>;
    };
    if (m?.role === "assistant" && Array.isArray(m.tool_calls)) {
      for (const tc of m.tool_calls) {
        if (typeof tc?.id === "string" && typeof tc?.function?.name === "string") {
          toolNameByCallId.set(tc.id, tc.function.name);
        }
      }
    }
  }

  const cards: InlineMindMailCard[] = [];
  const seenDraftIds = new Set<string>();

  for (const msg of toolMessages) {
    const m = msg as { role?: string; name?: string; tool_call_id?: string; content?: unknown };
    if (m?.role !== "tool") continue;
    const name =
      (typeof m.tool_call_id === "string" ? toolNameByCallId.get(m.tool_call_id) : undefined) ||
      (typeof m.name === "string" ? m.name : undefined);
    if (
      name !== "read_mind_mail" &&
      name !== "mind_mail_read" &&
      name !== "draft_mind_email" &&
      name !== "mind_mail_draft"
    ) {
      continue;
    }

    let parsed: Record<string, unknown> | null = null;
    try {
      const raw = typeof m.content === "string" ? JSON.parse(m.content) : m.content;
      if (raw && typeof raw === "object" && !Array.isArray(raw)) {
        parsed = raw as Record<string, unknown>;
      }
    } catch {
      continue;
    }
    if (!parsed || parsed.ok !== true) continue;

    if (name === "read_mind_mail" || name === "mind_mail_read") {
      const rawMsgs = Array.isArray(parsed.messages) ? parsed.messages : [];
      const items: InlineMindMailPreviewItem[] = [];
      for (const entry of rawMsgs.slice(0, 6)) {
        if (!entry || typeof entry !== "object") continue;
        const row = entry as Record<string, unknown>;
        const id = typeof row.id === "string" ? row.id : "";
        const threadId = typeof row.thread_id === "string" ? row.thread_id : "";
        if (!id || !threadId) continue;
        const bodyRaw = typeof row.text_body === "string"
          ? row.text_body
          : typeof row.body === "string"
            ? row.body
            : "";
        const plainBody = stripUntrustedWrapper(bodyRaw).slice(0, 2400);
        const snippet = typeof row.snippet === "string" && row.snippet.trim()
          ? row.snippet.trim().slice(0, 220)
          : cleanSnippet(plainBody);
        items.push({
          id,
          thread_id: threadId,
          direction: row.direction === "outbound" ? "outbound" : "inbound",
          status: typeof row.status === "string" ? row.status : "received",
          from: typeof row.from === "string" ? row.from : "",
          from_name: typeof row.from_name === "string" ? row.from_name : null,
          to: Array.isArray(row.to)
            ? row.to.filter((t): t is string => typeof t === "string")
            : [],
          subject: typeof row.subject === "string" && row.subject.trim()
            ? row.subject.trim()
            : "(no subject)",
          snippet,
          text_body: plainBody,
          created_at: typeof row.created_at === "string" ? row.created_at : new Date().toISOString(),
          auth_verified: row.auth_verified === true,
          matched_trust_level: typeof row.matched_trust_level === "string" ? row.matched_trust_level : null,
          attachments_count: typeof row.attachments_count === "number" ? row.attachments_count : 0,
          is_forwarded_capture: row.is_forwarded_capture === true,
        });
      }
      if (items.length > 0) {
        cards.push({
          kind: "mail_read",
          mailbox: typeof parsed.mailbox === "string" ? parsed.mailbox : "",
          mailbox_id: typeof parsed.mailbox_id === "string" ? parsed.mailbox_id : null,
          mailbox_display_name:
            typeof parsed.mailbox_display_name === "string" ? parsed.mailbox_display_name : null,
          agent_id: typeof parsed.agent_id === "string" ? parsed.agent_id : null,
          messages: items,
        });
      }
      continue;
    }

    if (name === "draft_mind_email" || name === "mind_mail_draft") {
      const messageId = typeof parsed.message_id === "string" ? parsed.message_id : "";
      const mailThreadId = typeof parsed.mail_thread_id === "string" ? parsed.mail_thread_id : "";
      const hash = typeof parsed.approved_version_hash === "string" ? parsed.approved_version_hash : "";
      if (!messageId || !mailThreadId || !hash || seenDraftIds.has(messageId)) continue;
      seenDraftIds.add(messageId);
      const to = Array.isArray(parsed.to)
        ? parsed.to.filter((t): t is string => typeof t === "string")
        : typeof parsed.to === "string" && parsed.to.trim()
          ? [parsed.to.trim()]
          : [];
      cards.push({
        kind: "mail_draft",
        message_id: messageId,
        mail_thread_id: mailThreadId,
        mailbox_id: typeof parsed.mailbox_id === "string" ? parsed.mailbox_id : null,
        external_draft_id: typeof parsed.external_draft_id === "string" ? parsed.external_draft_id : null,
        approved_version_hash: hash,
        from: typeof parsed.from === "string" ? parsed.from : "",
        from_name: typeof parsed.from_name === "string" ? parsed.from_name : null,
        to,
        subject: typeof parsed.subject === "string" ? parsed.subject : "(no subject)",
        text_body: typeof parsed.text_body === "string" ? parsed.text_body : "",
        agent_id: typeof parsed.agent_id === "string" ? parsed.agent_id : null,
        taint_downgraded: parsed.taint_downgraded === true,
      });
    }
  }

  return cards;
}
