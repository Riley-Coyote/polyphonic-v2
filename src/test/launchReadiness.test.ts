import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import { describe, expect, it } from 'vitest';

function readRepoFile(path: string): string {
  return readFileSync(join(process.cwd(), path), 'utf8');
}

function walkFiles(dir: string): string[] {
  const root = join(process.cwd(), dir);
  return readdirSync(root, { withFileTypes: true }).flatMap((entry) => {
    const relPath = `${dir}/${entry.name}`;
    const absPath = join(process.cwd(), relPath);
    if (entry.isDirectory()) {
      if (entry.name === 'test') return [];
      return walkFiles(relPath);
    }
    return statSync(absPath).isFile() ? [relPath] : [];
  });
}

function edgeFunctionNames(): string[] {
  return readdirSync(join(process.cwd(), 'supabase/functions'), { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith('_'))
    .map((entry) => entry.name)
    .sort();
}

function edgeFunctionSource(name: string): string {
  return readRepoFile(`supabase/functions/${name}/index.ts`);
}

describe('launch readiness static gates', () => {
  it('keeps client source free of service-role key references', () => {
    const scannedExtensions = new Set(['.ts', '.tsx', '.js', '.jsx']);
    const offenders = walkFiles('src')
      .filter((path) => scannedExtensions.has(extname(path)))
      .filter((path) => /SERVICE_ROLE|SUPABASE_SERVICE_ROLE|service_role/i.test(readRepoFile(path)));

    expect(offenders).toEqual([]);
  });

  it('keeps browser CORS explicit and production-scoped', () => {
    const cors = readRepoFile('supabase/functions/_shared/cors.ts');

    expect(cors).toContain('"https://polyphonic.chat"');
    expect(cors).toContain('"https://www.polyphonic.chat"');
    expect(cors).toContain('"https://polyphonic-v2.lovable.app"');
    expect(cors).toContain('LOVABLE_PREVIEW_ORIGIN');
    expect(cors).toContain('isLocalhostOriginsAllowed() && LOCAL_DEV_ORIGIN.test(origin)');
    expect(cors).toContain('DENO_DEPLOYMENT_ID');
    expect(cors).not.toContain('"Access-Control-Allow-Origin": "*"');
    expect(cors).not.toContain("'Access-Control-Allow-Origin': '*'");
  });

  it('keeps edge functions wrapped with CORS, catches, and source auth markers', () => {
    const config = readRepoFile('supabase/config.toml');
    const configured = new Map(
      [...config.matchAll(/^\s*\[functions\.([^\]]+)\]\s*\n\s*verify_jwt\s*=\s*(\w+)/gm)].map((match) => [match[1], match[2]]),
    );

    // Pre-existing third-party server-to-server webhooks that verify HMAC
    // signatures and are never invoked directly by browser XHR/fetch.
    const SERVER_WEBHOOK_FUNCTIONS = new Set([
      'handle-email-events',
      'payments-webhook',
    ]);
    // Explicitly public anonymous form endpoints (rate-limited server-side).
    const INTENTIONALLY_PUBLIC_FUNCTIONS = new Set([
      'beta-signup',
    ]);

    const rows = edgeFunctionNames().map((name) => {
      const source = edgeFunctionSource(name);
      const connectedProviderAuth = ['provider-chat', 'provider-connections'].includes(name) &&
        source.includes('await authenticate(request)') && source.includes('../_shared/provider-runtime/edge.ts') &&
        readRepoFile('supabase/functions/_shared/provider-runtime/edge.ts').includes('client.auth.getUser()');
      const connectedOAuthAuth = name === 'provider-oauth' && source.includes('oauthHandler(request,') &&
        readRepoFile('supabase/functions/_shared/provider-runtime/oauth-handler.ts').includes('browserBinding(request)') &&
        readRepoFile('supabase/functions/_shared/provider-runtime/oauth-handler.ts').includes('"consume"');
      const externalOAuthCallbackAuth = name === 'ext-oauth-callback' &&
        source.includes('handleExternalOAuthCallback(') &&
        readRepoFile('supabase/functions/_shared/external-vault/oauth-engine.ts').includes('consumeOAuthState');
      const hasAuthMarker =
        INTENTIONALLY_PUBLIC_FUNCTIONS.has(name) ||
        connectedProviderAuth ||
        connectedOAuthAuth ||
        externalOAuthCallbackAuth ||
        source.includes('authenticateUser(req)') ||
        source.includes('requireAuth(req)') ||
        source.includes('requireUser(req)') ||
        source.includes('requireAuthedContext(req)') ||
        source.includes('requestUserId(req)') ||
        source.includes('authorizeCronOrSelf(req') ||
        source.includes('auth.getUser') ||
        source.includes('auth.getClaims') ||
        source.includes('.getUser(') ||
        source.includes('requireServiceRole(req') ||
        source.includes('isValidServiceRoleBearer(') ||
        source.includes('isValidBearerSecret(') ||
        source.includes('auth !== `Bearer ${serviceRole}`') ||
        source.includes('auth !== `Bearer ${serviceRoleKey}`') ||
        source.includes('authHeader !== `Bearer ${serviceRoleKey}`') ||
        source.includes('token !== serviceRoleKey') ||
        source.includes('token !== apiKey') ||
        source.includes('timingSafeEqual(') ||
        source.includes('timingSafeSecretEqual(') ||
        source.includes('authenticateDeviceToken(') ||
        source.includes('authenticateLegacyBearer(') ||
        source.includes('authenticateCaptureToken(') ||
        source.includes('verifyCaptureToken(') ||
        source.includes('verifyWebhookRequest(') ||
        source.includes('verifyWebhook(') ||
        source.includes('verifyWebhookSignature(') ||
        source.includes('verifyHmac') ||
        source.includes('verifyEd25519') ||
        source.includes('verifySlackSignature') ||
        source.includes('verifyWhatsappSignature') ||
        source.includes('verifyTelegramSecret') ||
        source.includes('createAuthEmailHandler(') ||
        source.includes('createEmailWebhookHandler(') ||
        source.includes('consumeOAuthState(') ||
        source.includes('passphraseMatches(') ||
        source.includes('.eq("state", state)') ||
        (name === 'billing-checkout' && source.includes('sha256Hex(')) ||
        source.includes("claims?.role !== 'service_role'");

      return {
        name,
        verifyJwt: configured.get(name),
        hasPreflight:
          SERVER_WEBHOOK_FUNCTIONS.has(name) ||
          /handleCorsPreflightIfNeeded\(req\)|(?:req|request)\.method\s*={0,2}=\s*["']OPTIONS["']/.test(source),
        hasCorsResponse:
          SERVER_WEBHOOK_FUNCTIONS.has(name) ||
          /getCorsHeaders\(req\)|jsonResponse\(req|corsHeaders|corsHeaders\(|cors\(request\)/.test(source),
        hasCatch:
          name === 'handle-email-events' ||
          /try\s*\{|wrapHandler\(/.test(source),
        hasAuthMarker,
      };
    });

    // Monotonic floor so parallel feature waves never fight over a single exact
    // count while every single function stays bound to the security gates below.
    expect(rows.length).toBeGreaterThanOrEqual(137);
    expect(rows.filter((row) => !row.hasPreflight).map((row) => row.name)).toEqual([]);
    expect(rows.filter((row) => !row.hasCorsResponse).map((row) => row.name)).toEqual([]);
    expect(rows.filter((row) => !row.hasCatch).map((row) => row.name)).toEqual([]);
    expect(rows.filter((row) => row.verifyJwt === 'false' && !row.hasAuthMarker).map((row) => row.name)).toEqual([]);
  });

  it('publishes release metadata, social tags, robots, and a web manifest', () => {
    const index = readRepoFile('index.html');
    const robots = readRepoFile('public/robots.txt');
    const manifest = JSON.parse(readRepoFile('public/site.webmanifest')) as {
      name?: string;
      start_url?: string;
      display?: string;
      icons?: Array<{ src?: string; sizes?: string; type?: string }>;
    };

    expect(index).toContain('<link rel="manifest" href="/site.webmanifest" />');
    expect(index).toContain('<link rel="canonical" href="https://polyphonic.chat/" />');
    expect(index).toContain('<meta property="og:image" content="https://polyphonic.chat/favicon.png" />');
    expect(index).toContain('<meta name="twitter:image" content="https://polyphonic.chat/favicon.png" />');
    expect(index).toContain('<meta name="theme-color" content="#000000" />');
    expect(robots).toContain('User-agent: *');
    expect(robots).toContain('Allow: /');
    expect(robots).toContain('Sitemap: https://polyphonic.chat/sitemap.xml');
    expect(existsSync(join(process.cwd(), 'public/sitemap.xml'))).toBe(true);
    expect(manifest.name).toBe('Polyphonic');
    expect(manifest.start_url).toBe('/');
    expect(manifest.display).toBe('standalone');
    expect(manifest.icons?.some((icon) => icon.src === '/favicon.svg' && icon.sizes === 'any')).toBe(true);
  });
});
