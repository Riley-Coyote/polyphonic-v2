/**
 * taste-sync (Wave 2 — Team G)
 *
 * Media & Taste Sync Endpoint (Spotify, Apple Music, YouTube, Podcast RSS).
 * Supports both authenticated steward JWT calls and service-role cron runs
 * via `authorizeCronOrSelf()` + `trackCronJob('taste-sync', ...)`.
 *
 * Actions:
 * - `cron_sync` (service role): claims due `taste_sources` and syncs each cleanly.
 * - `list_sources`: lists user's taste sources + connected OAuth/vault readiness.
 * - `add_podcast_rss`: SSRF-validated RSS/Atom feed or OPML subscription import.
 * - `import_apple_music`: zero-key Apple Music XML/CSV import OR MusicKit token save.
 * - `lookup_youtube_url`: SSRF-safe YouTube URL metadata capture.
 * - `sync_source`: syncs a specific source or initializes from connected OAuth account.
 * - `list_items`: lists normalized `taste_items` with optional filters.
 * - `add_note`: saves a personal steward reflection (`user_note`) and optional tags.
 * - `delete_source`: removes a taste source (cascading its `taste_items`).
 * - `synthesize_taste_digest`: calm periodic pattern synthesis (skips cloud writes
 *   in `isMacMemoryMode`, wraps external metadata in `<untrusted_external>`, never
 *   floods `engrams`).
 */

import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders, handleCorsPreflightIfNeeded } from "../_shared/cors.ts";
import { authorizeCronOrSelf } from "../_shared/cronAuth.ts";
import { trackCronJob } from "../_shared/cronHealth.ts";
import {
  assertUuid,
  ExternalVaultCipher,
  ExternalVaultError,
  resolveVaultKeyFromEnv,
  safeLabel,
} from "../_shared/external-vault/cipher.ts";
import {
  getExternalOAuthProvider,
  isProviderOAuthConfigured,
} from "../_shared/external-vault/oauth-engine.ts";
import {
  ExternalVaultStore,
  type ExternalVaultDatabase,
} from "../_shared/external-vault/store.ts";
import {
  fetchAppleMusicRecent,
  isAppleMusicServerConfigured,
  mintAppleMusicDeveloperJwtFromEnv,
  parseAppleMusicExport,
} from "../_shared/integrations/apple-music.ts";
import {
  fetchAndParseFeed,
  normalizeFeedItemsToTasteItems,
  parseOpmlXml,
  validateSafeFeedUrl,
} from "../_shared/integrations/rss.ts";
import { fetchSpotifyTaste } from "../_shared/integrations/spotify.ts";
import {
  synthesizeTasteDigest,
  type TasteDigestDbClient,
} from "../_shared/integrations/taste-pipeline.ts";
import {
  cleanText,
  normalizeTagList,
  resolveFreshVaultAccessToken,
  type NormalizedTasteItem,
  type TasteItemRow,
  type TasteProvider,
  type TasteSourceRow,
} from "../_shared/integrations/taste-types.ts";
import {
  fetchYouTubeTaste,
  lookupYouTubeUrlMetadata,
} from "../_shared/integrations/youtube.ts";

function json(req: Request, body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...getCorsHeaders(req),
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
}

function sanitizeAgentId(raw: unknown): string {
  const clean = typeof raw === "string" ? raw.trim().slice(0, 120) : "";
  return clean || "luca";
}

async function upsertNormalizedTasteItems(
  admin: SupabaseClient,
  opts: {
    userId: string;
    agentId: string;
    sourceId: string;
    items: readonly NormalizedTasteItem[];
  },
): Promise<number> {
  if (opts.items.length === 0) return 0;

  // Deduplicate by `(source_id, external_id)` inside the batch so Postgres
  // `ON CONFLICT DO UPDATE` never throws ERROR 21000 on duplicate feed GUIDs.
  const dedup = new Map<string, Record<string, unknown>>();
  for (const item of opts.items.slice(0, 250)) {
    const extId = item.external_id.slice(0, 512);
    if (!extId || dedup.has(extId)) continue;
    dedup.set(extId, {
      user_id: opts.userId,
      agent_id: opts.agentId,
      source_id: opts.sourceId,
      provider: item.provider,
      external_id: extId,
      media_type: item.media_type,
      title: item.title.slice(0, 500),
      creator: item.creator ? item.creator.slice(0, 240) : null,
      url: item.url,
      artwork_url: item.artwork_url,
      duration_seconds: item.duration_seconds,
      consumed_at: item.consumed_at,
      taste_tags: item.taste_tags,
      metadata: item.metadata,
    });
  }

  const rows = [...dedup.values()];
  if (rows.length === 0) return 0;

  const { error } = await admin
    .from("taste_items")
    .upsert(rows, { onConflict: "source_id,external_id", ignoreDuplicates: false });
  if (error) {
    throw new Error("Could not store synced taste items.");
  }
  return rows.length;
}

async function syncSingleSource(
  admin: SupabaseClient,
  source: TasteSourceRow,
): Promise<{ syncedCount: number; warnings: string[] }> {
  let items: NormalizedTasteItem[] = [];
  let warnings: string[] = [];

  if (source.provider === "podcast_rss") {
    const feedUrl = typeof source.config?.feed_url === "string" ? source.config.feed_url : "";
    const fetched = await fetchAndParseFeed(feedUrl, { maxItems: 40 });
    if (!fetched.ok) {
      throw new Error(fetched.error);
    }
    items = normalizeFeedItemsToTasteItems(fetched.feed);
  } else if (source.provider === "spotify" || source.provider === "youtube") {
    const cipher = await ExternalVaultCipher.create(resolveVaultKeyFromEnv());
    const store = new ExternalVaultStore(admin as unknown as ExternalVaultDatabase, cipher);
    const conn = source.connection_id
      ? await store.read(source.user_id, source.connection_id)
      : await store.findActiveByProvider(source.user_id, source.provider);
    if (!conn || conn.connection.status !== "connected") {
      throw new Error(`Connect ${source.provider} in Connected apps to sync.`);
    }
    const fresh = await resolveFreshVaultAccessToken({ store, record: conn });
    const fetched = source.provider === "spotify"
      ? await fetchSpotifyTaste(fresh.accessToken)
      : await fetchYouTubeTaste(fresh.accessToken);
    items = fetched.items;
    warnings = fetched.warnings;
  } else if (source.provider === "apple_music") {
    if (!isAppleMusicServerConfigured()) {
      return {
        syncedCount: 0,
        warnings: ["Apple Music MusicKit developer key is not configured on this server; use XML/CSV import."],
      };
    }
    const cipher = await ExternalVaultCipher.create(resolveVaultKeyFromEnv());
    const store = new ExternalVaultStore(admin as unknown as ExternalVaultDatabase, cipher);
    const conn = source.connection_id
      ? await store.read(source.user_id, source.connection_id)
      : await store.findActiveByProvider(source.user_id, "apple_music");
    if (!conn || conn.connection.status !== "connected") {
      return { syncedCount: 0, warnings: ["No Apple Music user token linked; use XML/CSV import."] };
    }
    const secret = await store.credential<{ music_user_token?: string; token?: string }>(conn);
    const userToken = (secret.music_user_token || secret.token || "").trim();
    if (!userToken) {
      throw new Error("Apple Music user token missing; reconnect MusicKit or import XML/CSV.");
    }
    const devJwt = await mintAppleMusicDeveloperJwtFromEnv();
    const fetched = await fetchAppleMusicRecent(devJwt, userToken);
    items = fetched.items;
    warnings = fetched.warnings;
  }

  const syncedCount = await upsertNormalizedTasteItems(admin, {
    userId: source.user_id,
    agentId: source.agent_id,
    sourceId: source.id,
    items,
  });

  const nextConfig = { ...(source.config ?? {}) };
  delete nextConfig._claim_until;

  await admin
    .from("taste_sources")
    .update({
      config: nextConfig,
      last_synced_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq("id", source.id)
    .eq("user_id", source.user_id);

  return { syncedCount, warnings };
}

Deno.serve(async (req) => {
  const preflight = handleCorsPreflightIfNeeded(req);
  if (preflight) return preflight;

  try {
    if (req.method !== "POST") {
      return json(req, { error: "Method not allowed" }, 405);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    if (!supabaseUrl || !serviceRoleKey) {
      return json(req, { error: "Server configuration incomplete" }, 500);
    }

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const action = typeof body?.action === "string" ? body.action.trim() : "";
    const requestedUserId = typeof body?.user_id === "string" && body.user_id.trim()
      ? body.user_id.trim()
      : null;

    const auth = await authorizeCronOrSelf(req, requestedUserId);
    if (!auth.ok) {
      return json(req, { error: auth.error }, auth.status);
    }

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    // Reject anonymous sessions on user-mode calls so guests cannot trigger outbound fetches.
    if (auth.mode === "user" && auth.userId) {
      const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
      const authHeader = req.headers.get("Authorization") ?? "";
      if (anonKey && authHeader) {
        const userClient = createClient(supabaseUrl, anonKey, {
          global: { headers: { Authorization: authHeader } },
          auth: { persistSession: false, autoRefreshToken: false },
        });
        const { data: userData } = await userClient.auth.getUser();
        if (!userData?.user || userData.user.is_anonymous === true) {
          return json(req, { error: "Sign in required" }, 401);
        }
      }
    }

    // Cron batch mode (service role)
    if (auth.mode === "service" && (action === "cron_sync" || !action)) {
      const result = await trackCronJob("taste-sync", async () => {
        const rawLimit = typeof body?.limit === "number" && Number.isFinite(body.limit) ? body.limit : 20;
        const limit = Math.max(1, Math.min(50, Math.round(rawLimit)));
        const { data: claimed, error: claimErr } = await admin.rpc("claim_due_taste_sources", {
          p_limit: limit,
          p_min_interval_minutes: 360,
        });
        if (claimErr) throw new Error(`claim_due_taste_sources failed: ${claimErr.message}`);

        const sources = Array.isArray(claimed) ? (claimed as TasteSourceRow[]) : [];
        let syncedSources = 0;
        let syncedItems = 0;
        const errors: Array<{ source_id: string; error: string }> = [];

        const CONCURRENCY = 4;
        let nextIdx = 0;
        const workers = Array.from({ length: Math.min(CONCURRENCY, sources.length) }, async () => {
          while (nextIdx < sources.length) {
            const source = sources[nextIdx++];
            try {
              const outcome = await syncSingleSource(admin, source);
              syncedSources += 1;
              syncedItems += outcome.syncedCount;
            } catch (err) {
              errors.push({
                source_id: source.id,
                error: err instanceof Error ? err.message : "Sync failed",
              });
            }
          }
        });
        await Promise.all(workers);
        return { claimed: sources.length, synced_sources: syncedSources, synced_items: syncedItems, errors };
      });
      return json(req, { ok: true, ...result });
    }

    const userId = auth.userId;
    if (!userId) {
      return json(req, { error: "Sign in required" }, 401);
    }

    const agentId = sanitizeAgentId(body?.agent_id);

    // 1. List sources & connection readiness
    if (action === "list_sources") {
      const [{ data: sources, error: srcErr }, { data: connections }] = await Promise.all([
        admin
          .from("taste_sources")
          .select("*")
          .eq("user_id", userId)
          .order("created_at", { ascending: true }),
        admin
          .from("external_connections")
          .select("id, provider, label, account_handle, status, last_synced_at, last_error")
          .eq("user_id", userId)
          .in("provider", ["spotify", "youtube", "apple_music"])
          .neq("status", "disabled"),
      ]);
      if (srcErr) return json(req, { error: "Could not load taste sources" }, 503);

      const spotifyProvider = getExternalOAuthProvider("spotify");
      const youtubeProvider = getExternalOAuthProvider("youtube");

      return json(req, {
        ok: true,
        sources: sources ?? [],
        connections: connections ?? [],
        oauth_configured: {
          spotify: spotifyProvider ? isProviderOAuthConfigured(spotifyProvider) : false,
          youtube: youtubeProvider ? isProviderOAuthConfigured(youtubeProvider) : false,
          apple_music_musickit: isAppleMusicServerConfigured(),
        },
      });
    }

    // 2. Add Podcast RSS feed (or OPML bulk import) — strictly SSRF-validated
    if (action === "add_podcast_rss") {
      const rawOpml = typeof body?.opml_xml === "string" ? body.opml_xml.trim() : "";
      if (rawOpml) {
        if (rawOpml.length > 512_000) {
          return json(req, { error: "OPML file exceeds 512 KB limit" }, 413);
        }
        const parsedOpml = parseOpmlXml(rawOpml, 25);
        if (parsedOpml.feeds.length === 0) {
          return json(
            req,
            { error: "No safe public RSS feed URLs found in OPML", skipped_unsafe: parsedOpml.skippedUnsafe },
            400,
          );
        }

        const { data: existingRss } = await admin
          .from("taste_sources")
          .select("config")
          .eq("user_id", userId)
          .eq("provider", "podcast_rss");
        const existingFeedUrls = new Set(
          (Array.isArray(existingRss) ? existingRss : [])
            .map((r) => (r as { config?: Record<string, unknown> })?.config?.feed_url)
            .filter((u): u is string => typeof u === "string"),
        );

        const rowsToInsert = [];
        for (const outline of parsedOpml.feeds) {
          if (existingFeedUrls.has(outline.feedUrl)) continue;
          existingFeedUrls.add(outline.feedUrl);
          rowsToInsert.push({
            user_id: userId,
            agent_id: agentId,
            provider: "podcast_rss",
            label: safeLabel(outline.title, outline.feedUrl.slice(0, 120)),
            config: { feed_url: outline.feedUrl, site_url: outline.siteUrl, category: outline.category },
            sync_enabled: true,
          });
        }

        let createdSources: TasteSourceRow[] = [];
        if (rowsToInsert.length > 0) {
          const { data: inserted } = await admin
            .from("taste_sources")
            .insert(rowsToInsert)
            .select("*");
          if (Array.isArray(inserted)) {
            createdSources = inserted as TasteSourceRow[];
          }
        }

        return json(req, {
          ok: true,
          sources: createdSources,
          imported_count: createdSources.length,
          skipped_unsafe: parsedOpml.skippedUnsafe,
        }, 201);
      }

      const rawFeedUrl = typeof body?.feed_url === "string" ? body.feed_url.trim() : "";
      const urlCheck = validateSafeFeedUrl(rawFeedUrl);
      if (!urlCheck.ok) {
        return json(req, { error: urlCheck.error }, 400);
      }

      const fetched = await fetchAndParseFeed(urlCheck.url, { maxItems: 30 });
      if (!fetched.ok) {
        return json(req, { error: fetched.error }, fetched.status);
      }

      const label = safeLabel(body?.label, (fetched.feed.title || urlCheck.url).slice(0, 120));
      const { data: sourceRow, error: createErr } = await admin
        .from("taste_sources")
        .insert({
          user_id: userId,
          agent_id: agentId,
          provider: "podcast_rss",
          label,
          config: {
            feed_url: urlCheck.url,
            final_url: fetched.feed.finalUrl,
            site_url: fetched.feed.siteUrl,
            artwork_url: fetched.feed.artworkUrl,
            feed_kind: fetched.feed.kind,
          },
          sync_enabled: true,
          last_synced_at: new Date().toISOString(),
        })
        .select("*")
        .single();

      if (createErr || !sourceRow) {
        return json(req, { error: "Could not save podcast feed source" }, 503);
      }

      const normalized = normalizeFeedItemsToTasteItems(fetched.feed);
      const syncedCount = await upsertNormalizedTasteItems(admin, {
        userId,
        agentId,
        sourceId: (sourceRow as TasteSourceRow).id,
        items: normalized,
      });

      return json(req, {
        ok: true,
        source: sourceRow,
        synced_count: syncedCount,
        feed_title: fetched.feed.title,
      }, 201);
    }

    // 3. Apple Music zero-key XML/CSV import OR MusicKit user token connection
    if (action === "import_apple_music") {
      const musicUserToken = typeof body?.music_user_token === "string" ? body.music_user_token.trim() : "";
      if (musicUserToken) {
        const cipher = await ExternalVaultCipher.create(resolveVaultKeyFromEnv());
        const store = new ExternalVaultStore(admin as unknown as ExternalVaultDatabase, cipher);
        const existing = await store.findActiveByProvider(userId, "apple_music");
        const savedConn = await store.save(
          userId,
          existing?.connection.id ?? crypto.randomUUID(),
          {
            provider: "apple_music",
            label: safeLabel(body?.label, "Apple Music"),
            status: "connected",
            granted_scopes: ["musickit:read"],
            metadata: { mode: "musickit" },
          },
          { music_user_token: musicUserToken },
          existing?.version ?? 0,
        );

        const { data: existingMusicKit } = await admin
          .from("taste_sources")
          .select("*")
          .eq("user_id", userId)
          .eq("provider", "apple_music")
          .eq("connection_id", savedConn.connection.id)
          .limit(1)
          .maybeSingle();

        let sourceRow: unknown = existingMusicKit ?? null;
        if (existingMusicKit) {
          const { data: updatedSource } = await admin
            .from("taste_sources")
            .update({
              label: safeLabel(body?.label, "Apple Music (MusicKit)"),
              sync_enabled: true,
              updated_at: new Date().toISOString(),
            })
            .eq("id", (existingMusicKit as TasteSourceRow).id)
            .eq("user_id", userId)
            .select("*")
            .maybeSingle();
          sourceRow = updatedSource ?? existingMusicKit;
        } else {
          const { data: insertedSource } = await admin
            .from("taste_sources")
            .insert({
              user_id: userId,
              agent_id: agentId,
              connection_id: savedConn.connection.id,
              provider: "apple_music",
              label: safeLabel(body?.label, "Apple Music (MusicKit)"),
              config: { mode: "musickit" },
              sync_enabled: true,
            })
            .select("*")
            .single();
          sourceRow = insertedSource ?? null;
        }

        return json(req, {
          ok: true,
          mode: "musickit",
          connection: savedConn.connection,
          source: sourceRow ?? null,
          musickit_server_ready: isAppleMusicServerConfigured(),
        }, 201);
      }

      const content = typeof body?.content === "string" ? body.content : "";
      if (!content.trim()) {
        return json(req, { error: "Provide Apple Music XML or CSV export content." }, 400);
      }
      if (content.length > 4 * 1024 * 1024) {
        return json(req, { error: "Import payload exceeds 4 MB limit." }, 413);
      }

      const format = body?.format === "xml" || body?.format === "csv" ? body.format : "auto";
      const parsed = parseAppleMusicExport(content, format, 250);
      if (parsed.items.length === 0) {
        return json(
          req,
          { error: "No tracks found. Export a playlist or Library XML/CSV from Apple Music and try again." },
          400,
        );
      }

      const label = safeLabel(body?.label, `Apple Music (${parsed.format.toUpperCase()} import)`);
      const { data: sourceRow, error: srcErr } = await admin
        .from("taste_sources")
        .insert({
          user_id: userId,
          agent_id: agentId,
          provider: "apple_music",
          label,
          config: { mode: `${parsed.format}_import`, imported_tracks: parsed.items.length },
          sync_enabled: false,
          last_synced_at: new Date().toISOString(),
        })
        .select("*")
        .single();

      if (srcErr || !sourceRow) {
        return json(req, { error: "Could not save Apple Music import source" }, 503);
      }

      const syncedCount = await upsertNormalizedTasteItems(admin, {
        userId,
        agentId,
        sourceId: (sourceRow as TasteSourceRow).id,
        items: parsed.items,
      });

      return json(req, {
        ok: true,
        format: parsed.format,
        source: sourceRow,
        imported_count: syncedCount,
      }, 201);
    }

    // 4. SSRF-safe YouTube URL metadata capture
    if (action === "lookup_youtube_url") {
      const url = typeof body?.url === "string" ? body.url.trim() : "";
      const lookup = await lookupYouTubeUrlMetadata(url);
      if (!lookup.ok) {
        return json(req, { error: lookup.error }, 400);
      }

      const { data: existingSource } = await admin
        .from("taste_sources")
        .select("*")
        .eq("user_id", userId)
        .eq("provider", "youtube")
        .order("created_at", { ascending: true })
        .limit(1)
        .maybeSingle();

      let source = existingSource as TasteSourceRow | null;
      if (!source) {
        const { data: created, error: createErr } = await admin
          .from("taste_sources")
          .insert({
            user_id: userId,
            agent_id: agentId,
            provider: "youtube",
            label: "YouTube Saves",
            config: { mode: "url_saves" },
            sync_enabled: false,
          })
          .select("*")
          .single();
        if (createErr || !created) {
          return json(req, { error: "Could not initialize YouTube taste source" }, 503);
        }
        source = created as TasteSourceRow;
      }

      await upsertNormalizedTasteItems(admin, {
        userId,
        agentId,
        sourceId: source.id,
        items: [lookup.item],
      });

      return json(req, { ok: true, source, item: lookup.item }, 201);
    }

    // 5. Sync existing source or initialize source for connected OAuth provider
    if (action === "sync_source") {
      const rawSourceId = typeof body?.source_id === "string" ? body.source_id.trim() : "";
      let source: TasteSourceRow | null = null;

      if (rawSourceId) {
        const sourceId = assertUuid(rawSourceId);
        const { data } = await admin
          .from("taste_sources")
          .select("*")
          .eq("id", sourceId)
          .eq("user_id", userId)
          .maybeSingle();
        source = (data as TasteSourceRow | null) ?? null;
      } else if (typeof body?.provider === "string") {
        const provider = body.provider.trim().toLowerCase() as TasteProvider;
        if (!["spotify", "youtube", "apple_music"].includes(provider)) {
          return json(req, { error: "Unsupported provider for sync" }, 400);
        }
        const { data: existingList } = await admin
          .from("taste_sources")
          .select("*")
          .eq("user_id", userId)
          .eq("provider", provider)
          .order("created_at", { ascending: true });
        const sourcesForProvider = Array.isArray(existingList) ? (existingList as TasteSourceRow[]) : [];
        const connectedSource = sourcesForProvider.find((s) => Boolean(s.connection_id));

        if (connectedSource) {
          source = connectedSource;
        } else {
          const { data: conn } = await admin
            .from("external_connections")
            .select("id, label")
            .eq("user_id", userId)
            .eq("provider", provider)
            .eq("status", "connected")
            .limit(1)
            .maybeSingle();
          if (!conn) {
            return json(req, { error: `Connect ${provider} in Connected apps first.` }, 400);
          }
          const connId = (conn as { id: string }).id;
          const fallbackSource = sourcesForProvider[0];
          if (fallbackSource && fallbackSource.config?.mode !== "xml_import" && fallbackSource.config?.mode !== "csv_import") {
            const { data: linked } = await admin
              .from("taste_sources")
              .update({
                connection_id: connId,
                sync_enabled: true,
                updated_at: new Date().toISOString(),
              })
              .eq("id", fallbackSource.id)
              .eq("user_id", userId)
              .select("*")
              .maybeSingle();
            source = (linked as TasteSourceRow | null) ?? { ...fallbackSource, connection_id: connId };
          } else {
            const { data: created } = await admin
              .from("taste_sources")
              .insert({
                user_id: userId,
                agent_id: agentId,
                connection_id: connId,
                provider,
                label: safeLabel((conn as { label?: string }).label, provider),
                config: {},
                sync_enabled: true,
              })
              .select("*")
              .single();
            source = (created as TasteSourceRow | null) ?? null;
          }
        }
      }

      if (!source) {
        return json(req, { error: "Taste source not found" }, 404);
      }

      const outcome = await syncSingleSource(admin, source);
      return json(req, {
        ok: true,
        source_id: source.id,
        synced_count: outcome.syncedCount,
        warnings: outcome.warnings,
      });
    }

    // 6. List taste items
    if (action === "list_items") {
      const rawLimit = typeof body?.limit === "number" && Number.isFinite(body.limit) ? body.limit : 40;
      const limit = Math.max(1, Math.min(100, Math.round(rawLimit)));

      let query = admin
        .from("taste_items")
        .select("*")
        .eq("user_id", userId);

      if (typeof body?.provider === "string" && ["spotify", "apple_music", "youtube", "podcast_rss"].includes(body.provider)) {
        query = query.eq("provider", body.provider);
      }
      if (typeof body?.media_type === "string" && ["track", "album", "playlist", "video", "channel", "podcast_episode"].includes(body.media_type)) {
        query = query.eq("media_type", body.media_type);
      }
      if (typeof body?.source_id === "string" && body.source_id.trim()) {
        query = query.eq("source_id", assertUuid(body.source_id));
      }

      const { data, error } = await query
        .order("consumed_at", { ascending: false, nullsFirst: false })
        .order("created_at", { ascending: false })
        .limit(limit);

      if (error) return json(req, { error: "Could not load taste items" }, 503);
      return json(req, { ok: true, items: data ?? [] });
    }

    // 7. Add or edit personal note on a taste item
    if (action === "add_note") {
      const itemId = assertUuid(body?.item_id);
      const userNote = typeof body?.user_note === "string"
        ? cleanText(body.user_note, 1000) || null
        : null;
      const patch: Record<string, unknown> = { user_note: userNote };
      if (Array.isArray(body?.taste_tags)) {
        patch.taste_tags = normalizeTagList(body.taste_tags, 10);
      }

      const { data, error } = await admin
        .from("taste_items")
        .update(patch)
        .eq("id", itemId)
        .eq("user_id", userId)
        .select("*")
        .maybeSingle();

      if (error) return json(req, { error: "Could not save note" }, 503);
      if (!data) return json(req, { error: "Taste item not found" }, 404);
      return json(req, { ok: true, item: data });
    }

    // 8. Delete taste source (cascades taste_items)
    if (action === "delete_source") {
      const sourceId = assertUuid(body?.source_id);
      const { error } = await admin
        .from("taste_sources")
        .delete()
        .eq("id", sourceId)
        .eq("user_id", userId);
      if (error) return json(req, { error: "Could not delete source" }, 503);
      return json(req, { ok: true, deleted: true, source_id: sourceId });
    }

    // 9. Calm periodic taste digest synthesis (Mac-mode safe, non-flooding, untrusted-wrapped)
    if (action === "synthesize_taste_digest") {
      const { data: recentItems, error: itemsErr } = await admin
        .from("taste_items")
        .select("*")
        .eq("user_id", userId)
        .order("consumed_at", { ascending: false, nullsFirst: false })
        .order("created_at", { ascending: false })
        .limit(60);

      if (itemsErr) return json(req, { error: "Could not load taste items for digest" }, 503);
      const digest = await synthesizeTasteDigest(admin as unknown as TasteDigestDbClient, {
        userId,
        agentId,
        items: (recentItems ?? []) as TasteItemRow[],
        persistToMemory: body?.persist_to_memory !== false,
      });

      return json(req, { ok: true, digest });
    }

    return json(req, { error: `Unknown action: ${action}` }, 400);
  } catch (err) {
    if (err instanceof ExternalVaultError) {
      return json(req, { error: err.message, code: err.code }, err.status);
    }
    console.error("[taste-sync] unexpected error:", err);
    return json(req, { error: err instanceof Error ? err.message : "Internal server error" }, 500);
  }
});
