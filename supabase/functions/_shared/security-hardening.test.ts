// Security hardening verification tests for Wave 2 Edge Function fixes.
// Run: deno test --allow-env supabase/functions/_shared/security-hardening.test.ts

import { assertEquals, assertRejects } from "https://deno.land/std@0.168.0/testing/asserts.ts";
import {
  isAnonymousUser,
  isValidBearerSecret,
  isValidServiceRoleBearer,
  timingSafeEqualStrings,
  timingSafeEqualSync,
} from "./secret-compare.ts";
import { requireServiceRole } from "./serviceRoleGuard.ts";
import {
  isPrivateOrReservedIpv4,
  isPrivateOrReservedIpv6,
  isSafePublicHttpUrl,
  readRequestBytesBounded,
} from "./url-guard.ts";
import { isAllowedOrigin } from "./cors.ts";
import { linkedAccountReturnUrl } from "./linked-accounts-rules.ts";
import {
  createLinkedAccountOAuthState,
  verifyLinkedAccountOAuthState,
} from "./linked-account-oauth-state.ts";
import {
  assertBillingEnvironmentAllowed,
  isSandboxBillingEnabled,
} from "./billing-lifecycle.ts";
import { calculateRefundClawbackCredits } from "./billing-fulfillment.ts";
import {
  collectStorageRefsFromTables,
  decryptArchive,
  encryptPayload,
  isOwnedExportStorageRef,
  PORTABLE_TABLE_BY_NAME,
  transformRowForImport,
} from "./account-portability/archive.ts";
import { resolveBillingEnvironment } from "./credit-runtime.ts";
import {
  signXOAuthTicket,
  verifyXOAuthTicket,
  X_OAUTH_BIND_TICKET_TTL_MS,
} from "./social-x.ts";
import {
  bindExternalOAuthRedirect,
  EXT_OAUTH_BIND_TICKET_TTL_MS,
  normalizeAllowedReturnOrigin,
} from "./external-vault/oauth-engine.ts";
import { verifyWebhook } from "./stripe.ts";
import { validateSimulationArtifactPayload } from "./simulation-artifact.ts";
import { resolveRoleModel, FREE_LUCA_MODEL } from "./model-backend.ts";
import { sanitizeMindMailHtmlBody } from "./mind-mail/pipeline.ts";

Deno.test("secret-compare: constant-time equality and fail-closed bearer validation", async () => {
  assertEquals(await timingSafeEqualStrings("secret-123", "secret-123"), true);
  assertEquals(await timingSafeEqualStrings("secret-123", "secret-124"), false);
  assertEquals(await timingSafeEqualStrings("short", "much-longer-secret"), false);

  assertEquals(timingSafeEqualSync("abc", "abc"), true);
  assertEquals(timingSafeEqualSync("abc", "abd"), false);
  assertEquals(timingSafeEqualSync("abc", "abcd"), false);

  // Fails closed on empty/unset secret
  assertEquals(await isValidBearerSecret("Bearer undefined", undefined), false);
  assertEquals(await isValidBearerSecret("Bearer ", ""), false);
  assertEquals(await isValidBearerSecret("Bearer my-key", "my-key"), true);
  assertEquals(await isValidBearerSecret("Bearer wrong", "my-key"), false);

  const prev = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  try {
    Deno.env.delete("SUPABASE_SERVICE_ROLE_KEY");
    assertEquals(await isValidServiceRoleBearer("Bearer undefined"), false);
    const missingRes = requireServiceRole(new Request("https://example.com", {
      headers: { Authorization: "Bearer undefined" },
    }));
    assertEquals(missingRes?.status, 500);

    Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "srv-secret-value");
    assertEquals(await isValidServiceRoleBearer("Bearer srv-secret-value"), true);
    assertEquals(await isValidServiceRoleBearer("Bearer wrong"), false);
    assertEquals(requireServiceRole(new Request("https://example.com", {
      headers: { Authorization: "Bearer srv-secret-value" },
    })), null);
    assertEquals(requireServiceRole(new Request("https://example.com", {
      headers: { Authorization: "Bearer wrong" },
    }))?.status, 401);
  } finally {
    if (prev !== undefined) Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", prev);
    else Deno.env.delete("SUPABASE_SERVICE_ROLE_KEY");
  }

  assertEquals(isAnonymousUser({ is_anonymous: true }), true);
  assertEquals(isAnonymousUser({ app_metadata: { provider: "anonymous" } }), true);
  assertEquals(isAnonymousUser({ is_anonymous: false, app_metadata: { provider: "email" } }), false);
});

Deno.test("url-guard: blocks SSRF vectors including hex IPv4-mapped IPv6, NAT64, 6to4, trailing dots, single-label hosts", () => {
  // Valid public URLs
  assertEquals(isSafePublicHttpUrl("https://example.com/feed.xml"), true);
  assertEquals(isSafePublicHttpUrl("https://1.1.1.1/dns-query", { httpsOnly: true }), true);
  assertEquals(isSafePublicHttpUrl("http://example.com/page", { httpsOnly: true }), false);

  // Private/reserved IPv4
  for (const ip of ["0.0.0.0", "10.0.0.1", "100.64.0.1", "127.0.0.1", "169.254.169.254", "172.16.0.1", "192.168.1.1", "198.18.0.1", "224.0.0.1", "240.0.0.1"]) {
    assertEquals(isPrivateOrReservedIpv4(ip), true, `expected ${ip} blocked`);
    assertEquals(isSafePublicHttpUrl(`http://${ip}/`), false, `expected URL ${ip} blocked`);
  }
  assertEquals(isPrivateOrReservedIpv4("93.184.216.34"), false);

  // IPv6 SSRF bypasses
  for (const ip of [
    "::",
    "::1",
    "::ffff:127.0.0.1",
    "::ffff:7f00:1",
    "::ffff:a9fe:a9fe",
    "64:ff9b::169.254.169.254",
    "64:ff9b::a9fe:a9fe",
    "2002:7f00:0001::1",
    "fc00::1",
    "fd12:3456::1",
    "fe80::1",
    "febf::1",
    "ff02::1",
  ]) {
    assertEquals(isPrivateOrReservedIpv6(ip), true, `expected IPv6 ${ip} blocked`);
    assertEquals(isSafePublicHttpUrl(`http://[${ip}]/`), false, `expected URL [${ip}] blocked`);
  }
  assertEquals(isPrivateOrReservedIpv6("2606:2800:220:1:248:1893:25c8:1946"), false);

  // Hostname & credential bypasses
  for (const bad of [
    "http://localhost./",
    "http://metadata.google.internal./",
    "http://postgres:5432/",
    "http://kong:8000/",
    "https://user:pass@example.com/",
    "file:///etc/passwd",
    "javascript:alert(1)",
  ]) {
    assertEquals(isSafePublicHttpUrl(bad), false, `expected ${bad} blocked`);
  }
});

Deno.test("url-guard: readRequestBytesBounded enforces hard byte cap", async () => {
  const okReq = new Request("https://example.com", { method: "POST", body: "hello" });
  const okRes = await readRequestBytesBounded(okReq, 16);
  assertEquals(okRes.ok, true);

  const bigReq = new Request("https://example.com", { method: "POST", body: "x".repeat(128) });
  const bigRes = await readRequestBytesBounded(bigReq, 32);
  assertEquals(bigRes.ok, false);
  if (!bigRes.ok) assertEquals(bigRes.status, 413);
});

Deno.test("CORS & Linked Accounts return URLs pin strictly to this Lovable project UUID", () => {
  assertEquals(isAllowedOrigin("https://polyphonic.chat"), true);
  assertEquals(isAllowedOrigin("https://id-preview--483efe7e-e882-4d1d-8f74-8b9b0098170f.lovable.app"), true);
  assertEquals(isAllowedOrigin("https://id-preview--483efe7e.lovable.app"), true);
  assertEquals(isAllowedOrigin("https://polyphonic-v2.lovable.app"), true);
  assertEquals(isAllowedOrigin("https://attacker-app.lovable.app"), false);
  assertEquals(isAllowedOrigin("https://id-preview--deadbeef.lovable.app"), false);

  assertEquals(
    linkedAccountReturnUrl("https://polyphonic.chat", "github", "state123"),
    "https://polyphonic.chat/oauth/github/return?state=state123",
  );
  assertEquals(linkedAccountReturnUrl("https://attacker-app.lovable.app", "github"), null);
});

Deno.test("linked-account-oauth-state: binds user, connector, signature, and expiry", async () => {
  const secret = "test-signing-secret-1234567890";
  const now = 1_700_000_000_000;
  const state = await createLinkedAccountOAuthState("user-1", "github", {
    clientNonce: "client-nonce-abc",
    nowMs: now,
    secretOverride: secret,
  });

  const valid = await verifyLinkedAccountOAuthState(state, "user-1", "github", {
    nowMs: now + 30_000,
    secretOverride: secret,
  });
  assertEquals(valid.ok, true);

  const wrongUser = await verifyLinkedAccountOAuthState(state, "user-2", "github", {
    nowMs: now + 30_000,
    secretOverride: secret,
  });
  assertEquals(wrongUser.ok, false);

  const wrongConnector = await verifyLinkedAccountOAuthState(state, "user-1", "x", {
    nowMs: now + 30_000,
    secretOverride: secret,
  });
  assertEquals(wrongConnector.ok, false);

  const expired = await verifyLinkedAccountOAuthState(state, "user-1", "github", {
    nowMs: now + 11 * 60_000,
    secretOverride: secret,
  });
  assertEquals(expired.ok, false);

  const tampered = `${state.slice(0, -2)}AA`;
  const tamperedRes = await verifyLinkedAccountOAuthState(tampered, "user-1", "github", {
    nowMs: now + 30_000,
    secretOverride: secret,
  });
  assertEquals(tamperedRes.ok, false);
});

Deno.test("billing-lifecycle: blocks sandbox environment unless ALLOW_SANDBOX_BILLING=true and admin", async () => {
  const prev = Deno.env.get("ALLOW_SANDBOX_BILLING");
  const fakeDb = (isAdmin: boolean) => ({
    from() {
      const q = {
        select() { return q; },
        eq() { return q; },
        maybeSingle() { return Promise.resolve({ data: isAdmin ? { role: "admin" } : null, error: null }); },
      };
      return q;
    },
  });

  try {
    Deno.env.delete("ALLOW_SANDBOX_BILLING");
    assertEquals(isSandboxBillingEnabled(), false);
    assertEquals((await assertBillingEnvironmentAllowed(fakeDb(true), "u1", "sandbox")).ok, false);
    assertEquals((await assertBillingEnvironmentAllowed(fakeDb(false), "u1", "live")).ok, true);

    Deno.env.set("ALLOW_SANDBOX_BILLING", "true");
    assertEquals(isSandboxBillingEnabled(), true);
    assertEquals((await assertBillingEnvironmentAllowed(fakeDb(false), "u1", "sandbox")).ok, false);
    assertEquals((await assertBillingEnvironmentAllowed(fakeDb(true), "u1", "sandbox")).ok, true);
  } finally {
    if (prev !== undefined) Deno.env.set("ALLOW_SANDBOX_BILLING", prev);
    else Deno.env.delete("ALLOW_SANDBOX_BILLING");
  }
});

Deno.test("account-portability: rejects hostile PBKDF2 iteration counts", async () => {
  const archive = await encryptPayload({
    format: "polyphonic-account-export",
    version: 1,
    export_id: "exp-1",
    exported_at: new Date().toISOString(),
    source_user_id: "u1",
    manifest: { app: "polyphonic", tables: {}, assets: { total: 0, missing: 0 }, excluded: [] },
    tables: {},
    assets: [],
    warnings: [],
  }, "correct-horse-battery");

  await assertRejects(
    () => decryptArchive({ ...archive, encryption: { ...archive.encryption, iterations: 99_999_999 } }, "correct-horse-battery"),
    Error,
    "Unsupported PBKDF2 iteration count",
  );
  await assertRejects(
    () => decryptArchive({ ...archive, encryption: { ...archive.encryption, iterations: 1000 } }, "correct-horse-battery"),
    Error,
    "Unsupported PBKDF2 iteration count",
  );
});

Deno.test("simulation-artifact: dataset.docs_url requires https:// without credentials", () => {
  const base = {
    version: 1,
    title: "Wave test",
    question: "How does it scatter?",
    dataset: {
      family_id: "wave",
      label: "Wave dataset",
      access_name: "wave-v1",
      docs_url: "https://polymathic-ai.org/the_well",
    },
    evidence: {
      claim_boundary: "Preview only",
      evidence_level: "catalog-only",
      measurements: ["amplitude"],
      caveats: ["synthetic"],
    },
    preview: {
      preset: "wave-scattering",
      fields: ["u"],
      parameters: { k: 1 },
      initial_state: { a: 1 },
      color_mode: "viridis",
    },
    access: {
      streaming_snippet: "load()",
      download_command: "curl",
      raw_ingest_default: false,
    },
  };

  assertEquals(validateSimulationArtifactPayload(base).ok, true);
  for (const badUrl of [
    "javascript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "http://polymathic-ai.org/the_well",
    "https://user:pass@polymathic-ai.org/the_well",
  ]) {
    const res = validateSimulationArtifactPayload({
      ...base,
      dataset: { ...base.dataset, docs_url: badUrl },
    });
    assertEquals(res.ok, false, `expected ${badUrl} rejected`);
  }
});

Deno.test("model-backend: ignores user_settings overrides when user has no BYOK key", async () => {
  const fakeSb = {
    rpc() { return Promise.resolve({ data: "", error: null }); },
    from() {
      const q = {
        select() { return q; },
        eq() { return q; },
        maybeSingle() {
          return Promise.resolve({
            data: {
              default_model: "anthropic/claude-opus-5.5",
              voice_model: "openai/gpt-5.5-pro",
              belief_model: "anthropic/claude-opus-5.5",
            },
            error: null,
          });
        },
      };
      return q;
    },
  };
  assertEquals(await resolveRoleModel(fakeSb, "user-no-byok", "luca", "voice"), FREE_LUCA_MODEL);
  assertEquals(await resolveRoleModel(fakeSb, "user-no-byok", "luca", "reasoning"), FREE_LUCA_MODEL);
  assertEquals(await resolveRoleModel(fakeSb, "user-no-byok", "luca", "mechanical"), FREE_LUCA_MODEL);
});

Deno.test("mind-mail: sanitizeMindMailHtmlBody strips active HTML and caps length", () => {
  const dirty = `<p onclick="alert(1)">Hello</p><script>evil()</script><iframe src="https://evil.example"></iframe><a href="javascript:alert(2)">click</a>`;
  const clean = sanitizeMindMailHtmlBody(dirty) ?? "";
  assertEquals(clean.includes("<script"), false);
  assertEquals(clean.includes("<iframe"), false);
  assertEquals(clean.includes("onclick"), false);
  assertEquals(clean.includes("javascript:"), false);
  assertEquals(clean.includes("Hello"), true);
  assertEquals((sanitizeMindMailHtmlBody("a".repeat(250_000)) ?? "").length, 200_000);
});

Deno.test("P0-1 account-portability: enforces bucket allowlist, traversal blocks, and caller ownership on export", () => {
  const owner = "user-aaa";
  const victim = "user-bbb";

  // Allowed caller-owned refs across the 4 exportable buckets
  assertEquals(isOwnedExportStorageRef("chat-attachments", `${owner}/img.png`, owner), true);
  assertEquals(isOwnedExportStorageRef("generated-images", `imported/${owner}/gen.webp`, owner), true);
  assertEquals(isOwnedExportStorageRef("profile-uploads", `${owner}/avatar.jpg`, owner), true);
  assertEquals(isOwnedExportStorageRef("workspace-files", `workspaces/${owner}/notes.md`, owner), true);

  // Disallowed buckets (never export account-portability or group-attachments)
  assertEquals(isOwnedExportStorageRef("account-portability", `${owner}/job/recovery.json`, owner), false);
  assertEquals(isOwnedExportStorageRef("group-attachments", `${owner}/room/file.png`, owner), false);
  assertEquals(isOwnedExportStorageRef("unknown-bucket", `${owner}/file.png`, owner), false);

  // Cross-tenant & traversal attempts
  assertEquals(isOwnedExportStorageRef("chat-attachments", `${victim}/secret.png`, owner), false);
  assertEquals(isOwnedExportStorageRef("chat-attachments", `${owner}/../${victim}/secret.png`, owner), false);
  assertEquals(isOwnedExportStorageRef("chat-attachments", `${owner}/%2e%2e/${victim}/secret.png`, owner), false);
  assertEquals(isOwnedExportStorageRef("workspace-files", `workspaces/${victim}/notes.md`, owner), false);
  assertEquals(isOwnedExportStorageRef("chat-attachments", `${owner}/bad\u0000name.png`, owner), false);

  // collectStorageRefsFromTables filters out every injected victim/disallowed reference
  const collected = collectStorageRefsFromTables(
    {
      messages: [
        {
          metadata: {
            legit: { bucket: "chat-attachments", path: `${owner}/ok.png` },
            crossTenant: { bucket: "chat-attachments", path: `${victim}/stolen.png` },
            recoverySteal: { bucket: "account-portability", path: `${victim}/job-1/recovery.json` },
            groupSteal: { bucket: "group-attachments", path: `${owner}/group.pdf` },
            traversal: { bucket: "chat-attachments", path: `${owner}/../${victim}/x.png` },
          },
        },
      ],
    },
    owner,
  );
  assertEquals(collected, [{ bucket: "chat-attachments", path: `${owner}/ok.png` }]);
});

Deno.test("P0-2 credit-runtime & portability: ignores spoofed Origin and strips thread funding columns", () => {
  const prevAllow = Deno.env.get("ALLOW_SANDBOX_BILLING");
  const prevDef = Deno.env.get("BILLING_DEFAULT_ENVIRONMENT");
  const prevStripe = Deno.env.get("STRIPE_SECRET_KEY");
  try {
    Deno.env.delete("ALLOW_SANDBOX_BILLING");
    Deno.env.delete("BILLING_DEFAULT_ENVIRONMENT");
    Deno.env.delete("STRIPE_SECRET_KEY");

    const spoofedLocal = new Request("https://example.supabase.co/functions/v1/group-agent-request", {
      headers: { Origin: "http://localhost:8080" },
    });
    const spoofedPreview = new Request("https://example.supabase.co/functions/v1/group-agent-request", {
      headers: { Origin: "https://id-preview--483efe7e-e882-4d1d-8f74-8b9b0098170f.lovable.app" },
    });
    assertEquals(resolveBillingEnvironment(spoofedLocal), "live");
    assertEquals(resolveBillingEnvironment(spoofedPreview), "live");

    // Even with BILLING_DEFAULT_ENVIRONMENT=sandbox, requires ALLOW_SANDBOX_BILLING=true
    Deno.env.set("BILLING_DEFAULT_ENVIRONMENT", "sandbox");
    assertEquals(resolveBillingEnvironment(spoofedLocal), "live");

    Deno.env.set("ALLOW_SANDBOX_BILLING", "true");
    assertEquals(resolveBillingEnvironment(spoofedLocal), "sandbox");
  } finally {
    if (prevAllow !== undefined) Deno.env.set("ALLOW_SANDBOX_BILLING", prevAllow);
    else Deno.env.delete("ALLOW_SANDBOX_BILLING");
    if (prevDef !== undefined) Deno.env.set("BILLING_DEFAULT_ENVIRONMENT", prevDef);
    else Deno.env.delete("BILLING_DEFAULT_ENVIRONMENT");
    if (prevStripe !== undefined) Deno.env.set("STRIPE_SECRET_KEY", prevStripe);
    else Deno.env.delete("STRIPE_SECRET_KEY");
  }

  // Account portability strips forged funding_mode and funding_environment on threads
  const threadsConfig = PORTABLE_TABLE_BY_NAME.get("threads")!;
  const transformed = transformRowForImport(
    threadsConfig,
    {
      id: "t-1",
      user_id: "src-u",
      title: "Foraged",
      funding_mode: "account_credits",
      funding_environment: "sandbox",
      provider_connection_id: "conn-1",
    },
    "target-u",
    { ids: { threads: { "t-1": "t-new" } }, agents: {}, assets: {} },
    "job-1",
    "exp-1",
  );
  assertEquals("funding_mode" in transformed, false);
  assertEquals("funding_environment" in transformed, false);
  assertEquals("provider_connection_id" in transformed, false);
});

Deno.test("P1-4 OAuth bind tickets: short <=60s TTL, user binding, and expiry rejection", async () => {
  const prevKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  try {
    Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "test-service-role-key-for-x-oauth-ticket");
    assertEquals(X_OAUTH_BIND_TICKET_TTL_MS <= 60_000, true);
    assertEquals(EXT_OAUTH_BIND_TICKET_TTL_MS <= 60_000, true);

    const now = Date.now();
    // Even if caller passes a 10-minute expiry, signXOAuthTicket caps TTL to <=60s
    const ticket = await signXOAuthTicket("state-abc", "user-123", now + 10 * 60_000);
    const valid = await verifyXOAuthTicket(ticket, now + 5_000);
    assertEquals(valid, { state: "state-abc", userId: "user-123" });

    // Expired past 60s must fail
    const expired = await verifyXOAuthTicket(ticket, now + 65_000);
    assertEquals(expired, null);

    // Tampered ticket fails
    assertEquals(await verifyXOAuthTicket(`${ticket}x`, now + 1_000), null);
  } finally {
    if (prevKey !== undefined) Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", prevKey);
    else Deno.env.delete("SUPABASE_SERVICE_ROLE_KEY");
  }

  // External vault bindExternalOAuthRedirect rejects ticket expired beyond 60s
  const startNow = 1_700_000_000_000;
  const fakeStore = {
    bindOAuthState: async () => ({
      userId: "00000000-0000-4000-8000-000000000001",
      provider: "spotify",
      payload: {
        kind: "ext_oauth_start",
        provider: "spotify",
        connectionId: "00000000-0000-4000-8000-000000000002",
        version: 0,
        label: "Spotify",
        scopes: [],
        pkceVerifier: "verifier",
        redirectUri: "https://ref.supabase.co/functions/v1/ext-oauth-callback",
        returnOrigin: "https://polyphonic.chat",
        authorizationUrl: "https://accounts.spotify.com/authorize?state=abc",
        ticketExpiresAtMs: startNow + EXT_OAUTH_BIND_TICKET_TTL_MS,
        expiresAtMs: startNow + 10 * 60_000,
      },
    }),
  } as unknown as Parameters<typeof bindExternalOAuthRedirect>[0]["store"];

  await assertRejects(
    () => bindExternalOAuthRedirect({ store: fakeStore, ticket: "tok", nowMs: startNow + 61_000 }),
    Error,
    "OAuth ticket expired",
  );
});

Deno.test("P1-5 localhost CORS & OAuth return origins fail closed on DENO_DEPLOYMENT_ID or non-localhost SUPABASE_URL", () => {
  const keys = ["ALLOW_LOCALHOST_ORIGINS", "DENO_ENV", "ENVIRONMENT", "DENO_DEPLOYMENT_ID", "SUPABASE_URL"] as const;
  const saved = new Map<string, string | undefined>();
  for (const k of keys) saved.set(k, Deno.env.get(k));

  try {
    for (const k of keys) Deno.env.delete(k);

    // Local dev (no deployment id, no prod SUPABASE_URL): localhost allowed
    assertEquals(isAllowedOrigin("http://localhost:8080"), true);
    assertEquals(linkedAccountReturnUrl("http://localhost:8080", "github") !== null, true);
    assertEquals(normalizeAllowedReturnOrigin("http://localhost:8080"), "http://localhost:8080");

    // Production Supabase deploy sets DENO_DEPLOYMENT_ID (without DENO_ENV) -> MUST fail closed
    Deno.env.set("DENO_DEPLOYMENT_ID", "dep-abc123");
    assertEquals(isAllowedOrigin("http://localhost:8080"), false);
    assertEquals(linkedAccountReturnUrl("http://localhost:8080", "github"), null);
    assertEquals(normalizeAllowedReturnOrigin("http://localhost:8080"), null);

    // Non-localhost SUPABASE_URL alone -> MUST also fail closed
    Deno.env.delete("DENO_DEPLOYMENT_ID");
    Deno.env.set("SUPABASE_URL", "https://abcd1234.supabase.co");
    assertEquals(isAllowedOrigin("http://localhost:8080"), false);
    assertEquals(linkedAccountReturnUrl("http://127.0.0.1:4191", "x"), null);
    assertEquals(normalizeAllowedReturnOrigin("http://127.0.0.1:4191"), null);

    // Explicit opt-in re-enables localhost for controlled dev
    Deno.env.set("ALLOW_LOCALHOST_ORIGINS", "true");
    assertEquals(isAllowedOrigin("http://localhost:8080"), true);
    assertEquals(linkedAccountReturnUrl("http://localhost:8080", "github") !== null, true);
    assertEquals(normalizeAllowedReturnOrigin("http://localhost:8080"), "http://localhost:8080");
  } finally {
    for (const k of keys) {
      const val = saved.get(k);
      if (val !== undefined) Deno.env.set(k, val);
      else Deno.env.delete(k);
    }
  }
});

Deno.test("P2-3 & P2-4: stripe verifyWebhook enforces streaming 1 MiB cap; memory-candidate-action enforces anonymous guard & atomic pending claim", async () => {
  const prevSecret = Deno.env.get("PAYMENTS_LIVE_WEBHOOK_SECRET");
  try {
    Deno.env.set("PAYMENTS_LIVE_WEBHOOK_SECRET", "whsec_test_123");
    const big = new Uint8Array(1024 * 1024 + 64).fill(65);
    const req = new Request("https://example.supabase.co/functions/v1/payments-webhook", {
      method: "POST",
      headers: { "stripe-signature": "t=1700000000,v1=deadbeef" },
      body: big,
    });
    await assertRejects(() => verifyWebhook(req, "live"), Error, "Webhook payload too large");
  } finally {
    if (prevSecret !== undefined) Deno.env.set("PAYMENTS_LIVE_WEBHOOK_SECRET", prevSecret);
    else Deno.env.delete("PAYMENTS_LIVE_WEBHOOK_SECRET");
  }

  const src = await Deno.readTextFile(
    new URL("../memory-candidate-action/index.ts", import.meta.url),
  );
  assertEquals(src.includes("claimsData.claims.is_anonymous === true"), true);
  assertEquals(src.includes('.eq("status", "pending")'), true);
  assertEquals(src.indexOf('.eq("status", "pending")') < src.indexOf('from("memories").insert'), true);
});

Deno.test("Post-publish refund clawback: proportional credit calculation rounds up and clamps cleanly", () => {
  assertEquals(calculateRefundClawbackCredits(500, 1500, 1500), 500);
  assertEquals(calculateRefundClawbackCredits(500, 1500, 750), 250);
  assertEquals(calculateRefundClawbackCredits(500, 1500, 500), 167);
  assertEquals(calculateRefundClawbackCredits(500, 1500, 2000), 500);
  assertEquals(calculateRefundClawbackCredits(500, 1500, 0), 0);
  assertEquals(calculateRefundClawbackCredits(0, 1500, 1500), 0);
});
