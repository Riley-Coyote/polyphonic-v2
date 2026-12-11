# iMessage billing API (Stripe test mode)

Endpoint: `POST https://kknchdnrujzheulqzowv.supabase.co/functions/v1/imessage-billing`

Headers:

```text
Authorization: Bearer $IMESSAGE_SYNC_SECRET
Content-Type: application/json
```

`environment` is optional on every action and defaults to `"live"` (real money). Send `"sandbox"` explicitly for testing. `imessage_account_id` is the opaque account identifier shared by all minds on one phone account, never a phone number or agent ID.

## entitlement

Creates the wallet on first use. Account positions 1–50 receive `founding_byok_free: true` and 100 trial credits; 51–150 receive 100; later accounts receive 40. Passing `supabase_user_id` after `/link-imessage` idempotently merges the phone-only wallet into that user's wallet.

Request:

```json
{
  "action": "entitlement",
  "imessage_account_id": "acct_01J...",
  "environment": "sandbox",
  "supabase_user_id": "optional-uuid-after-account-link"
}
```

Response:

```json
{
  "ok": true,
  "plan": "trial | line_pass | starter | plus | pro",
  "status": "trial | active | trialing | past_due | canceled | ...",
  "founding_byok_free": false,
  "monthly_balance": 40,
  "topup_balance": 0,
  "total_balance": 40,
  "byok_allowed": false,
  "drops_allowed": true,
  "default_model": "opus-5.5 | sonnet-5.5",
  "byok_source": "founding_50 | line_pass | paid_plan | mnemos_holder | none"
}
```

Starter and Plus default to `sonnet-5.5`; Trial, Line Pass and Pro default to `opus-5.5`.

## debit

Call only after the reply completes. `turn_id` is globally unique and idempotent. Cost is calculated server-side:

- Sonnet 1 credit; Opus 2 credits.
- Heavy turn adds 1 credit per replying mind.
- Base model + heavy-turn cost is multiplied by `replying_minds` (1–3).
- ElevenLabs voice adds 2; OpenAI TTS adds 1; each AI image adds 2.

Monthly credits are deducted first, then top-up credits. If balance is insufficient, the default response has `ok: false` and charges nothing. With `allow_floor_zero: true`, an in-flight reply charges only the remaining credits and clamps the wallet to zero. `low_balance` is true at 10 credits or fewer.

Request:

```json
{
  "action": "debit",
  "imessage_account_id": "acct_01J...",
  "environment": "sandbox",
  "turn_id": "railway-turn-uuid",
  "breakdown": {
    "model": "opus-5.5",
    "replying_minds": 1,
    "heavy_turn": false,
    "voice": "none",
    "ai_images": 0
  },
  "allow_floor_zero": true
}
```

Response:

```json
{
  "ok": true,
  "already_charged": false,
  "charged": 2,
  "remaining_balance": 38,
  "low_balance": false
}
```

## checkout_link

Price IDs:

- `line_pass_monthly`, `line_pass_yearly`
- `starter_monthly`, `starter_yearly`
- `plus_monthly`, `plus_yearly`
- `pro_monthly`, `pro_yearly`
- `topup_500` ($15, 500 credits), `topup_1000` ($25, 1,000 credits)

Top-ups require an active paid plan or Line Pass (including Founding 50). A new plan checkout while another plan is active returns 409 `subscription_already_active`; use the portal instead. Annual plans grant their credits monthly, never upfront.

Request:

```json
{
  "action": "checkout_link",
  "imessage_account_id": "acct_01J...",
  "environment": "sandbox",
  "price_id": "plus_yearly"
}
```

Response:

```json
{
  "ok": true,
  "checkout_url": "https://polyphonic.chat/billing/checkout?token=opaque-one-time-token",
  "price_id": "plus_yearly",
  "expires_at": "2026-12-10T05:45:00.000Z"
}
```

The link expires after 30 minutes. It opens Polyphonic's embedded Stripe checkout; it is not a Stripe-hosted redirect. The checkout pages must be published before using these URLs outside the preview.

## portal_link

Request:

```json
{
  "action": "portal_link",
  "imessage_account_id": "acct_01J...",
  "environment": "sandbox"
}
```

Response:

```json
{
  "ok": true,
  "portal_url": "https://billing.stripe.com/p/session/..."
}
```

If no Stripe customer exists yet, returns 409:

```json
{ "ok": false, "reason": "no_billing_customer" }
```

## Errors and transport

- 401: `{ "ok": false, "reason": "unauthorized" }`
- 405: `{ "ok": false, "reason": "method_not_allowed" }`
- 400: `{ "ok": false, "reason": "invalid_request", "details": {} }`
- 409 top-up without access: `{ "ok": false, "reason": "active_plan_required" }`

For account-link responses, Railway can include `imessageAccountId` (or `imessage_account_id`) and `environment` so `/link-imessage` merges billing automatically. Alternatively, call `entitlement` with `supabase_user_id` immediately after linking.
