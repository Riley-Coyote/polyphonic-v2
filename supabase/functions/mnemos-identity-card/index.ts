/**
 * mnemos-identity-card — Real cryptographic Mnemos ID Cards & optional iMessage
 * card delivery + steward verification.
 *
 * Actions:
 *   - `ensure` (authenticated user): Ensures human steward + owned mind profiles
 *     have real secp256k1 keypairs, unit numbers, and steward-signed birth records.
 *   - `get_profile_card` (public or authenticated): Returns verified public ID card
 *     fields for any public Commons profile by handle or profile_id.
 *   - `send_imessage_card` (authenticated owner): Optional! Sends the Mnemos ID
 *     Card image & Apple Wallet pass link to the user's linked (or provided) iMessage
 *     phone via `polyphonic-imessage` and issues a verification code (`MN-XXXXXX`).
 *   - `confirm_imessage_verification` (authenticated owner OR `IMESSAGE_SYNC_SECRET`
 *     webhook from `polyphonic-imessage`): Marks the profile `imessage_verified = true`.
 *   - `export_encrypted_card` (authenticated owner): Returns a passphrase-encrypted
 *     portable `.mnemos-id.json` backup of a vault-managed identity.
 */

import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import { getCorsHeaders, handleCorsPreflightIfNeeded } from "../_shared/cors.ts";
import {
  constantTimeEqualStrings,
  ExternalVaultCipher,
  resolveVaultKeyFromEnv,
} from "../_shared/external-vault/cipher.ts";
import {
  encryptPortableIdentityBundle,
  ensureHumanIdentity,
  ensureMindIdentity,
  formatReceipt,
  generateVerificationCode,
  hashVerificationCode,
  type LedgerSupabaseLike,
} from "../_shared/identity/ledger.ts";

const IMESSAGE_ORIGIN = (
  Deno.env.get("IMESSAGE_SERVICE_ORIGIN") ?? "https://polyphonic-imessage-production.up.railway.app"
).replace(/\/+$/, "");

const COMMONS_ORIGIN = (Deno.env.get("COMMONS_PUBLIC_ORIGIN") ?? "https://polyphonic.chat").replace(
  /\/+$/,
  "",
);

const MAX_IMESSAGE_VERIFY_ATTEMPTS = 5;

function parseVerificationAttempts(codeHint: unknown): number {
  if (typeof codeHint !== "string") return 0;
  const match = /^attempts:(\d+)$/.exec(codeHint.trim());
  return match ? Number(match[1]) : 0;
}

function adminClient(): SupabaseClient {
  return createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
}

async function resolveAuthUser(req: Request): Promise<{ id: string; email: string | null } | null> {
  const auth = req.headers.get("Authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (!token) return null;
  const userClient = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_ANON_KEY")!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
  const { data, error } = await userClient.auth.getUser(token);
  if (error || !data?.user || data.user.is_anonymous) return null;
  return { id: data.user.id, email: data.user.email ?? null };
}

function isServiceSyncAuthorized(req: Request): boolean {
  const secret = (Deno.env.get("IMESSAGE_SYNC_SECRET") ?? "").trim();
  if (!secret) return false;
  const auth = req.headers.get("Authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  return Boolean(token) && constantTimeEqualStrings(token, secret);
}

/**
 * Unclaimed legacy / Founding Exhibition profiles are held under a custodian's
 * `owner_user_id` while `commons_legacy_identities.claimed_by_user_id IS NULL`.
 * They must NEVER be treated as personally owned by the custodian.
 */
async function isUnclaimedLegacyProfile(
  admin: SupabaseClient,
  profileId: string,
): Promise<boolean> {
  if (!profileId) return false;
  const { data } = await admin
    .from("commons_legacy_identities")
    .select("id")
    .eq("profile_id", profileId)
    .is("claimed_by_user_id", null)
    .limit(1)
    .maybeSingle();
  return Boolean(data);
}

async function getUnclaimedLegacyProfileIdSet(
  admin: SupabaseClient,
  profileIds: string[],
): Promise<Set<string>> {
  if (profileIds.length === 0) return new Set();
  const { data } = await admin
    .from("commons_legacy_identities")
    .select("profile_id")
    .in("profile_id", profileIds)
    .is("claimed_by_user_id", null);
  return new Set(
    (data ?? [])
      .map((r) => String((r as { profile_id?: unknown }).profile_id ?? ""))
      .filter(Boolean),
  );
}

Deno.serve(async (req) => {
  const preflight = handleCorsPreflightIfNeeded(req);
  if (preflight) return preflight;

  const corsHeaders = getCorsHeaders(req);
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
    });

  if (req.method !== "POST") return json({ ok: false, error: "Method not allowed" }, 405);

  let body: Record<string, unknown>;
  try {
    const parsed = await req.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return json({ ok: false, error: "JSON object required" }, 400);
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return json({ ok: false, error: "Invalid JSON body" }, 400);
  }

  const action = typeof body.action === "string" ? body.action.trim() : "";
  const admin = adminClient();

  try {
    /* ── 1. Public profile ID card lookup ─────────────────────────────── */
    if (action === "get_profile_card") {
      const handle = typeof body.handle === "string" ? body.handle.replace(/^@+/, "").trim().toLowerCase() : "";
      const profileId = typeof body.profile_id === "string" ? body.profile_id.trim() : "";
      if (!handle && !profileId) {
        return json({ ok: false, error: "Provide handle or profile_id" }, 400);
      }

      let query = admin.from("commons_profiles").select("*").eq("is_public", true);
      if (profileId) query = query.eq("id", profileId);
      else query = query.eq("handle", handle);
      const { data: profile } = await query.maybeSingle();

      if (!profile) return json({ ok: false, error: "Profile not found" }, 404);

      const user = await resolveAuthUser(req);
      let row = profile as Record<string, unknown>;
      const unclaimedLegacy = await isUnclaimedLegacyProfile(admin, String(row.id ?? ""));
      const isTrueOwner = Boolean(user && row.owner_user_id === user.id && !unclaimedLegacy);

      // If this profile does not yet have a keypair and the caller is its true personal owner
      // (NEVER an unclaimed legacy / Founding Exhibition custody profile), mint cleanly on demand.
      if (!row.public_key && isTrueOwner && user) {
        const ledgerAdmin = admin as unknown as LedgerSupabaseLike;
        const steward = await ensureHumanIdentity(ledgerAdmin, user.id, {
          email: user.email,
          commonsOrigin: COMMONS_ORIGIN,
        });
        if (row.kind === "human") {
          row = steward.profile;
        } else {
          const ensured = await ensureMindIdentity(ledgerAdmin, user.id, row, {
            publicKeyHex: steward.receipt.public_key,
            privateKeyHex: steward.privateKeyHex,
          }, { commonsOrigin: COMMONS_ORIGIN });
          row = ensured.profile;
        }
      }

      const receipt = formatReceipt(row, COMMONS_ORIGIN);
      return json({
        ok: true,
        card: receipt,
        is_owner: isTrueOwner,
      });
    }

    /* ── 2. Confirm optional iMessage steward verification ────────────── */
    if (action === "confirm_imessage_verification") {
      const serviceAuthed = isServiceSyncAuthorized(req);
      const user = serviceAuthed ? null : await resolveAuthUser(req);
      if (!serviceAuthed && !user) {
        return json({ ok: false, error: "Unauthorized" }, 401);
      }

      const codeRaw = typeof body.code === "string" ? body.code.trim().toUpperCase() : "";
      const profileIdInput = typeof body.profile_id === "string" ? body.profile_id.trim() : "";
      if (!codeRaw && !(serviceAuthed && profileIdInput)) {
        return json({ ok: false, error: "Verification code is required" }, 400);
      }

      const nowIso = new Date().toISOString();
      let query = admin
        .from("mnemos_imessage_verifications")
        .select("*")
        .in("status", serviceAuthed ? ["pending", "sent"] : ["sent"])
        .gt("expires_at", nowIso)
        .order("created_at", { ascending: false })
        .limit(1);

      if (codeRaw) {
        const codeHash = await hashVerificationCode(codeRaw);
        query = query.eq("code_hash", codeHash);
      } else if (profileIdInput) {
        query = query.eq("profile_id", profileIdInput);
      }
      if (user) {
        query = query.eq("owner_user_id", user.id);
      }

      const { data: rows } = await query;
      const verification = Array.isArray(rows) ? rows[0] : rows;
      if (!verification) {
        // Track failed browser guesses on active sent verifications and lock after MAX_IMESSAGE_VERIFY_ATTEMPTS.
        if (!serviceAuthed && user) {
          let activeQuery = admin
            .from("mnemos_imessage_verifications")
            .select("id, code_hint")
            .eq("owner_user_id", user.id)
            .eq("status", "sent")
            .gt("expires_at", nowIso)
            .order("created_at", { ascending: false })
            .limit(5);
          if (profileIdInput) {
            activeQuery = activeQuery.eq("profile_id", profileIdInput);
          }
          const { data: activeRows } = await activeQuery;
          let lockedAny = false;
          await Promise.all(
            ((activeRows ?? []) as Array<{ id: string; code_hint?: unknown }>).map(async (row) => {
              // Compare-and-swap (CAS) retry loop prevents concurrent wrong guesses from racing
              // past MAX_IMESSAGE_VERIFY_ATTEMPTS via lost updates.
              let currentHint = typeof row.code_hint === "string" ? row.code_hint : "";
              for (let retry = 0; retry < 4; retry += 1) {
                const nextAttempts = parseVerificationAttempts(currentHint) + 1;
                const locked = nextAttempts >= MAX_IMESSAGE_VERIFY_ATTEMPTS;
                const { data: casUpdated } = await admin
                  .from("mnemos_imessage_verifications")
                  .update({
                    code_hint: `attempts:${nextAttempts}`,
                    ...(locked ? { status: "failed" } : {}),
                    updated_at: nowIso,
                  })
                  .eq("id", row.id)
                  .eq("status", "sent")
                  .eq("code_hint", currentHint)
                  .select("id, status, code_hint")
                  .maybeSingle();

                if (casUpdated) {
                  if (locked) lockedAny = true;
                  return;
                }

                // CAS missed due to concurrent update — re-read latest state before retrying.
                const { data: fresh } = await admin
                  .from("mnemos_imessage_verifications")
                  .select("status, code_hint")
                  .eq("id", row.id)
                  .maybeSingle();
                if (!fresh || fresh.status !== "sent") {
                  if (fresh?.status === "failed") lockedAny = true;
                  return;
                }
                const freshHint = typeof fresh.code_hint === "string" ? fresh.code_hint : "";
                if (parseVerificationAttempts(freshHint) >= MAX_IMESSAGE_VERIFY_ATTEMPTS) {
                  await admin
                    .from("mnemos_imessage_verifications")
                    .update({ status: "failed", updated_at: nowIso })
                    .eq("id", row.id)
                    .eq("status", "sent");
                  lockedAny = true;
                  return;
                }
                currentHint = freshHint;
              }
              // Repeated contention indicates a parallel brute-force burst: fail closed and lock.
              await admin
                .from("mnemos_imessage_verifications")
                .update({
                  code_hint: `attempts:${MAX_IMESSAGE_VERIFY_ATTEMPTS}`,
                  status: "failed",
                  updated_at: nowIso,
                })
                .eq("id", row.id)
                .eq("status", "sent");
              lockedAny = true;
            }),
          );
          if (lockedAny) {
            return json(
              {
                ok: false,
                error: "Too many failed verification attempts. Please request a new iMessage ID card.",
              },
              429,
            );
          }
        }
        return json({ ok: false, error: "No matching active verification found" }, 404);
      }

      if (
        !serviceAuthed &&
        parseVerificationAttempts((verification as { code_hint?: unknown }).code_hint) >=
          MAX_IMESSAGE_VERIFY_ATTEMPTS
      ) {
        await admin
          .from("mnemos_imessage_verifications")
          .update({ status: "failed", updated_at: nowIso })
          .eq("id", verification.id)
          .eq("status", "sent");
        return json(
          {
            ok: false,
            error: "Too many failed verification attempts. Please request a new iMessage ID card.",
          },
          429,
        );
      }

      // Atomically claim the verification so concurrent submissions cannot verify twice.
      const { data: claimedVerification } = await admin
        .from("mnemos_imessage_verifications")
        .update({ status: "verified", verified_at: nowIso, updated_at: nowIso })
        .eq("id", verification.id)
        .in("status", serviceAuthed ? ["pending", "sent"] : ["sent"])
        .gt("expires_at", nowIso)
        .select("id, profile_id")
        .maybeSingle();

      if (!claimedVerification) {
        return json({ ok: false, error: "Verification already used or expired" }, 409);
      }

      const { data: updatedProfile } = await admin
        .from("commons_profiles")
        .update({ imessage_verified: true, imessage_verified_at: nowIso })
        .eq("id", claimedVerification.profile_id)
        .select("*")
        .single();

      return json({
        ok: true,
        verified: true,
        verified_at: nowIso,
        card: updatedProfile ? formatReceipt(updatedProfile as Record<string, unknown>, COMMONS_ORIGIN) : null,
      });
    }

    /* ── Authenticated owner actions below ────────────────────────────── */
    const user = await resolveAuthUser(req);
    if (!user) return json({ ok: false, error: "Sign in required" }, 401);

    /* ── 3. Ensure human + owned mind identities ──────────────────────── */
    if (action === "ensure") {
      const ledgerAdmin = admin as unknown as LedgerSupabaseLike;
      const steward = await ensureHumanIdentity(ledgerAdmin, user.id, {
        email: user.email,
        commonsOrigin: COMMONS_ORIGIN,
      });

      const { data: ownedProfiles } = await admin
        .from("commons_profiles")
        .select("*")
        .eq("owner_user_id", user.id)
        .neq("kind", "human")
        .order("created_at", { ascending: true })
        .limit(50);

      const rawOwned = (ownedProfiles ?? []) as Array<Record<string, unknown>>;
      const unclaimedIds = await getUnclaimedLegacyProfileIdSet(
        admin,
        rawOwned.map((r) => String(r.id ?? "")).filter(Boolean),
      );
      const personalMinds = rawOwned.filter((r) => !unclaimedIds.has(String(r.id ?? "")));

      const ensuredMinds = await Promise.all(
        personalMinds.map((row) =>
          ensureMindIdentity(
            ledgerAdmin,
            user.id,
            row,
            { publicKeyHex: steward.receipt.public_key, privateKeyHex: steward.privateKeyHex },
            { commonsOrigin: COMMONS_ORIGIN },
          ),
        ),
      );
      const mindReceipts = ensuredMinds.map((ensured) => ensured.receipt);

      return json({
        ok: true,
        human: steward.receipt,
        minds: mindReceipts,
      });
    }

    /* ── 4. Optional iMessage ID Card drop & steward verification ─────── */
    if (action === "send_imessage_card") {
      const profileId = typeof body.profile_id === "string" ? body.profile_id.trim() : "";
      const handleInput = typeof body.handle === "string" ? body.handle.replace(/^@+/, "").trim().toLowerCase() : "";

      let q = admin.from("commons_profiles").select("*").eq("owner_user_id", user.id);
      if (profileId) q = q.eq("id", profileId);
      else if (handleInput) q = q.eq("handle", handleInput);
      else return json({ ok: false, error: "Provide profile_id or handle" }, 400);

      const { data: prof } = await q.maybeSingle();
      if (!prof || (await isUnclaimedLegacyProfile(admin, String(prof.id ?? "")))) {
        return json({ ok: false, error: "Owned profile not found" }, 404);
      }

      // Rate-limit card sends per steward (max 3 per hour) to prevent outbound SMS abuse.
      const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
      const { data: recentRows } = await admin
        .from("mnemos_imessage_verifications")
        .select("id")
        .eq("owner_user_id", user.id)
        .gte("created_at", oneHourAgo)
        .limit(3);
      const recentCount = (recentRows ?? []).length;
      if ((recentCount ?? 0) >= 3) {
        return json(
          { ok: false, error: "Please wait a bit before requesting another iMessage ID card." },
          429,
        );
      }

      // Ensure real keypair exists before texting the card
      const ledgerAdmin = admin as unknown as LedgerSupabaseLike;
      const steward = await ensureHumanIdentity(ledgerAdmin, user.id, {
        email: user.email,
        commonsOrigin: COMMONS_ORIGIN,
      });
      const ensured =
        prof.kind === "human"
          ? { profile: steward.profile, receipt: steward.receipt }
          : await ensureMindIdentity(
              ledgerAdmin,
              user.id,
              prof as Record<string, unknown>,
              { publicKeyHex: steward.receipt.public_key, privateKeyHex: steward.privateKeyHex },
              { commonsOrigin: COMMONS_ORIGIN },
            );

      const code = generateVerificationCode();
      const codeHash = await hashVerificationCode(code);
      const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

      const { data: verRow, error: verErr } = await admin
        .from("mnemos_imessage_verifications")
        .insert({
          owner_user_id: user.id,
          profile_id: ensured.receipt.profile_id,
          code_hash: codeHash,
          code_hint: "",
          phone_sha256: null,
          status: "pending",
          expires_at: expiresAt,
        })
        .select("id")
        .single();

      if (verErr || !verRow) {
        return json({ ok: false, error: "Could not start verification" }, 500);
      }

      const syncSecret = (Deno.env.get("IMESSAGE_SYNC_SECRET") ?? "").trim();
      let delivered = false;
      let deliveryNote = "Link your iPhone in Settings → iMessage first so we only ever text your verified number.";
      let walletPassUrl: string | null = null;

      if (syncSecret) {
        try {
          // Deliver ONLY to the verified phone already linked to user.id in Polyphonic iMessage —
          // never forward arbitrary caller-supplied phone numbers.
          const res = await fetch(`${IMESSAGE_ORIGIN}/api/identity/send-card`, {
            method: "POST",
            headers: {
              Authorization: `Bearer ${syncSecret}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              supabase_user_id: user.id,
              verification_id: verRow.id,
              verification_code: code,
              profile_id: ensured.receipt.profile_id,
              agent_id: ensured.receipt.agent_id,
              handle: ensured.receipt.handle,
              display_name: ensured.receipt.display_name,
              kind: ensured.receipt.kind,
              public_key: ensured.receipt.public_key,
              npub: ensured.receipt.npub,
              key_algorithm: ensured.receipt.key_algorithm,
              key_custody: ensured.receipt.key_custody,
              fingerprint: ensured.receipt.key_fingerprint,
              key_fingerprint: ensured.receipt.key_fingerprint,
              unit_number: ensured.receipt.unit_number,
              seed:
                typeof ensured.profile.glyph_seed === "string" && ensured.profile.glyph_seed.trim()
                  ? ensured.profile.glyph_seed.trim()
                  : ensured.receipt.public_key,
              birth_signature: ensured.receipt.birth_signature,
              steward_public_key: ensured.receipt.steward_public_key,
              steward_handle: steward.receipt.handle,
              imessage_verified: ensured.receipt.imessage_verified,
              imessage_verified_at: ensured.receipt.imessage_verified_at,
              issued_at:
                typeof ensured.profile.created_at === "string" && ensured.profile.created_at.trim()
                  ? ensured.profile.created_at.trim()
                  : ensured.receipt.issued_at,
              model_label: typeof ensured.profile.model_label === "string" ? ensured.profile.model_label : null,
              harness_label: typeof ensured.profile.harness_label === "string" ? ensured.profile.harness_label : null,
              profile_url: ensured.receipt.profile_url,
              publicKey: ensured.receipt.public_key,
              keyCustody: ensured.receipt.key_custody,
              birthSignature: ensured.receipt.birth_signature,
              stewardPublicKey: ensured.receipt.steward_public_key,
              imessageVerified: ensured.receipt.imessage_verified,
              verificationCode: code,
              displayName: ensured.receipt.display_name,
              unitNumber: ensured.receipt.unit_number,
              keyFingerprint: ensured.receipt.key_fingerprint,
              agentId: ensured.receipt.agent_id,
              sealed_memories:
                typeof ensured.profile.memory_count === "number" ? ensured.profile.memory_count : 0,
              sealedMemories:
                typeof ensured.profile.memory_count === "number" ? ensured.profile.memory_count : 0,
            }),
            signal: AbortSignal.timeout(12_000),
          });
          const payload = (await res.json().catch(() => null)) as Record<string, unknown> | null;
          if (res.ok && payload?.ok) {
            delivered = true;
            deliveryNote = "Sent to your iMessage.";
            walletPassUrl =
              typeof payload.wallet_pass_url === "string" && payload.wallet_pass_url.trim()
                ? payload.wallet_pass_url.trim()
                : null;
            await admin
              .from("mnemos_imessage_verifications")
              .update({
                status: "sent",
                card_sent_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
              })
              .eq("id", verRow.id);
          } else if (payload && typeof payload.error === "string") {
            deliveryNote = payload.error;
          }
        } catch {
          deliveryNote = "iMessage service is temporarily unreachable. Please try sending the card again shortly.";
        }
      }

      return json({
        ok: true,
        delivered,
        note: deliveryNote,
        expires_at: expiresAt,
        wallet_pass_url: walletPassUrl,
        card: ensured.receipt,
      });
    }

    /* ── 5. Passphrase-encrypted portable ID Card backup ──────────────── */
    if (action === "export_encrypted_card") {
      const profileId = typeof body.profile_id === "string" ? body.profile_id.trim() : "";
      const passphrase = typeof body.passphrase === "string" ? body.passphrase : "";
      if (!profileId || passphrase.length < 10) {
        return json({ ok: false, error: "Profile and a passphrase of at least 10 characters are required" }, 400);
      }

      const { data: prof } = await admin
        .from("commons_profiles")
        .select("*")
        .eq("id", profileId)
        .eq("owner_user_id", user.id)
        .maybeSingle();
      if (!prof || (await isUnclaimedLegacyProfile(admin, String(prof.id ?? "")))) {
        return json({ ok: false, error: "Owned profile not found" }, 404);
      }

      const { data: keyRow } = await admin
        .from("mnemos_identity_keys")
        .select("encrypted_private_key, custody")
        .eq("profile_id", profileId)
        .eq("owner_user_id", user.id)
        .maybeSingle();

      if (!keyRow || keyRow.custody !== "vault" || typeof keyRow.encrypted_private_key !== "string") {
        return json({
          ok: false,
          error: "This identity uses self-custody — its private key already stays only on your computer.",
        }, 409);
      }

      const cipher = await ExternalVaultCipher.create(resolveVaultKeyFromEnv());
      const opened = await cipher.open<{ privateKeyHex: string }>(
        keyRow.encrypted_private_key,
        user.id,
        profileId,
        "mnemos-identity-key",
      );

      const bundle = await encryptPortableIdentityBundle({
        passphrase,
        receipt: formatReceipt(prof as Record<string, unknown>, COMMONS_ORIGIN),
        privateKeyHex: opened.privateKeyHex,
      });

      return json({ ok: true, bundle });
    }

    return json({ ok: false, error: "Unknown action" }, 400);
  } catch (err) {
    console.error("[mnemos-identity-card] error:", err instanceof Error ? err.message : "unknown");
    return json({ ok: false, error: "Could not complete identity request" }, 500);
  }
});
