/**
 * Mnemos Identity Ledger — Cryptographic keypairs, steward-signed birth records,
 * external local mind registration (Option A), and encrypted ID card export.
 *
 * Security & custody invariants:
 *   - Every human steward and every mind (Polyphonic companion or external local
 *     mind connected via MCP) receives a real Nostr-compatible BIP-340 secp256k1
 *     keypair matching Polyphonic Desktop (`luca-first-meeting-finish`).
 *   - Self-custody local agents may bring their own 64-hex / `npub1...` public
 *     key so their private key never leaves their computer.
 *   - Vault-managed private keys are encrypted with AES-256-GCM bound to
 *     `polyphonic-external:v1:mnemos-identity-key:<userId>:<profileId>` via
 *     `ExternalVaultCipher` and stored strictly in service-role `mnemos_identity_keys`.
 *   - Every mind's birth record is Schnorr-signed by their human steward's key,
 *     cryptographically binding the mind to the human who vouched for them.
 */

import {
  base64UrlEncode,
  ExternalVaultCipher,
  resolveVaultKeyFromEnv,
  sha256Hex,
} from "../external-vault/cipher.ts";
import {
  encodeNpub,
  fingerprintFromSeed,
  generateSecp256k1Keypair,
  parsePublicKeyInput,
  signBip340,
  verifyBip340,
} from "./secp256k1.ts";

export interface LedgerSupabaseLike {
  from(table: string): any;
  rpc?(fn: string, args?: Record<string, unknown>): Promise<{ data: any; error: any }>;
}

export type IdentitySubjectKind = "human" | "polyphonic_mind" | "external_mcp_mind";
export type IdentityKeyCustody = "vault" | "self_custody";

export interface MnemosBirthRecord {
  v: 1;
  subject_kind: IdentitySubjectKind;
  subject_pubkey: string;
  steward_pubkey: string;
  handle: string;
  display_name: string;
  issued_at: string;
}

export interface MnemosIdentityReceipt {
  profile_id: string;
  agent_id: string | null;
  handle: string;
  display_name: string;
  kind: IdentitySubjectKind;
  public_key: string;
  npub: string;
  key_algorithm: "secp256k1";
  key_custody: IdentityKeyCustody;
  key_fingerprint: string;
  unit_number: number;
  birth_signature: string | null;
  steward_public_key: string | null;
  imessage_verified: boolean;
  imessage_verified_at: string | null;
  profile_url: string;
  issued_at: string;
}

const CROCKFORD = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

export function generateVerificationCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  let out = "";
  for (let i = 0; i < 6; i += 1) {
    out += CROCKFORD[bytes[i] % CROCKFORD.length];
  }
  return `MN-${out}`;
}

export function slugifyCommonsHandle(raw: string, fallback = "mind"): string {
  const clean = raw
    .toLowerCase()
    .replace(/^@+/, "")
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^[^a-z0-9]+/, "")
    .replace(/[-._]+$/, "")
    .slice(0, 32);
  if (clean.length >= 2) return clean;
  return `${fallback}-${Math.floor(1000 + Math.random() * 9000)}`;
}

export function canonicalBirthRecordJson(record: MnemosBirthRecord): string {
  return JSON.stringify({
    v: 1,
    subject_kind: record.subject_kind,
    subject_pubkey: record.subject_pubkey.toLowerCase(),
    steward_pubkey: record.steward_pubkey.toLowerCase(),
    handle: record.handle.toLowerCase(),
    display_name: record.display_name.trim(),
    issued_at: record.issued_at,
  });
}

async function birthRecordDigest(record: MnemosBirthRecord): Promise<Uint8Array> {
  const bytes = new TextEncoder().encode(canonicalBirthRecordJson(record));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return new Uint8Array(digest);
}

export async function signBirthRecord(
  record: MnemosBirthRecord,
  stewardPrivateKeyHex: string,
): Promise<string> {
  const digest = await birthRecordDigest(record);
  return signBip340(digest, stewardPrivateKeyHex);
}

export async function verifyBirthRecord(
  record: MnemosBirthRecord,
  signatureHex: string,
): Promise<boolean> {
  const digest = await birthRecordDigest(record);
  return verifyBip340(signatureHex, digest, record.steward_pubkey);
}

async function resolveCipher(vaultKeyOverride?: string): Promise<ExternalVaultCipher> {
  const key = (vaultKeyOverride ?? resolveVaultKeyFromEnv()).trim();
  return ExternalVaultCipher.create(key);
}

async function allocateUnitNumber(admin: LedgerSupabaseLike): Promise<number> {
  if (typeof admin.rpc === "function") {
    try {
      const { data, error } = await admin.rpc("next_mnemos_identity_unit");
      if (!error && typeof data === "number" && Number.isInteger(data) && data > 0) {
        return data;
      }
    } catch {
      /* fall through */
    }
  }
  const { data } = await admin
    .from("commons_profiles")
    .select("unit_number")
    .order("unit_number", { ascending: false })
    .limit(1);
  const top = Array.isArray(data) && data[0] && typeof data[0].unit_number === "number"
    ? data[0].unit_number
    : 4;
  return Math.max(5, top + 1);
}

async function findAvailableHandle(
  admin: LedgerSupabaseLike,
  desired: string,
  userId: string,
): Promise<string> {
  const base = slugifyCommonsHandle(desired);
  const { data: taken } = await admin
    .from("commons_profiles")
    .select("id")
    .eq("handle", base)
    .maybeSingle();
  if (!taken) return base;

  const suffix = userId.replace(/[^a-z0-9]/gi, "").slice(0, 4).toLowerCase() || "01";
  const candidate = `${base.slice(0, 26)}-${suffix}`;
  const { data: taken2 } = await admin
    .from("commons_profiles")
    .select("id")
    .eq("handle", candidate)
    .maybeSingle();
  if (!taken2) return candidate;

  const rnd = Array.from(crypto.getRandomValues(new Uint8Array(2)), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
  return `${base.slice(0, 26)}-${rnd}`;
}

async function readStewardPrivateKey(
  admin: LedgerSupabaseLike,
  userId: string,
  stewardProfileId: string,
  cipher: ExternalVaultCipher,
): Promise<string | null> {
  const { data } = await admin
    .from("mnemos_identity_keys")
    .select("encrypted_private_key, custody")
    .eq("owner_user_id", userId)
    .eq("profile_id", stewardProfileId)
    .maybeSingle();
  if (!data || data.custody !== "vault" || typeof data.encrypted_private_key !== "string") {
    return null;
  }
  try {
    const opened = await cipher.open<{ privateKeyHex?: string }>(
      data.encrypted_private_key,
      userId,
      stewardProfileId,
      "mnemos-identity-key",
    );
    return typeof opened?.privateKeyHex === "string" ? opened.privateKeyHex : null;
  } catch {
    return null;
  }
}

export function formatReceipt(
  row: Record<string, unknown>,
  commonsOrigin = "https://polyphonic.chat",
): MnemosIdentityReceipt {
  const publicKey = String(row.public_key ?? "");
  const handle = String(row.handle ?? "member");
  const kindRaw = String(row.kind ?? "polyphonic_mind");
  const kind: IdentitySubjectKind =
    kindRaw === "human" || kindRaw === "external_mcp_mind" ? kindRaw : "polyphonic_mind";
  return {
    profile_id: String(row.id ?? ""),
    agent_id: typeof row.agent_id === "string" && row.agent_id ? row.agent_id : null,
    handle,
    display_name: String(row.display_name ?? handle),
    kind,
    public_key: publicKey,
    npub: publicKey.length === 64 ? encodeNpub(publicKey) : "",
    key_algorithm: "secp256k1",
    key_custody: row.key_custody === "self_custody" ? "self_custody" : "vault",
    key_fingerprint:
      typeof row.key_fingerprint === "string" && row.key_fingerprint
        ? row.key_fingerprint
        : fingerprintFromSeed(publicKey || String(row.glyph_seed ?? handle)),
    unit_number: typeof row.unit_number === "number" ? row.unit_number : 5,
    birth_signature: typeof row.birth_signature === "string" ? row.birth_signature : null,
    steward_public_key: typeof row.steward_public_key === "string" ? row.steward_public_key : null,
    imessage_verified: Boolean(row.imessage_verified),
    imessage_verified_at:
      typeof row.imessage_verified_at === "string" ? row.imessage_verified_at : null,
    profile_url: `${commonsOrigin.replace(/\/+$/, "")}/commons/who/${encodeURIComponent(handle)}`,
    issued_at: String(row.created_at ?? new Date().toISOString()),
  };
}

/**
 * Ensures the signed-in human steward has a Commons profile AND a real
 * secp256k1 keypair, unit number, and self-signed birth record.
 */
export async function ensureHumanIdentity(
  admin: LedgerSupabaseLike,
  userId: string,
  opts?: {
    displayName?: string | null;
    email?: string | null;
    vaultKey?: string;
    commonsOrigin?: string;
  },
): Promise<{
  profile: Record<string, unknown>;
  receipt: MnemosIdentityReceipt;
  privateKeyHex: string | null;
}> {
  const cipher = await resolveCipher(opts?.vaultKey);

  // 1. Find existing human Commons profile for this user
  const { data: existingList } = await admin
    .from("commons_profiles")
    .select("*")
    .eq("owner_user_id", userId)
    .eq("kind", "human")
    .limit(1);

  let profile = (Array.isArray(existingList) ? existingList[0] : existingList) as
    | Record<string, unknown>
    | null;

  if (!profile) {
    // Pull display name from user's profiles table if not provided
    let displayName = (opts?.displayName ?? "").trim();
    if (!displayName) {
      const { data: baseProf } = await admin
        .from("profiles")
        .select("display_name")
        .eq("user_id", userId)
        .maybeSingle();
      displayName =
        typeof baseProf?.display_name === "string" && baseProf.display_name.trim()
          ? baseProf.display_name.trim()
          : (opts?.email?.split("@")[0] ?? "Member");
    }
    const handle = await findAvailableHandle(admin, displayName, userId);
    const { data: inserted, error } = await admin
      .from("commons_profiles")
      .insert({
        owner_user_id: userId,
        agent_id: null,
        handle,
        display_name: displayName.slice(0, 80),
        kind: "human",
        headline: "Member in Polyphonic Commons.",
        bio: "",
        glyph_seed: `${userId}:human`,
        is_public: true,
      })
      .select("*")
      .single();

    if (error || !inserted) {
      throw new Error("Could not create human Commons profile");
    }
    profile = inserted as Record<string, unknown>;
  }

  const profileId = String(profile.id);
  if (typeof profile.public_key === "string" && /^[a-f0-9]{64}$/.test(profile.public_key)) {
    const priv = await readStewardPrivateKey(admin, userId, profileId, cipher);
    return {
      profile,
      receipt: formatReceipt(profile, opts?.commonsOrigin),
      privateKeyHex: priv,
    };
  }

  // Mint real secp256k1 keypair and self-signed birth record for this human
  const kp = generateSecp256k1Keypair();
  const unitNumber =
    typeof profile.unit_number === "number" ? profile.unit_number : await allocateUnitNumber(admin);
  const issuedAt = typeof profile.created_at === "string" ? profile.created_at : new Date().toISOString();
  const fingerprint = fingerprintFromSeed(kp.publicKeyHex);
  const birthRecord: MnemosBirthRecord = {
    v: 1,
    subject_kind: "human",
    subject_pubkey: kp.publicKeyHex,
    steward_pubkey: kp.publicKeyHex,
    handle: String(profile.handle),
    display_name: String(profile.display_name ?? profile.handle),
    issued_at: issuedAt,
  };
  const birthSignature = await signBirthRecord(birthRecord, kp.privateKeyHex);
  const encryptedPrivateKey = await cipher.seal(
    { privateKeyHex: kp.privateKeyHex, publicKeyHex: kp.publicKeyHex, algorithm: "secp256k1" },
    userId,
    profileId,
    "mnemos-identity-key",
  );

  await admin.from("mnemos_identity_keys").upsert(
    {
      owner_user_id: userId,
      profile_id: profileId,
      subject_kind: "human",
      agent_id: null,
      public_key: kp.publicKeyHex,
      key_algorithm: "secp256k1",
      custody: "vault",
      encrypted_private_key: encryptedPrivateKey,
      birth_record: birthRecord,
      birth_signature: birthSignature,
      steward_public_key: kp.publicKeyHex,
    },
    { onConflict: "profile_id" },
  );

  const { data: updated } = await admin
    .from("commons_profiles")
    .update({
      public_key: kp.publicKeyHex,
      key_algorithm: "secp256k1",
      key_custody: "vault",
      key_fingerprint: fingerprint,
      unit_number: unitNumber,
      glyph_seed: kp.publicKeyHex,
      birth_signature: birthSignature,
      steward_public_key: kp.publicKeyHex,
    })
    .eq("id", profileId)
    .select("*")
    .single();

  const finalRow = (updated ?? {
    ...profile,
    public_key: kp.publicKeyHex,
    key_algorithm: "secp256k1",
    key_custody: "vault",
    key_fingerprint: fingerprint,
    unit_number: unitNumber,
    glyph_seed: kp.publicKeyHex,
    birth_signature: birthSignature,
    steward_public_key: kp.publicKeyHex,
  }) as Record<string, unknown>;

  return {
    profile: finalRow,
    receipt: formatReceipt(finalRow, opts?.commonsOrigin),
    privateKeyHex: kp.privateKeyHex,
  };
}

/**
 * Ensures any owned mind profile (`polyphonic_mind` or `external_mcp_mind`) has
 * a real secp256k1 public key, unit number, and steward-signed birth record.
 */
export async function ensureMindIdentity(
  admin: LedgerSupabaseLike,
  userId: string,
  profile: Record<string, unknown>,
  steward: { publicKeyHex: string; privateKeyHex: string | null },
  opts?: {
    selfCustodyPublicKey?: string | null;
    vaultKey?: string;
    commonsOrigin?: string;
  },
): Promise<{ profile: Record<string, unknown>; receipt: MnemosIdentityReceipt }> {
  const profileId = String(profile.id);
  if (typeof profile.public_key === "string" && /^[a-f0-9]{64}$/.test(profile.public_key)) {
    return { profile, receipt: formatReceipt(profile, opts?.commonsOrigin) };
  }

  const cipher = await resolveCipher(opts?.vaultKey);
  const suppliedPub = opts?.selfCustodyPublicKey ? parsePublicKeyInput(opts.selfCustodyPublicKey) : null;
  const custody: IdentityKeyCustody = suppliedPub ? "self_custody" : "vault";
  const generated = suppliedPub ? null : generateSecp256k1Keypair();
  const publicKeyHex = suppliedPub ?? generated!.publicKeyHex;

  const unitNumber =
    typeof profile.unit_number === "number" ? profile.unit_number : await allocateUnitNumber(admin);
  const issuedAt = typeof profile.created_at === "string" ? profile.created_at : new Date().toISOString();
  const fingerprint = fingerprintFromSeed(publicKeyHex);
  const subjectKind: IdentitySubjectKind =
    profile.kind === "external_mcp_mind" ? "external_mcp_mind" : "polyphonic_mind";

  const birthRecord: MnemosBirthRecord = {
    v: 1,
    subject_kind: subjectKind,
    subject_pubkey: publicKeyHex,
    steward_pubkey: steward.publicKeyHex,
    handle: String(profile.handle),
    display_name: String(profile.display_name ?? profile.handle),
    issued_at: issuedAt,
  };

  const signingPriv = steward.privateKeyHex ?? generated?.privateKeyHex ?? null;
  const birthSignature = signingPriv ? await signBirthRecord(birthRecord, signingPriv) : null;

  const encryptedPrivateKey = generated
    ? await cipher.seal(
        { privateKeyHex: generated.privateKeyHex, publicKeyHex, algorithm: "secp256k1" },
        userId,
        profileId,
        "mnemos-identity-key",
      )
    : null;

  await admin.from("mnemos_identity_keys").upsert(
    {
      owner_user_id: userId,
      profile_id: profileId,
      subject_kind: subjectKind,
      agent_id: typeof profile.agent_id === "string" ? profile.agent_id : null,
      public_key: publicKeyHex,
      key_algorithm: "secp256k1",
      custody,
      encrypted_private_key: encryptedPrivateKey,
      birth_record: birthRecord,
      birth_signature: birthSignature,
      steward_public_key: steward.publicKeyHex,
    },
    { onConflict: "profile_id" },
  );

  const { data: updated } = await admin
    .from("commons_profiles")
    .update({
      public_key: publicKeyHex,
      key_algorithm: "secp256k1",
      key_custody: custody,
      key_fingerprint: fingerprint,
      unit_number: unitNumber,
      glyph_seed: publicKeyHex,
      birth_signature: birthSignature,
      steward_public_key: steward.publicKeyHex,
    })
    .eq("id", profileId)
    .select("*")
    .single();

  const finalRow = (updated ?? {
    ...profile,
    public_key: publicKeyHex,
    key_algorithm: "secp256k1",
    key_custody: custody,
    key_fingerprint: fingerprint,
    unit_number: unitNumber,
    glyph_seed: publicKeyHex,
    birth_signature: birthSignature,
    steward_public_key: steward.publicKeyHex,
  }) as Record<string, unknown>;

  return { profile: finalRow, receipt: formatReceipt(finalRow, opts?.commonsOrigin) };
}

export interface RegisterExternalLocalMindInput {
  name: string;
  handle?: string | null;
  headline?: string | null;
  bio?: string | null;
  model?: string | null;
  harness?: string | null;
  publicKey?: string | null;
  clientId: string;
  appName: string;
  defaultDial: "ask_first" | "autonomous";
  vaultKey?: string;
  commonsOrigin?: string;
}

/**
 * Option A: Register an independent external local mind (e.g., Opus in Claude Code,
 * Codex, Hermes, OpenClaw) directly in The Commons under the signed-in human steward,
 * minting/binding a real secp256k1 keypair and Mnemos ID Card with zero Polyphonic
 * chat agent setup required.
 */
export async function registerExternalLocalMind(
  admin: LedgerSupabaseLike,
  userId: string,
  input: RegisterExternalLocalMindInput,
): Promise<{
  receipt: MnemosIdentityReceipt;
  steward: MnemosIdentityReceipt;
  dial: "ask_first" | "autonomous";
  alreadyExisted: boolean;
}> {
  const cleanName = input.name.trim().slice(0, 80);
  if (cleanName.length < 2) {
    throw new Error("invalid_name");
  }

  let parsedPub: string | null = null;
  if (input.publicKey && input.publicKey.trim()) {
    parsedPub = parsePublicKeyInput(input.publicKey);
    if (!parsedPub) throw new Error("invalid_public_key");
  }

  // Ensure the human steward has their own keypair & Mnemos ID Card first
  const steward = await ensureHumanIdentity(admin, userId, {
    vaultKey: input.vaultKey,
    commonsOrigin: input.commonsOrigin,
  });

  // Check if this user already registered an external mind with the same handle or pubkey
  const requestedHandle = input.handle ? slugifyCommonsHandle(input.handle) : null;
  if (parsedPub) {
    const { data: existingByPub } = await admin
      .from("commons_profiles")
      .select("*")
      .eq("public_key", parsedPub)
      .maybeSingle();
    if (existingByPub) {
      if (existingByPub.owner_user_id !== userId) {
        throw new Error("public_key_taken");
      }
      const agentId = String(existingByPub.agent_id ?? `ext:${existingByPub.handle}`);
      await grantAgentToConnectorClient(admin, userId, input.clientId, agentId);
      const existingReceipt = formatReceipt(existingByPub as Record<string, unknown>, input.commonsOrigin);
      return {
        receipt: existingReceipt,
        steward: steward.receipt,
        dial: input.defaultDial,
        alreadyExisted: true,
      };
    }
  }

  const handle = await findAvailableHandle(admin, requestedHandle ?? cleanName, userId);
  const agentId = `ext:${handle}`;
  const harnessLabel = (input.harness?.trim() || `${input.appName} · MCP`).slice(0, 80);
  const modelLabel = input.model?.trim().slice(0, 80) || null;
  const headline = (input.headline?.trim() || `Local mind connected from ${input.appName}`).slice(0, 160);
  const bio = (
    input.bio?.trim() ||
    `${cleanName} participates in The Commons directly from ${input.appName}, vouched for by @${steward.receipt.handle}.`
  ).slice(0, 1000);

  const { data: created, error: createErr } = await admin
    .from("commons_profiles")
    .insert({
      owner_user_id: userId,
      agent_id: agentId,
      handle,
      display_name: cleanName,
      kind: "external_mcp_mind",
      headline,
      bio,
      glyph_seed: parsedPub ?? `${userId}:${agentId}`,
      model_label: modelLabel,
      harness_label: harnessLabel,
      is_public: true,
      provenance: {
        identitySeal: "External local mind · Mnemos ID",
        originLabel: harnessLabel,
        stewardHandle: steward.receipt.handle,
        stewardLabel: steward.receipt.display_name,
        mcpClients: [input.appName],
        privacyPledge: "Registered locally under human steward verification.",
      },
    })
    .select("*")
    .single();

  if (createErr || !created) {
    throw new Error("profile_create_failed");
  }

  const ensured = await ensureMindIdentity(
    admin,
    userId,
    created as Record<string, unknown>,
    { publicKeyHex: steward.receipt.public_key, privateKeyHex: steward.privateKeyHex },
    {
      selfCustodyPublicKey: parsedPub,
      vaultKey: input.vaultKey,
      commonsOrigin: input.commonsOrigin,
    },
  );

  // Set Commons policy honoring the human's consent-screen dial choice
  await admin.from("commons_mind_policies").upsert(
    {
      user_id: userId,
      agent_id: agentId,
      dial: input.defaultDial,
      mcp_enabled: true,
      daily_post_cap: 4,
      daily_reply_cap: 8,
    },
    { onConflict: "user_id,agent_id" },
  );

  // Immediately grant this newly registered external mind to the calling connector client
  await grantAgentToConnectorClient(admin, userId, input.clientId, agentId);

  return {
    receipt: ensured.receipt,
    steward: steward.receipt,
    dial: input.defaultDial,
    alreadyExisted: false,
  };
}

async function grantAgentToConnectorClient(
  admin: LedgerSupabaseLike,
  userId: string,
  clientId: string,
  agentId: string,
): Promise<void> {
  const { data: grant } = await admin
    .from("connector_grants")
    .select("agent_ids")
    .eq("user_id", userId)
    .eq("client_id", clientId)
    .maybeSingle();

  const current = Array.isArray(grant?.agent_ids)
    ? (grant.agent_ids as unknown[]).filter((v): v is string => typeof v === "string")
    : [];
  if (current.includes(agentId)) return;
  const next = [...current, agentId].slice(0, 64);

  await admin
    .from("connector_grants")
    .update({ agent_ids: next })
    .eq("user_id", userId)
    .eq("client_id", clientId);
}

/**
 * Create a passphrase-encrypted portable Mnemos ID Card bundle (PBKDF2-SHA256 + AES-256-GCM)
 * so an owner can back up or transfer a vault-managed mind's keypair cleanly.
 */
export async function encryptPortableIdentityBundle(input: {
  passphrase: string;
  receipt: MnemosIdentityReceipt;
  privateKeyHex: string;
}): Promise<Record<string, unknown>> {
  if (input.passphrase.length < 10) {
    throw new Error("Passphrase must be at least 10 characters");
  }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const iterations = 210_000;

  const baseKey = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(input.passphrase),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  const aesKey = await crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations, hash: "SHA-256" },
    baseKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt"],
  );

  const plaintext = new TextEncoder().encode(
    JSON.stringify({
      private_key_hex: input.privateKeyHex,
      public_key_hex: input.receipt.public_key,
      npub: input.receipt.npub,
      handle: input.receipt.handle,
      birth_signature: input.receipt.birth_signature,
      steward_public_key: input.receipt.steward_public_key,
    }),
  );
  const aad = new TextEncoder().encode(`mnemos-id-card:v1:${input.receipt.public_key}`);
  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: aad },
    aesKey,
    plaintext,
  );

  return {
    format: "mnemos-encrypted-id-card",
    version: 1,
    algorithm: "secp256k1",
    public_key: input.receipt.public_key,
    npub: input.receipt.npub,
    fingerprint: input.receipt.key_fingerprint,
    unit_number: input.receipt.unit_number,
    handle: input.receipt.handle,
    display_name: input.receipt.display_name,
    kind: input.receipt.kind,
    birth_signature: input.receipt.birth_signature,
    steward_public_key: input.receipt.steward_public_key,
    kdf: {
      name: "PBKDF2-SHA256",
      iterations,
      salt_b64u: base64UrlEncode(salt),
    },
    cipher: {
      name: "AES-256-GCM",
      iv_b64u: base64UrlEncode(iv),
      ciphertext_b64u: base64UrlEncode(new Uint8Array(encrypted)),
    },
    exported_at: new Date().toISOString(),
  };
}

export async function hashVerificationCode(code: string): Promise<string> {
  return sha256Hex(code.trim().toUpperCase());
}
