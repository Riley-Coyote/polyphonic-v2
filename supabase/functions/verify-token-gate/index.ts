import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';
import nacl from 'npm:tweetnacl@1.0.3';
import bs58 from 'npm:bs58@6.0.0';
import { getCorsHeaders, handleCorsPreflightIfNeeded } from '../_shared/cors.ts';
import { isAnonymousUser } from '../_shared/secret-compare.ts';
import { fetchMnemosBalance, fetchMnemosPrice, meetsTokenGate, TOKEN_GATE_MIN_USD as MIN_USD } from '../_shared/token-gate.ts';

Deno.serve(async (req) => {
  const preflight = handleCorsPreflightIfNeeded(req);
  if (preflight) return preflight;

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) return json(req, { error: 'Missing authorization' }, 401);

    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
      { auth: { persistSession: false } },
    );

    const token = authHeader.replace(/^Bearer\s+/i, '').trim();
    const { data: userData, error: userErr } = await supabase.auth.getUser(token);
    if (userErr || !userData.user) return json(req, { error: 'Invalid session' }, 401);
    if (isAnonymousUser(userData.user)) {
      return json(req, { error: 'Sign in with an account to verify token holdings.' }, 403);
    }
    const userId = userData.user.id;

    const body = await req.json().catch(() => ({}));
    const { walletAddress, signature, nonce } = body as {
      walletAddress?: string;
      signature?: string;
      nonce?: string;
    };

    if (
      typeof walletAddress !== 'string' ||
      typeof signature !== 'string' ||
      typeof nonce !== 'string' ||
      !walletAddress.trim() ||
      !signature.trim() ||
      !nonce.trim()
    ) {
      return json(req, { error: 'walletAddress, signature, and nonce required' }, 400);
    }

    // 1. Validate Ed25519 encoding and exact byte lengths BEFORE touching DB/RPCs.
    let pubkeyBytes: Uint8Array;
    let signatureBytes: Uint8Array;
    try {
      pubkeyBytes = bs58.decode(walletAddress.trim());
      signatureBytes = bs58.decode(signature.trim());
    } catch {
      return json(req, { error: 'Invalid wallet or signature encoding' }, 400);
    }
    if (pubkeyBytes.length !== nacl.sign.publicKeyLength || signatureBytes.length !== nacl.sign.signatureLength) {
      return json(req, { error: 'Invalid wallet public key or Ed25519 signature length' }, 400);
    }

    // 2. Atomically claim & delete nonce BEFORE external Solana RPC/price calls
    //    so concurrent requests cannot replay the same challenge.
    const { data: nonceRow, error: nonceErr } = await supabase
      .from('token_gate_nonces')
      .delete()
      .eq('nonce', nonce.trim())
      .eq('user_id', userId)
      .select('user_id, created_at, message')
      .maybeSingle();
    if (nonceErr || !nonceRow) return json(req, { error: 'Invalid or expired challenge' }, 400);
    const ageMs = Date.now() - new Date(nonceRow.created_at).getTime();
    if (!Number.isFinite(ageMs) || ageMs > 10 * 60 * 1000) {
      return json(req, { error: 'Challenge expired' }, 400);
    }

    // Use the exact message that was signed (stored at issue time)
    const message = (nonceRow as any).message
      ?? `Verify $MNEMOS holding for Polyphonic\n\nNonce: ${nonce}\nIssued: ${new Date(nonceRow.created_at).toISOString()}`;

    // 3. Verify Ed25519 signature
    const messageBytes = new TextEncoder().encode(message);
    const ok = nacl.sign.detached.verify(messageBytes, signatureBytes, pubkeyBytes);
    if (!ok) {
      return json(req, { error: 'Signature verification failed' }, 400);
    }

    // 4. Prevent one wallet from simultaneously unlocking multiple accounts.
    const { data: existingHolder } = await supabase
      .from('token_gate_verifications')
      .select('user_id, expires_at')
      .eq('wallet_address', walletAddress.trim())
      .neq('user_id', userId)
      .gt('expires_at', new Date().toISOString())
      .limit(1)
      .maybeSingle();
    if (existingHolder) {
      return json(req, { error: 'This wallet is already verified on another active account.' }, 409);
    }

    // 5. Fetch SPL balance for $MNEMOS
    const balance = await fetchMnemosBalance(walletAddress.trim());

    // 6. Fetch USD price (cached)
    const price = await fetchMnemosPrice();
    const usdValue = balance * price;
    const shortfall = Math.max(0, MIN_USD - usdValue);
    const allowed = meetsTokenGate(usdValue);

    // 7. Upsert verification if allowed
    if (allowed) {
      const verifiedAt = new Date();
      const expiresAt = new Date(verifiedAt.getTime() + 24 * 60 * 60 * 1000);
      const { error: upsertErr } = await supabase
        .from('token_gate_verifications')
        .upsert({
          user_id: userId,
          wallet_address: walletAddress.trim(),
          balance,
          usd_value: usdValue,
          price_used: price,
          verified_at: verifiedAt.toISOString(),
          expires_at: expiresAt.toISOString(),
        });
      if (upsertErr) {
        console.error('[verify-token-gate] upsert failed', upsertErr);
        return json(req, { error: 'Could not persist verification' }, 500);
      }
    }

    return json(req, { allowed, balance, usdValue, price, shortfall });
  } catch (e) {
    console.error('[verify-token-gate] error', e);
    return json(req, { error: 'Internal server error' }, 500);
  }
});

function json(req: Request, body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...getCorsHeaders(req), 'Content-Type': 'application/json' },
  });
}
