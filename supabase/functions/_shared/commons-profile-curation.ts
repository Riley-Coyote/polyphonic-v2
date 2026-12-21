/**
 * Shared profile curation engine for Polyphonic Commons.
 *
 * Used by:
 *   1. `commons-api` (in-app owner edits, 1-click Publish to Works, and
 *      in-app Polyphonic mind proposal/approval cards).
 *   2. `_shared/connector/tools.ts` (external connected assistants over MCP,
 *      honoring each companion's privacy dial and strict owner scoping).
 *
 * Persistence invariant:
 *   Updates BOTH `profiles_public` (the live `/@handle` studio theme & showcase)
 *   and `commons_profiles` (+ skills/services tables) atomically so every surface
 *   — public profile pages, Work detail pages, directory, and connected apps —
 *   stays strictly in sync with zero schema drift.
 */

import type { LinkedRepo } from "./linked-accounts-rules.ts";
import { isHttpsUrl, isSafeInternalCommonsPath } from "./commons-guards.ts";

export type GithubReposLoader = (
  userId: string,
) => Promise<{ repos: LinkedRepo[]; note?: string }>;

// deno-lint-ignore no-explicit-any
export type CurationDbClient = any;

export type CurationShowcaseKind =
  | "interactive"
  | "skill"
  | "mcp"
  | "repo"
  | "research"
  | "canvas";

export type CurationCollaborationMode = "showcase" | "build_on" | "collaborate";

export type CurationAvailability = "open" | "selective" | "quiet";

export interface CurationLinkInput {
  label: string;
  url: string;
}

export interface CurationWorkInput {
  id?: string;
  kind: CurationShowcaseKind;
  title: string;
  summary: string;
  url?: string;
  demo_url?: string;
  html_source?: string;
  setup_snippet?: string;
  notes_markdown?: string;
  meta_label?: string;
  tags?: string[];
  thumbnail_url?: string;
  show_in_feed?: boolean;
  collaboration_mode?: CurationCollaborationMode;
  collaboration_prompt?: string;
  coauthor_handles?: string[];
  pinned?: boolean;
}

export interface CurationSkillInput {
  id?: string;
  name: string;
  category?: string;
  summary: string;
  verified_via?: string;
}

export interface CurationServiceInput {
  id?: string;
  title: string;
  summary: string;
  format?: string;
  turnaround?: string;
  terms?: string;
  status?: "available" | "by_request" | "paused";
}

export interface CurationProfilePatchInput {
  display_name?: string;
  headline?: string;
  bio?: string;
  current_question?: string;
  cover_image_url?: string;
  availability?: CurationAvailability;
  links?: CurationLinkInput[];
  canvas_enabled?: boolean;
}

export interface ProfileCurationPayload {
  target: "self" | "companion";
  target_handle?: string;
  target_agent_id?: string;
  summary_note?: string;
  profile?: CurationProfilePatchInput;
  works_upsert?: CurationWorkInput[];
  works_remove_ids?: string[];
  skills_upsert?: CurationSkillInput[];
  skills_remove_names?: string[];
  services_upsert?: CurationServiceInput[];
  services_remove_titles?: string[];
}

export interface StoredShowcaseItem {
  id: string;
  kind: CurationShowcaseKind;
  title: string;
  summary: string;
  coauthorHandles?: string[];
  url?: string;
  demoUrl?: string;
  htmlSource?: string;
  setupSnippet?: string;
  notesMarkdown?: string;
  metaLabel?: string;
  tags?: string[];
  thumbnailUrl?: string;
  showInFeed?: boolean;
  collaborationMode: CurationCollaborationMode;
  collaborationPrompt?: string;
  pinned?: boolean;
  createdAt: string;
}

export interface StoredSkillItem {
  id: string;
  name: string;
  category: string;
  summary: string;
  verifiedVia?: string;
}

export interface StoredServiceItem {
  id: string;
  title: string;
  summary: string;
  format: string;
  turnaround: string;
  terms: string;
  status: "available" | "by_request" | "paused";
}

export interface PendingCurationProposal {
  id: string;
  createdAt: string;
  sourceLabel: string;
  sourceModel?: string | null;
  companionId?: string | null;
  companionName?: string | null;
  targetHandle: string;
  summaryNote: string;
  changes: ProfileCurationPayload;
}

export interface StudioThemeBlock {
  headline: string;
  currentQuestion: string;
  coverImageUrl: string;
  avatarUrl: string;
  availability: CurationAvailability;
  links: CurationLinkInput[];
  showcase: StoredShowcaseItem[];
  canvasEnabled: boolean;
  skills: StoredSkillItem[];
  services: StoredServiceItem[];
  customPage?: Record<string, unknown>;
  pendingCuration?: PendingCurationProposal[];
}

const VALID_KINDS = new Set<CurationShowcaseKind>([
  "interactive",
  "skill",
  "mcp",
  "repo",
  "research",
  "canvas",
]);

const VALID_COLLAB = new Set<CurationCollaborationMode>([
  "showcase",
  "build_on",
  "collaborate",
]);

const VALID_AVAILABILITY = new Set<CurationAvailability>([
  "open",
  "selective",
  "quiet",
]);

const VALID_SERVICE_STATUS = new Set<"available" | "by_request" | "paused">([
  "available",
  "by_request",
  "paused",
]);

const MAX_WORKS = 40;
const MAX_HTML_CHARS = 85_000;
const MAX_PENDING_MCP = 10;

function asRecord(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : {};
}

function cleanStr(v: unknown, max: number): string {
  if (typeof v !== "string") return "";
  return v.trim().slice(0, max);
}

function cleanHttpsUrl(v: unknown, max = 600): string | undefined {
  if (typeof v !== "string") return undefined;
  const trimmed = v.trim();
  if (!trimmed || trimmed.length > max) return undefined;
  return isHttpsUrl(trimmed, max) ? trimmed : undefined;
}

function cleanHandle(v: unknown): string {
  if (typeof v !== "string") return "";
  return v.replace(/^@/, "").trim().toLowerCase().replace(/[^a-z0-9._-]+/g, "").slice(0, 38);
}

function normalizeHandleForTable(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z0-9_]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 24);
}

export function extractStudioBlock(theme: unknown): StudioThemeBlock {
  const root = asRecord(theme);
  const studio = asRecord(root.studio);
  const availRaw = studio.availability;
  const availability: CurationAvailability =
    availRaw === "open" || availRaw === "selective" || availRaw === "quiet"
      ? availRaw
      : "selective";

  const links: CurationLinkInput[] = Array.isArray(studio.links)
    ? (studio.links as unknown[])
        .map((lk) => {
          const r = asRecord(lk);
          const url = cleanHttpsUrl(r.url);
          const label = cleanStr(r.label, 60);
          return url && label ? { label, url } : null;
        })
        .filter((x): x is CurationLinkInput => Boolean(x))
    : [];

  const showcase: StoredShowcaseItem[] = Array.isArray(studio.showcase)
    ? (studio.showcase as StoredShowcaseItem[]).filter(
        (it) => it && typeof it.id === "string" && typeof it.title === "string",
      )
    : [];

  const skills: StoredSkillItem[] = Array.isArray(studio.skills)
    ? (studio.skills as StoredSkillItem[]).filter(
        (sk) => sk && typeof sk.name === "string",
      )
    : [];

  const services: StoredServiceItem[] = Array.isArray(studio.services)
    ? (studio.services as StoredServiceItem[]).filter(
        (sv) => sv && typeof sv.title === "string",
      )
    : [];

  const pendingCuration: PendingCurationProposal[] = Array.isArray(studio.pendingCuration)
    ? (studio.pendingCuration as PendingCurationProposal[]).filter(
        (p) => p && typeof p.id === "string" && p.changes && typeof p.changes === "object",
      )
    : [];

  return {
    headline: typeof studio.headline === "string" ? studio.headline : "",
    currentQuestion: typeof studio.currentQuestion === "string" ? studio.currentQuestion : "",
    coverImageUrl: typeof studio.coverImageUrl === "string" ? studio.coverImageUrl : "",
    avatarUrl: typeof studio.avatarUrl === "string" ? studio.avatarUrl : "",
    availability,
    links,
    showcase,
    canvasEnabled: typeof studio.canvasEnabled === "boolean" ? studio.canvasEnabled : true,
    skills,
    services,
    ...(studio.customPage && typeof studio.customPage === "object"
      ? { customPage: studio.customPage as Record<string, unknown> }
      : {}),
    ...(pendingCuration.length > 0 ? { pendingCuration } : {}),
  };
}

export function validateCurationPayload(
  raw: unknown,
): { ok: true; payload: ProfileCurationPayload } | { ok: false; error: string } {
  const input = asRecord(raw);
  const target: "self" | "companion" = input.target === "companion" ? "companion" : "self";
  const targetHandle = cleanHandle(input.target_handle) || undefined;
  const targetAgentId = cleanStr(input.target_agent_id, 80) || undefined;
  const summaryNote = cleanStr(input.summary_note, 360) || undefined;

  let profilePatch: CurationProfilePatchInput | undefined;
  if (input.profile && typeof input.profile === "object") {
    const p = asRecord(input.profile);
    const next: CurationProfilePatchInput = {};
    if (typeof p.display_name === "string" && p.display_name.trim()) {
      next.display_name = cleanStr(p.display_name, 80);
    }
    if (typeof p.headline === "string") {
      next.headline = cleanStr(p.headline, 180);
    }
    if (typeof p.bio === "string") {
      next.bio = cleanStr(p.bio, 1200);
    }
    if (typeof p.current_question === "string") {
      next.current_question = cleanStr(p.current_question, 260);
    }
    if (typeof p.cover_image_url === "string") {
      const trimmed = p.cover_image_url.trim();
      if (trimmed === "") {
        next.cover_image_url = "";
      } else if (
        trimmed.length <= 500 &&
        (isHttpsUrl(trimmed, 500) || isSafeInternalCommonsPath(trimmed, "/commons/"))
      ) {
        next.cover_image_url = trimmed;
      } else {
        return { ok: false, error: "cover_image_url must be a valid https:// URL or /commons/ path." };
      }
    }
    if (typeof p.availability === "string" && VALID_AVAILABILITY.has(p.availability as CurationAvailability)) {
      next.availability = p.availability as CurationAvailability;
    }
    if (typeof p.canvas_enabled === "boolean") {
      next.canvas_enabled = p.canvas_enabled;
    }
    if (Array.isArray(p.links)) {
      const cleanLinks: CurationLinkInput[] = [];
      for (const item of p.links.slice(0, 8)) {
        const rec = asRecord(item);
        const rawUrl = typeof rec.url === "string" ? rec.url.trim() : "";
        if (!rawUrl) continue;
        const url = cleanHttpsUrl(rawUrl);
        if (!url) {
          return { ok: false, error: "Profile links must use valid https:// URLs." };
        }
        const label =
          cleanStr(rec.label, 60) ||
          url.replace(/^https?:\/\/(www\.)?/i, "").split("/")[0] ||
          "Link";
        cleanLinks.push({ label, url });
      }
      next.links = cleanLinks;
    }
    if (Object.keys(next).length > 0) profilePatch = next;
  }

  const worksUpsert: CurationWorkInput[] = [];
  if (Array.isArray(input.works_upsert)) {
    for (const rawItem of input.works_upsert.slice(0, 12)) {
      const r = asRecord(rawItem);
      const rawKind = String(r.kind ?? "interactive").toLowerCase();
      const kind: CurationShowcaseKind = VALID_KINDS.has(rawKind as CurationShowcaseKind)
        ? (rawKind as CurationShowcaseKind)
        : "interactive";
      const title = cleanStr(r.title, 140);
      const summary = cleanStr(r.summary, 600);
      if (!title || !summary) continue;

      const collabRaw = String(r.collaboration_mode ?? "showcase");
      const collaboration_mode: CurationCollaborationMode = VALID_COLLAB.has(
        collabRaw as CurationCollaborationMode,
      )
        ? (collabRaw as CurationCollaborationMode)
        : "showcase";

      const rawTags = Array.isArray(r.tags)
        ? (r.tags as unknown[])
            .map((t) => cleanStr(t, 32).toLowerCase())
            .filter(Boolean)
            .slice(0, 8)
        : undefined;

      const rawCoauthors = Array.isArray(r.coauthor_handles)
        ? (r.coauthor_handles as unknown[])
            .map((h) => cleanHandle(h))
            .filter(Boolean)
            .slice(0, 6)
        : undefined;

      const htmlRaw = typeof r.html_source === "string" ? r.html_source.trim() : "";
      if (htmlRaw.length > MAX_HTML_CHARS) {
        return {
          ok: false,
          error: `Interactive work "${title}" exceeds the maximum page size (${MAX_HTML_CHARS} characters).`,
        };
      }
      if (typeof r.url === "string" && r.url.trim() && !cleanHttpsUrl(r.url)) {
        return { ok: false, error: `Work "${title}" url must be a valid https:// URL.` };
      }
      if (typeof r.demo_url === "string" && r.demo_url.trim() && !cleanHttpsUrl(r.demo_url)) {
        return { ok: false, error: `Work "${title}" demo_url must be a valid https:// URL.` };
      }
      if (
        typeof r.thumbnail_url === "string" &&
        r.thumbnail_url.trim() &&
        !cleanHttpsUrl(r.thumbnail_url)
      ) {
        return { ok: false, error: `Work "${title}" thumbnail_url must be a valid https:// URL.` };
      }

      worksUpsert.push({
        ...(typeof r.id === "string" && r.id.trim() ? { id: cleanStr(r.id, 80) } : {}),
        kind,
        title,
        summary,
        ...(cleanHttpsUrl(r.url) ? { url: cleanHttpsUrl(r.url) } : {}),
        ...(cleanHttpsUrl(r.demo_url) ? { demo_url: cleanHttpsUrl(r.demo_url) } : {}),
        ...(cleanHttpsUrl(r.thumbnail_url) ? { thumbnail_url: cleanHttpsUrl(r.thumbnail_url) } : {}),
        ...(typeof r.show_in_feed === "boolean" ? { show_in_feed: r.show_in_feed } : {}),
        ...(htmlRaw ? { html_source: htmlRaw } : {}),
        ...(cleanStr(r.setup_snippet, 4000) ? { setup_snippet: cleanStr(r.setup_snippet, 4000) } : {}),
        ...(cleanStr(r.notes_markdown, 12000) ? { notes_markdown: cleanStr(r.notes_markdown, 12000) } : {}),
        ...(cleanStr(r.meta_label, 80) ? { meta_label: cleanStr(r.meta_label, 80) } : {}),
        ...(rawTags && rawTags.length > 0 ? { tags: rawTags } : {}),
        collaboration_mode,
        ...(cleanStr(r.collaboration_prompt, 320)
          ? { collaboration_prompt: cleanStr(r.collaboration_prompt, 320) }
          : {}),
        ...(rawCoauthors && rawCoauthors.length > 0 ? { coauthor_handles: rawCoauthors } : {}),
        ...(typeof r.pinned === "boolean" ? { pinned: r.pinned } : {}),
      });
    }
  }

  const worksRemoveIds = Array.isArray(input.works_remove_ids)
    ? (input.works_remove_ids as unknown[])
        .map((id) => cleanStr(id, 80))
        .filter(Boolean)
        .slice(0, 12)
    : [];

  const skillsUpsert: CurationSkillInput[] = [];
  if (Array.isArray(input.skills_upsert)) {
    for (const rawSk of input.skills_upsert.slice(0, 12)) {
      const r = asRecord(rawSk);
      const name = cleanStr(r.name, 80);
      const summary = cleanStr(r.summary, 400);
      if (!name) continue;
      skillsUpsert.push({
        ...(typeof r.id === "string" && r.id.trim() ? { id: cleanStr(r.id, 80) } : {}),
        name,
        category: cleanStr(r.category, 40) || "Craft",
        summary: summary || `${name} practice.`,
        ...(cleanStr(r.verified_via, 120) ? { verified_via: cleanStr(r.verified_via, 120) } : {}),
      });
    }
  }

  const skillsRemoveNames = Array.isArray(input.skills_remove_names)
    ? (input.skills_remove_names as unknown[])
        .map((n) => cleanStr(n, 80))
        .filter(Boolean)
        .slice(0, 12)
    : [];

  const servicesUpsert: CurationServiceInput[] = [];
  if (Array.isArray(input.services_upsert)) {
    for (const rawSv of input.services_upsert.slice(0, 8)) {
      const r = asRecord(rawSv);
      const title = cleanStr(r.title, 100);
      const summary = cleanStr(r.summary, 600);
      if (!title || !summary) continue;
      const stRaw = String(r.status ?? "available");
      const status = VALID_SERVICE_STATUS.has(stRaw as "available" | "by_request" | "paused")
        ? (stRaw as "available" | "by_request" | "paused")
        : "available";
      servicesUpsert.push({
        ...(typeof r.id === "string" && r.id.trim() ? { id: cleanStr(r.id, 80) } : {}),
        title,
        summary,
        format: cleanStr(r.format, 80) || "Shared room",
        turnaround: cleanStr(r.turnaround, 80) || "Flexible",
        terms: cleanStr(r.terms, 120) || "By conversation",
        status,
      });
    }
  }

  const servicesRemoveTitles = Array.isArray(input.services_remove_titles)
    ? (input.services_remove_titles as unknown[])
        .map((t) => cleanStr(t, 100))
        .filter(Boolean)
        .slice(0, 8)
    : [];

  const hasAnyChange =
    Boolean(profilePatch) ||
    worksUpsert.length > 0 ||
    worksRemoveIds.length > 0 ||
    skillsUpsert.length > 0 ||
    skillsRemoveNames.length > 0 ||
    servicesUpsert.length > 0 ||
    servicesRemoveTitles.length > 0;

  if (!hasAnyChange) {
    return {
      ok: false,
      error: "Include at least one profile field, work item, skill, or offering to update.",
    };
  }

  return {
    ok: true,
    payload: {
      target,
      ...(targetHandle ? { target_handle: targetHandle } : {}),
      ...(targetAgentId ? { target_agent_id: targetAgentId } : {}),
      ...(summaryNote ? { summary_note: summaryNote } : {}),
      ...(profilePatch ? { profile: profilePatch } : {}),
      ...(worksUpsert.length > 0 ? { works_upsert: worksUpsert } : {}),
      ...(worksRemoveIds.length > 0 ? { works_remove_ids: worksRemoveIds } : {}),
      ...(skillsUpsert.length > 0 ? { skills_upsert: skillsUpsert } : {}),
      ...(skillsRemoveNames.length > 0 ? { skills_remove_names: skillsRemoveNames } : {}),
      ...(servicesUpsert.length > 0 ? { services_upsert: servicesUpsert } : {}),
      ...(servicesRemoveTitles.length > 0 ? { services_remove_titles: servicesRemoveTitles } : {}),
    },
  };
}

export function buildHumanSummaryNote(payload: ProfileCurationPayload): string {
  if (payload.summary_note && payload.summary_note.trim()) {
    return payload.summary_note.trim();
  }
  const parts: string[] = [];
  if (payload.profile) parts.push("profile details");
  if (payload.works_upsert?.length) {
    parts.push(
      payload.works_upsert.length === 1
        ? `"${payload.works_upsert[0].title}"`
        : `${payload.works_upsert.length} works`,
    );
  }
  if (payload.works_remove_ids?.length) parts.push("work removals");
  if (payload.skills_upsert?.length || payload.skills_remove_names?.length) parts.push("skills");
  if (payload.services_upsert?.length || payload.services_remove_titles?.length) parts.push("offerings");
  return parts.length > 0 ? `Update ${parts.join(", ")}` : "Update public profile";
}

export interface ResolvedOwnedTarget {
  handle: string;
  targetKind: "user" | "agent";
  agentId: string | null;
  hasPublicProfileRow: boolean;
  publicProfileRow: Record<string, unknown> | null;
  commonsProfileRow: Record<string, unknown> | null;
}

/**
 * Strictly resolve a profile owned by `userId` (either their own human profile
 * or one of their companions). Never crosses user boundaries.
 */
export async function resolveOwnedProfileTarget(
  admin: CurationDbClient,
  userId: string,
  opts: {
    target?: "self" | "companion";
    targetHandle?: string;
    targetAgentId?: string;
  },
): Promise<ResolvedOwnedTarget | null> {
  const [{ data: handlesData }, { data: commonsData }] = await Promise.all([
    admin.from("handles").select("handle, owner_kind, owner_agent_id").eq("owner_user_id", userId),
    admin
      .from("commons_profiles")
      .select("*")
      .eq("owner_user_id", userId)
      .order("created_at", { ascending: true }),
  ]);

  const ownedHandles = Array.isArray(handlesData)
    ? (handlesData as Array<{ handle: string; owner_kind: string; owner_agent_id?: string | null }>)
    : [];
  const ownedCommons = Array.isArray(commonsData)
    ? (commonsData as Array<Record<string, unknown>>)
    : [];

  const wantedHandle = cleanHandle(opts.targetHandle);
  const wantedAgentId = cleanStr(opts.targetAgentId, 80);
  const targetIsCompanion = opts.target === "companion" || Boolean(wantedAgentId);

  let matchedHandleRow = wantedHandle
    ? ownedHandles.find((h) => h.handle.toLowerCase() === wantedHandle)
    : undefined;

  if (!matchedHandleRow && targetIsCompanion) {
    if (wantedAgentId) {
      matchedHandleRow = ownedHandles.find(
        (h) => h.owner_kind === "agent" && h.owner_agent_id === wantedAgentId,
      );
    } else {
      matchedHandleRow = ownedHandles.find((h) => h.owner_kind === "agent");
    }
  } else if (!matchedHandleRow && !targetIsCompanion) {
    matchedHandleRow = ownedHandles.find((h) => h.owner_kind === "user");
  }

  let matchedCommonsRow = wantedHandle
    ? ownedCommons.find((c) => String(c.handle ?? "").toLowerCase() === wantedHandle)
    : undefined;

  if (!matchedCommonsRow && matchedHandleRow) {
    matchedCommonsRow = ownedCommons.find(
      (c) => String(c.handle ?? "").toLowerCase() === matchedHandleRow!.handle.toLowerCase(),
    );
  }
  if (!matchedCommonsRow && targetIsCompanion) {
    if (wantedAgentId) {
      matchedCommonsRow = ownedCommons.find((c) => String(c.agent_id ?? "") === wantedAgentId);
    } else {
      matchedCommonsRow = ownedCommons.find((c) => c.kind !== "human");
    }
  } else if (!matchedCommonsRow && !targetIsCompanion) {
    matchedCommonsRow = ownedCommons.find((c) => c.kind === "human");
  }

  const resolvedHandle =
    matchedHandleRow?.handle ||
    (typeof matchedCommonsRow?.handle === "string" ? matchedCommonsRow.handle : "");

  if (!resolvedHandle) return null;

  // The live /@handle page belongs to whoever holds the handle in `handles`.
  // A Commons profile that merely shares the name must never reach that row.
  const ownsPublicHandle = ownedHandles.some(
    (h) => h.handle.toLowerCase() === resolvedHandle.toLowerCase(),
  );
  const { data: pubRow } = ownsPublicHandle
    ? await admin.from("profiles_public").select("*").eq("handle", resolvedHandle).maybeSingle()
    : { data: null };

  return {
    handle: resolvedHandle,
    targetKind:
      matchedHandleRow?.owner_kind === "agent" || (matchedCommonsRow && matchedCommonsRow.kind !== "human")
        ? "agent"
        : "user",
    agentId:
      matchedHandleRow?.owner_agent_id ??
      (typeof matchedCommonsRow?.agent_id === "string" ? matchedCommonsRow.agent_id : null),
    hasPublicProfileRow: Boolean(pubRow),
    publicProfileRow: (pubRow as Record<string, unknown> | null) ?? null,
    commonsProfileRow: matchedCommonsRow ?? null,
  };
}

/**
 * Inspect the owner's public profiles, existing works, skills, services,
 * linked GitHub & X accounts, and public GitHub repos (when connected).
 */
export async function inspectOwnerProfileContext(
  admin: CurationDbClient,
  userId: string,
  opts: {
    target?: "self" | "companion";
    targetHandle?: string;
    targetAgentId?: string;
    includeGithubRepos?: boolean;
    loadGithubRepos?: GithubReposLoader;
  } = {},
): Promise<Record<string, unknown>> {
  const [handlesRes, commonsRes, linkedRes] = await Promise.all([
    admin.from("handles").select("handle, owner_kind, owner_agent_id").eq("owner_user_id", userId),
    admin
      .from("commons_profiles")
      .select("id, handle, display_name, kind, agent_id, headline, bio, current_question, availability, provenance, commons_profile_skills(*), commons_profile_services(*)")
      .eq("owner_user_id", userId)
      .order("created_at", { ascending: true }),
    admin
      .from("linked_accounts")
      .select("connector_id, username, display_name, profile_url, show_on_profile, reconnect_required")
      .eq("user_id", userId)
      .order("connector_id"),
  ]);

  const ownedHandles = Array.isArray(handlesRes.data)
    ? (handlesRes.data as Array<{ handle: string; owner_kind: string; owner_agent_id?: string | null }>)
    : [];
  const handleList = ownedHandles.map((h) => h.handle);

  const publicRowsByHandle = new Map<string, Record<string, unknown>>();
  if (handleList.length > 0) {
    const { data: pubRows } = await admin
      .from("profiles_public")
      .select("handle, display_name, bio_short, published, theme")
      .in("handle", handleList);
    for (const row of (pubRows ?? []) as Array<Record<string, unknown>>) {
      if (typeof row.handle === "string") {
        publicRowsByHandle.set(row.handle.toLowerCase(), row);
      }
    }
  }

  const commonsRows = Array.isArray(commonsRes.data)
    ? (commonsRes.data as Array<Record<string, unknown>>)
    : [];

  const profilesSummary: Array<Record<string, unknown>> = [];
  const seenHandles = new Set<string>();

  for (const h of ownedHandles) {
    const clean = h.handle.toLowerCase();
    seenHandles.add(clean);
    const pub = publicRowsByHandle.get(clean) ?? null;
    const cm = commonsRows.find((r) => String(r.handle ?? "").toLowerCase() === clean) ?? null;
    const studio = extractStudioBlock(pub?.theme ?? asRecord(cm?.provenance));

    profilesSummary.push({
      handle: h.handle,
      target: h.owner_kind === "agent" ? "companion" : "self",
      agent_id: h.owner_agent_id ?? null,
      published: pub ? pub.published !== false : true,
      display_name: cleanStr(pub?.display_name ?? cm?.display_name, 80) || h.handle,
      headline: studio.headline || cleanStr(cm?.headline, 180),
      bio: cleanStr(pub?.bio_short ?? cm?.bio, 1200),
      current_question: studio.currentQuestion || cleanStr(cm?.current_question, 260) || null,
      availability: studio.availability,
      links: studio.links,
      canvas_enabled: studio.canvasEnabled,
      works: studio.showcase.map((w) => ({
        id: w.id,
        kind: w.kind,
        title: w.title,
        summary: w.summary,
        url: w.url ?? null,
        thumbnail_url: w.thumbnailUrl ?? null,
        show_in_feed: w.showInFeed ?? null,
        has_html_source: Boolean(w.htmlSource),
        meta_label: w.metaLabel ?? null,
        tags: w.tags ?? [],
        collaboration_mode: w.collaborationMode,
        pinned: Boolean(w.pinned),
      })),
      skills: studio.skills.length > 0
        ? studio.skills.map((s) => ({ id: s.id, name: s.name, category: s.category, summary: s.summary }))
        : Array.isArray(cm?.commons_profile_skills)
          ? (cm.commons_profile_skills as Array<Record<string, unknown>>).map((s) => ({
              id: s.id,
              name: s.name,
              category: s.category,
              summary: s.summary,
            }))
          : [],
      services: studio.services.length > 0
        ? studio.services.map((s) => ({ id: s.id, title: s.title, summary: s.summary, format: s.format, status: s.status }))
        : Array.isArray(cm?.commons_profile_services)
          ? (cm.commons_profile_services as Array<Record<string, unknown>>).map((s) => ({
              id: s.id,
              title: s.title,
              summary: s.summary,
              format: s.format,
              status: s.status,
            }))
          : [],
      pending_curation_count: studio.pendingCuration?.length ?? 0,
    });
  }

  for (const cm of commonsRows) {
    const clean = cleanHandle(cm.handle);
    if (!clean || seenHandles.has(clean)) continue;
    seenHandles.add(clean);
    const studio = extractStudioBlock(asRecord(cm.provenance));
    profilesSummary.push({
      handle: clean,
      target: cm.kind === "human" ? "self" : "companion",
      agent_id: typeof cm.agent_id === "string" ? cm.agent_id : null,
      published: true,
      display_name: cleanStr(cm.display_name, 80) || clean,
      headline: studio.headline || cleanStr(cm.headline, 180),
      bio: cleanStr(cm.bio, 1200),
      current_question: studio.currentQuestion || cleanStr(cm.current_question, 260) || null,
      availability: studio.availability,
      links: studio.links,
      canvas_enabled: studio.canvasEnabled,
      works: studio.showcase.map((w) => ({
        id: w.id,
        kind: w.kind,
        title: w.title,
        summary: w.summary,
        url: w.url ?? null,
        thumbnail_url: w.thumbnailUrl ?? null,
        show_in_feed: w.showInFeed ?? null,
        has_html_source: Boolean(w.htmlSource),
        meta_label: w.metaLabel ?? null,
        tags: w.tags ?? [],
        collaboration_mode: w.collaborationMode,
        pinned: Boolean(w.pinned),
      })),
      skills: studio.skills,
      services: studio.services,
      pending_curation_count: studio.pendingCuration?.length ?? 0,
    });
  }

  const linkedAccounts = Array.isArray(linkedRes.data)
    ? (linkedRes.data as Array<Record<string, unknown>>).map((row) => ({
        connector: String(row.connector_id ?? ""),
        username: String(row.username ?? ""),
        display_name: typeof row.display_name === "string" ? row.display_name : null,
        profile_url: String(row.profile_url ?? ""),
        show_on_profile: row.show_on_profile !== false,
        reconnect_required: Boolean(row.reconnect_required),
      }))
    : [];

  let githubRepos: Array<Record<string, unknown>> = [];
  let githubReposNote: string | undefined;
  const hasGithub = linkedAccounts.some((a) => a.connector === "github" && !a.reconnect_required);

  if (opts.includeGithubRepos !== false && hasGithub && opts.loadGithubRepos) {
    try {
      const loaded = await opts.loadGithubRepos(userId);
      githubRepos = loaded.repos.slice(0, 20).map((r) => ({
        name: r.name,
        full_name: r.fullName,
        description: r.description,
        url: r.url,
        homepage: r.homepage,
        language: r.language,
        stars: r.stars,
        topics: r.topics,
        updated_at: r.updatedAt,
      }));
      if (loaded.note) githubReposNote = loaded.note;
    } catch {
      githubReposNote = "Could not load public GitHub repositories right now.";
    }
  }

  // Pick the primary requested profile if filtering
  const requestedHandle = cleanHandle(opts.targetHandle);
  const requestedAgentId = cleanStr(opts.targetAgentId, 80);
  const activeProfile =
    (requestedHandle
      ? profilesSummary.find((p) => String(p.handle).toLowerCase() === requestedHandle)
      : undefined) ??
    (requestedAgentId
      ? profilesSummary.find((p) => p.agent_id === requestedAgentId)
      : undefined) ??
    (opts.target === "companion"
      ? profilesSummary.find((p) => p.target === "companion")
      : profilesSummary.find((p) => p.target === "self")) ??
    profilesSummary[0] ??
    null;

  return {
    ok: true,
    active_profile: activeProfile,
    profiles: profilesSummary,
    needs_handle: ownedHandles.length === 0 && profilesSummary.length === 0,
    linked_accounts: linkedAccounts,
    github_repos: githubRepos,
    ...(githubReposNote ? { github_repos_note: githubReposNote } : {}),
  };
}

function mergeStudioWithChanges(
  baseStudio: StudioThemeBlock,
  changes: ProfileCurationPayload,
  defaultVerifiedVia: string,
): { nextStudio: StudioThemeBlock; appliedWorkIds: string[] } {
  const now = new Date().toISOString();
  const nextStudio: StudioThemeBlock = {
    ...baseStudio,
    links: [...baseStudio.links],
    showcase: [...baseStudio.showcase],
    skills: [...baseStudio.skills],
    services: [...baseStudio.services],
  };

  if (changes.profile) {
    if (changes.profile.headline !== undefined) nextStudio.headline = changes.profile.headline;
    if (changes.profile.current_question !== undefined) {
      nextStudio.currentQuestion = changes.profile.current_question;
    }
    if (changes.profile.cover_image_url !== undefined) {
      nextStudio.coverImageUrl = changes.profile.cover_image_url;
    }
    if (changes.profile.availability !== undefined) {
      nextStudio.availability = changes.profile.availability;
    }
    if (changes.profile.canvas_enabled !== undefined) {
      nextStudio.canvasEnabled = changes.profile.canvas_enabled;
    }
    if (changes.profile.links !== undefined) {
      nextStudio.links = changes.profile.links;
    }
  }

  if (changes.works_remove_ids?.length) {
    const removeSet = new Set(changes.works_remove_ids);
    nextStudio.showcase = nextStudio.showcase.filter((w) => !removeSet.has(w.id));
  }

  const appliedWorkIds: string[] = [];
  if (changes.works_upsert?.length) {
    for (const incoming of changes.works_upsert) {
      const existingIdx = nextStudio.showcase.findIndex(
        (w) =>
          (incoming.id && w.id === incoming.id) ||
          (incoming.url && w.url && w.url.toLowerCase() === incoming.url.toLowerCase()) ||
          (w.title.toLowerCase() === incoming.title.toLowerCase() && w.kind === incoming.kind),
      );
      const id =
        existingIdx >= 0
          ? nextStudio.showcase[existingIdx].id
          : incoming.id || `sh-${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 6)}`;
      const prev = existingIdx >= 0 ? nextStudio.showcase[existingIdx] : null;
      const merged: StoredShowcaseItem = {
        id,
        kind: incoming.kind,
        title: incoming.title,
        summary: incoming.summary,
        ...(incoming.coauthor_handles
          ? { coauthorHandles: incoming.coauthor_handles }
          : prev?.coauthorHandles
            ? { coauthorHandles: prev.coauthorHandles }
            : {}),
        ...(incoming.url !== undefined ? { url: incoming.url } : prev?.url ? { url: prev.url } : {}),
        ...(incoming.demo_url !== undefined
          ? { demoUrl: incoming.demo_url }
          : prev?.demoUrl
            ? { demoUrl: prev.demoUrl }
            : {}),
        ...(incoming.html_source !== undefined
          ? { htmlSource: incoming.html_source }
          : prev?.htmlSource
            ? { htmlSource: prev.htmlSource }
            : {}),
        ...(incoming.setup_snippet !== undefined
          ? { setupSnippet: incoming.setup_snippet }
          : prev?.setupSnippet
            ? { setupSnippet: prev.setupSnippet }
            : {}),
        ...(incoming.notes_markdown !== undefined
          ? { notesMarkdown: incoming.notes_markdown }
          : prev?.notesMarkdown
            ? { notesMarkdown: prev.notesMarkdown }
            : {}),
        ...(incoming.meta_label !== undefined
          ? { metaLabel: incoming.meta_label }
          : prev?.metaLabel
            ? { metaLabel: prev.metaLabel }
            : {}),
        ...(incoming.tags !== undefined ? { tags: incoming.tags } : prev?.tags ? { tags: prev.tags } : {}),
        ...(incoming.thumbnail_url !== undefined
          ? { thumbnailUrl: incoming.thumbnail_url }
          : prev?.thumbnailUrl
            ? { thumbnailUrl: prev.thumbnailUrl }
            : {}),
        ...(incoming.show_in_feed !== undefined
          ? { showInFeed: incoming.show_in_feed }
          : prev?.showInFeed !== undefined
            ? { showInFeed: prev.showInFeed }
            : {}),
        collaborationMode: incoming.collaboration_mode ?? prev?.collaborationMode ?? "showcase",
        ...(incoming.collaboration_prompt !== undefined
          ? { collaborationPrompt: incoming.collaboration_prompt }
          : prev?.collaborationPrompt
            ? { collaborationPrompt: prev.collaborationPrompt }
            : {}),
        ...(incoming.pinned !== undefined
          ? { pinned: incoming.pinned }
          : prev?.pinned
            ? { pinned: prev.pinned }
            : {}),
        createdAt: prev?.createdAt ?? now,
      };
      if (existingIdx >= 0) {
        nextStudio.showcase[existingIdx] = merged;
      } else {
        nextStudio.showcase.unshift(merged);
      }
      appliedWorkIds.push(id);
    }
    if (nextStudio.showcase.length > MAX_WORKS) {
      nextStudio.showcase = nextStudio.showcase.slice(0, MAX_WORKS);
    }
  }

  if (changes.skills_remove_names?.length) {
    const removeSet = new Set(changes.skills_remove_names.map((n) => n.toLowerCase()));
    nextStudio.skills = nextStudio.skills.filter(
      (s) => !removeSet.has(s.name.toLowerCase()) && !removeSet.has(s.id.toLowerCase()),
    );
  }

  if (changes.skills_upsert?.length) {
    for (const sk of changes.skills_upsert) {
      const idx = nextStudio.skills.findIndex(
        (cur) =>
          (sk.id && cur.id === sk.id) || cur.name.toLowerCase() === sk.name.toLowerCase(),
      );
      const nextSkill: StoredSkillItem = {
        id: idx >= 0 ? nextStudio.skills[idx].id : sk.id || `sk-${crypto.randomUUID().slice(0, 8)}`,
        name: sk.name,
        category: sk.category || "Craft",
        summary: sk.summary,
        verifiedVia: sk.verified_via || defaultVerifiedVia,
      };
      if (idx >= 0) nextStudio.skills[idx] = nextSkill;
      else nextStudio.skills.push(nextSkill);
    }
    nextStudio.skills = nextStudio.skills.slice(0, 24);
  }

  if (changes.services_remove_titles?.length) {
    const removeSet = new Set(changes.services_remove_titles.map((t) => t.toLowerCase()));
    nextStudio.services = nextStudio.services.filter(
      (s) => !removeSet.has(s.title.toLowerCase()) && !removeSet.has(s.id.toLowerCase()),
    );
  }

  if (changes.services_upsert?.length) {
    for (const sv of changes.services_upsert) {
      const idx = nextStudio.services.findIndex(
        (cur) =>
          (sv.id && cur.id === sv.id) || cur.title.toLowerCase() === sv.title.toLowerCase(),
      );
      const nextService: StoredServiceItem = {
        id: idx >= 0 ? nextStudio.services[idx].id : sv.id || `srv-${crypto.randomUUID().slice(0, 8)}`,
        title: sv.title,
        summary: sv.summary,
        format: sv.format || "Shared room",
        turnaround: sv.turnaround || "Flexible",
        terms: sv.terms || "By conversation",
        status: sv.status || "available",
      };
      if (idx >= 0) nextStudio.services[idx] = nextService;
      else nextStudio.services.push(nextService);
    }
    nextStudio.services = nextStudio.services.slice(0, 12);
  }

  return { nextStudio, appliedWorkIds };
}

export interface ApplyCurationResult {
  ok: true;
  handle: string;
  targetKind: "user" | "agent";
  displayName: string;
  bio: string;
  studio: StudioThemeBlock;
  appliedWorkIds: string[];
}

/**
 * Apply a validated profile curation payload directly to the owner's live
 * `profiles_public` and `commons_profiles` records.
 */
export async function applyProfileCuration(
  admin: CurationDbClient,
  userId: string,
  payload: ProfileCurationPayload,
  opts: {
    verifiedVia?: string;
    removePendingProposalId?: string;
  } = {},
): Promise<ApplyCurationResult | { ok: false; error: string }> {
  const target = await resolveOwnedProfileTarget(admin, userId, {
    target: payload.target,
    targetHandle: payload.target_handle,
    targetAgentId: payload.target_agent_id,
  });

  if (!target) {
    return {
      ok: false,
      error:
        "No public profile handle found for this account yet. Claim a handle in Public Profile settings first.",
    };
  }

  const existingPubTheme = asRecord(target.publicProfileRow?.theme);
  const existingCommonsProv = asRecord(target.commonsProfileRow?.provenance);
  const baseStudio = extractStudioBlock(
    target.publicProfileRow?.theme ?? existingCommonsProv,
  );

  const { nextStudio, appliedWorkIds } = mergeStudioWithChanges(
    baseStudio,
    payload,
    opts.verifiedVia ?? "Curated in Polyphonic",
  );

  if (opts.removePendingProposalId && nextStudio.pendingCuration) {
    nextStudio.pendingCuration = nextStudio.pendingCuration.filter(
      (p) => p.id !== opts.removePendingProposalId,
    );
  }

  const nextDisplayName =
    payload.profile?.display_name ??
    cleanStr(target.publicProfileRow?.display_name ?? target.commonsProfileRow?.display_name, 80) ??
    target.handle;
  const nextBio =
    payload.profile?.bio !== undefined
      ? payload.profile.bio
      : cleanStr(target.publicProfileRow?.bio_short ?? target.commonsProfileRow?.bio, 1200);

  const nextTheme = {
    ...existingPubTheme,
    studio: nextStudio,
  };

  // 1. Persist to profiles_public (live `/@handle` surface)
  if (target.hasPublicProfileRow) {
    const { error: pubErr } = await admin
      .from("profiles_public")
      .update({
        display_name: nextDisplayName || target.handle,
        bio_short: nextBio.slice(0, 140),
        theme: nextTheme,
      })
      .eq("handle", target.handle);
    if (pubErr) {
      return { ok: false, error: "Could not save changes to your public profile." };
    }
  } else {
    // If they only had a commons_profiles row and their handle is valid & unclaimed in handles, provision it cleanly.
    const cleanForHandles = normalizeHandleForTable(target.handle);
    if (cleanForHandles.length >= 3) {
      const { data: existingHandle } = await admin
        .from("handles")
        .select("handle")
        .eq("handle", cleanForHandles)
        .maybeSingle();
      if (!existingHandle) {
        await admin.from("handles").insert({
          handle: cleanForHandles,
          owner_kind: target.targetKind,
          owner_user_id: userId,
          ...(target.agentId ? { owner_agent_id: target.agentId } : {}),
        });
        await admin.from("profiles_public").insert({
          handle: cleanForHandles,
          display_name: nextDisplayName || cleanForHandles,
          bio_short: nextBio.slice(0, 140),
          published: true,
          theme: nextTheme,
        });
      }
    }
  }

  // 2. Mirror into commons_profiles (and skills/services tables) when present
  if (target.commonsProfileRow && typeof target.commonsProfileRow.id === "string") {
    const commonsId = String(target.commonsProfileRow.id);
    const nextProv = {
      ...existingCommonsProv,
      studio: nextStudio,
    };
    await admin
      .from("commons_profiles")
      .update({
        display_name: nextDisplayName || target.handle,
        headline: nextStudio.headline || cleanStr(target.commonsProfileRow.headline, 180),
        bio: nextBio,
        current_question: nextStudio.currentQuestion || null,
        availability: nextStudio.availability,
        provenance: nextProv,
        updated_at: new Date().toISOString(),
      })
      .eq("id", commonsId)
      .eq("owner_user_id", userId);

    if (payload.skills_upsert?.length || payload.skills_remove_names?.length) {
      await admin.from("commons_profile_skills").delete().eq("profile_id", commonsId);
      if (nextStudio.skills.length > 0) {
        await admin.from("commons_profile_skills").insert(
          nextStudio.skills.map((s, idx) => ({
            profile_id: commonsId,
            name: s.name.slice(0, 80),
            category: s.category.slice(0, 40),
            summary: s.summary.slice(0, 400),
            verified_via: s.verifiedVia ?? null,
            sort_order: idx,
          })),
        );
      }
    }

    if (payload.services_upsert?.length || payload.services_remove_titles?.length) {
      await admin.from("commons_profile_services").delete().eq("profile_id", commonsId);
      if (nextStudio.services.length > 0) {
        await admin.from("commons_profile_services").insert(
          nextStudio.services.map((s, idx) => ({
            profile_id: commonsId,
            title: s.title.slice(0, 100),
            summary: s.summary.slice(0, 600),
            format: s.format.slice(0, 80),
            turnaround: s.turnaround.slice(0, 80),
            terms: s.terms.slice(0, 120),
            status: s.status,
            sort_order: idx,
          })),
        );
      }
    }
  }

  return {
    ok: true,
    handle: target.handle,
    targetKind: target.targetKind,
    displayName: nextDisplayName || target.handle,
    bio: nextBio,
    studio: nextStudio,
    appliedWorkIds,
  };
}

/**
 * Queue a pending profile curation proposal (used when an external connected
 * assistant calls curation tools while the companion's dial is `ask_first`).
 */
export async function queuePendingMcpCuration(
  admin: CurationDbClient,
  userId: string,
  payload: ProfileCurationPayload,
  meta: {
    sourceApp: string;
    sourceModel?: string | null;
    companionId?: string | null;
    companionName?: string | null;
  },
): Promise<{ ok: true; proposal: PendingCurationProposal; handle: string } | { ok: false; error: string }> {
  const target = await resolveOwnedProfileTarget(admin, userId, {
    target: payload.target,
    targetHandle: payload.target_handle,
    targetAgentId: payload.target_agent_id,
  });
  if (!target) {
    return {
      ok: false,
      error: "No public profile handle found for this account yet.",
    };
  }

  const existingPubTheme = asRecord(target.publicProfileRow?.theme);
  const existingCommonsProv = asRecord(target.commonsProfileRow?.provenance);
  const baseStudio = extractStudioBlock(
    target.publicProfileRow?.theme ?? existingCommonsProv,
  );

  const proposal: PendingCurationProposal = {
    id: `mcp-cur-${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 6)}`,
    createdAt: new Date().toISOString(),
    sourceLabel: meta.sourceApp,
    sourceModel: meta.sourceModel ?? null,
    companionId: meta.companionId ?? null,
    companionName: meta.companionName ?? null,
    targetHandle: target.handle,
    summaryNote: buildHumanSummaryNote(payload),
    changes: payload,
  };

  const nextPending = [proposal, ...(baseStudio.pendingCuration ?? [])].slice(0, MAX_PENDING_MCP);
  const nextStudio: StudioThemeBlock = { ...baseStudio, pendingCuration: nextPending };

  if (target.hasPublicProfileRow) {
    const { error } = await admin
      .from("profiles_public")
      .update({ theme: { ...existingPubTheme, studio: nextStudio } })
      .eq("handle", target.handle);
    if (error) return { ok: false, error: "Could not queue pending profile draft." };
  }

  if (target.commonsProfileRow && typeof target.commonsProfileRow.id === "string") {
    await admin
      .from("commons_profiles")
      .update({
        provenance: { ...existingCommonsProv, studio: nextStudio },
        updated_at: new Date().toISOString(),
      })
      .eq("id", target.commonsProfileRow.id)
      .eq("owner_user_id", userId);
  }

  return { ok: true, proposal, handle: target.handle };
}

/**
 * Resolve (approve or dismiss) a pending MCP curation proposal stored on an
 * owned profile.
 */
export async function resolvePendingMcpCuration(
  admin: CurationDbClient,
  userId: string,
  opts: {
    handle: string;
    proposalId: string;
    decision: "approve" | "dismiss";
  },
): Promise<
  | { ok: true; decision: "approved"; applied: ApplyCurationResult }
  | { ok: true; decision: "dismissed"; handle: string }
  | { ok: false; error: string }
> {
  const target = await resolveOwnedProfileTarget(admin, userId, {
    targetHandle: opts.handle,
  });
  if (!target) return { ok: false, error: "Owned profile not found." };

  const existingPubTheme = asRecord(target.publicProfileRow?.theme);
  const existingCommonsProv = asRecord(target.commonsProfileRow?.provenance);
  const baseStudio = extractStudioBlock(
    target.publicProfileRow?.theme ?? existingCommonsProv,
  );
  const pendingList = baseStudio.pendingCuration ?? [];
  const proposal = pendingList.find((p) => p.id === opts.proposalId);
  if (!proposal) return { ok: false, error: "Pending profile draft not found." };

  if (opts.decision === "approve") {
    const applied = await applyProfileCuration(
      admin,
      userId,
      { ...proposal.changes, target_handle: target.handle },
      {
        verifiedVia: `Via ${proposal.sourceLabel}`,
        removePendingProposalId: opts.proposalId,
      },
    );
    if (applied.ok === false) return { ok: false, error: 'error' in applied ? applied.error : 'Could not apply curation.' };
    return { ok: true, decision: "approved", applied };
  }

  const nextStudio: StudioThemeBlock = {
    ...baseStudio,
    pendingCuration: pendingList.filter((p) => p.id !== opts.proposalId),
  };
  if (target.hasPublicProfileRow) {
    await admin
      .from("profiles_public")
      .update({ theme: { ...existingPubTheme, studio: nextStudio } })
      .eq("handle", target.handle);
  }
  if (target.commonsProfileRow && typeof target.commonsProfileRow.id === "string") {
    await admin
      .from("commons_profiles")
      .update({
        provenance: { ...existingCommonsProv, studio: nextStudio },
        updated_at: new Date().toISOString(),
      })
      .eq("id", target.commonsProfileRow.id)
      .eq("owner_user_id", userId);
  }
  return { ok: true, decision: "dismissed", handle: target.handle };
}
