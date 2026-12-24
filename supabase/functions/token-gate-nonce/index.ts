import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';
import { getCorsHeaders, handleCorsPreflightIfNeeded } from '../_shared/cors.ts';
import { isAnonymousUser } from '../_shared/secret-compare.ts';

Deno.serve(async (req) => {
  const preflight = handleCorsPreflightIfNeeded(req);
  if (preflight) return preflight;

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return json(req, { error: 'Missing authorization' }, 401);
    }

    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
      { auth: { persistSession: false } },
    );

    const token = authHeader.replace(/^Bearer\s+/i, '').trim();
    const { data: userData, error: userErr } = await supabase.auth.getUser(token);
    if (userErr || !userData.user) {
      return json(req, { error: 'Invalid session' }, 401);
    }
    if (isAnonymousUser(userData.user)) {
      return json(req, { error: 'Sign in with an account to request a verification challenge.' }, 403);
    }
    const userId = userData.user.id;

    // Generate random nonce (32 bytes hex)
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    const nonce = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    const issued = new Date().toISOString();
    const message = `Verify $MNEMOS holding for Polyphonic\n\nNonce: ${nonce}\nIssued: ${issued}`;

    // Cleanup old nonces for this user + insert new
    await supabase.from('token_gate_nonces').delete().eq('user_id', userId);
    const { error: insErr } = await supabase
      .from('token_gate_nonces')
      .insert({ nonce, user_id: userId, message });
    if (insErr) {
      console.error('[token-gate-nonce] insert failed:', insErr);
      return json(req, { error: 'Could not issue verification challenge' }, 500);
    }

    return json(req, { nonce, message });
  } catch (e) {
    console.error('[token-gate-nonce] unexpected error:', e);
    return json(req, { error: 'Internal server error' }, 500);
  }
});

function json(req: Request, body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...getCorsHeaders(req), 'Content-Type': 'application/json' },
  });
}
