# Billing and account audit

## Current implementation

- **Catalog:** four subscriptions with monthly/yearly prices, two fixed-price top-up packs with quantities. The browser displays prices; checkout resolves stable lookup keys through Stripe. The approved prices are unchanged.
- **Authentication:** Account billing verifies each user token server-side. Messages billing requires the shared server secret and an opaque account ID. Checkout links are 30-minute bearer capabilities stored only as hashes. Payment functions deliberately disable gateway JWT checks and authenticate inside their handlers.
- **Gateway:** `_shared/stripe.ts` uses Stripe 22.0.2/API 2026-03-25.dahlia through Lovable's connector gateway, not a direct Stripe secret. Embedded Checkout is used with managed payments. Preview uses test payments; real payments await owner onboarding.
- **Accounts:** server-only wallets are scoped to test/live and can be linked to Messages accounts. Checkout email never links an existing user automatically. Account Settings shows balances and recent ledger entries and opens Stripe's portal.
- **Fulfillment:** signed webhooks reconcile canonical Stripe state and grant quantity-based top-ups idempotently. Monthly credits require verified paid invoice coverage and share a period deduplication key; annual installments refresh lazily within that paid coverage.
- **Usage:** Messages calls entitlement/debit with server-calculated costs and a turn ID. Explicit credit-funded ordinary text chats use the same account wallet, with server-side reservations and atomic reply/debit persistence. Existing API-key and connected-provider chats are preserved. Credit chat is currently unavailable because the shared OpenRouter account returned 402 insufficient-funds responses during real verification.

## Gaps identified at audit start

### Payment and renewal correctness
1. Lazy monthly refill has no paid-period end bound. It can replenish an expired subscription with stale active/past-due state.
2. Subscription changes can grant new-cycle credits before a renewal invoice is paid. Refills and subscription events use different deduplication keys.
3. Subscription snapshots can arrive out of order and overwrite newer state; SQL does not enforce wallet/environment matching.
4. Separate checkout intents can buy duplicate subscriptions. Session idempotency only protects retries of one intent.
5. Delayed-payment failures and expired checkout sessions are not persisted.
6. Subscription checkout may be marked complete before subscription credit fulfillment.
7. Portal capabilities depend on Stripe configuration, not just having a portal link. Plan-change, refund and dispute credit policies are unresolved.

### Checkout and account presentation
8. Preview checkout always returns to the production website.
9. Return screen equates payment received with credits delivered, and always describes an iMessage purchase. Missing links, polling timeout and errors lack recovery controls.
10. Checkout ignores the intent's payment environment and can mount the wrong publishable key. Missing payment configuration can throw during render.
11. Portal return URLs allow arbitrary HTTP(S) origins; Account does not automatically refresh after returning from portal.
12. Non-success responses lose actionable error reasons.
13. Account and Messages top-up eligibility disagree, and Account active-status checks ignore expiry.
14. Credit history is limited to 15 records without pagination. The trial meter assumes 100 credits even for 40-credit trials. Account does not initialize a wallet on a read; this currently avoids assigning founding benefits to ordinary web visitors.

### Account lifecycle and security
15. Deleting an account can leave an external Stripe subscription charging. Account deletion needs billing safeguards and explicit financial-record retention wording.
16. Account Settings lacks email-change, password-recovery and other-session sign-out controls. Device sign-out currently requests global sign-out.
17. Wallet merge must reject a source owned by a different account, preserve coherent customer/subscription fields, and avoid losing paid coverage or replay identity.
18. Phone-only account provisioning and consumed Messages linking codes have partial-failure recovery gaps.
19. Founding promotion uses one global sequence across test/live; disposable test wallets can consume positions. Changing allocation needs a decision about eligibility, not retroactive reassignment.
20. Source checkout contains no matching migration files for the existing billing RPCs; deployed SQL was inspected directly. Corrective migrations must be saved and reproducible.

## Corrective plan

### Phase 1 — independent safeguards
- Validate and persist checkout origin; keep preview purchases in preview and distinguish Account from Messages purchases.
- Make receipt states depend on fulfillment; persist failed/expired outcomes and add retry/readback controls.
- Enforce payment environment, preserve actionable errors, allowlist portal returns, and refresh Account on return.
- Reserve subscription checkout per wallet, enforce environment isolation, and reconcile canonical Stripe state instead of event snapshots.
- Grant monthly credits from verified paid invoice coverage with shared period deduplication; bound annual installments to the paid annual period.
- Protect account deletion from continuing charges and add supported account update/security controls.
- Add regression tests and perform a real Stripe test purchase followed by account balance readback.

### Phase 2 — after owner answers
- Configure upgrade/downgrade timing, proration and same-cycle credit treatment.
- Configure cancellation timing, refund handling and treatment of spent credits/refunds/disputes.
- Confirm whether platform-funded ordinary web chat is part of this release; preserve current API-key chat until decided.
- Resolve founding eligibility and partial-link recovery without silently moving benefits or exposing account data.

### Phase 3 — go live
- Owner connects/activates Stripe and installs the Lovable app on the live account.
- Check live catalog, required webhook events, portal capabilities and payment keys.
- Publish only after preview payment/fulfillment/account checks pass. Preview always remains test mode.

## Preview test checklist

1. Sign in to a disposable account; open Settings → Account → Plans.
2. Buy Plus monthly in the embedded form with `4242 4242 4242 4242`, a future expiry and any three-digit CVC. Fill all required contact/address fields with a coherent country/postal code.
3. Confirm the return stays in preview, waits for fulfillment, then shows success. Return to Account: Plus active, 300 monthly credits, a single grant.
4. Buy two 500-credit packs: subtotal $58 before tax, exactly 1,000 top-up credits added once. Refresh/reopen the receipt; no extra grant.
5. Use `4000 0000 0000 0002` for a declined payment: no plan/credit grant; retry possible. Use `4000 0025 0000 3155` to exercise authentication.
6. Open Manage subscription in a new tab; verify invoice/card controls and approved cancellation/plan-change behavior. Return to Account and verify automatic refresh.
7. Use Stripe test clocks (on a disposable Stripe customer) for renewal/annual installments, failed renewal, end-of-period cancellation and retry ordering; replay webhook delivery to prove no duplicate grant. Do not alter dates on real customers.
8. Check expired/missing checkout links and a paid-but-not-yet-fulfilled receipt; neither may falsely claim delivery.
9. Test email change confirmation, password recovery, device sign-out and other-session sign-out on disposable accounts. Do not delete a real account for testing.
10. Repeat critical screens on mobile and with reduced motion; inspect new console errors.
11. Once the owner funds the shared OpenRouter key, wait one minute and refresh Account. Open Chat with credits, send one Sonnet reply (1 credit) and one Opus reply (2 credits), reload and verify both replies remain and the ledger has one debit per reply. Failed replies must never charge. Until then the action remains unavailable.
12. In the portal upgrade Plus to Pro: pay the prorated invoice and verify exactly 1,100 extra credits, including after webhook replay. Schedule a downgrade and cancellation: access remains through the paid period, with no early downgrade or unpaid refill.

## Implemented corrections and remaining limits

- **Implemented:** payment-environment isolation; origin-safe preview returns; fulfillment-aware receipts with retry; failed/expired checkout outcomes; per-wallet subscription reservations; canonical subscription reconciliation; paid-invoice-only allowances; bounded annual monthly refresh; full-difference paid-upgrade grants; immediate prorated upgrades and renewal-time downgrades; period-end cancellation access; consistent top-up eligibility; protected wallet merges; account deletion blocked while Stripe can still charge; device-specific sign-out; email/password/other-session controls; account refresh after portal; complete activity pagination; server-reported allowance meters; web wallets initialized without founding eligibility; live-Messages-only founding allocation.
- **Refund policy:** owner-approved Stripe refunds do not automatically change balances; the owner reviews and adjusts credits manually. Disputes likewise do not silently delete credits. No automatic refund button was added.
- **Messages recovery:** successful redemption receipts are cached server-side for 24 hours, scoped to the user and hashed code. Local link/merge retries reuse that receipt. A response lost after the external service consumed a code still requires replay/idempotency support from that external service; this application cannot reconstruct the lost response. Failed wallet attachment during new account provisioning remains an explicit account-link requirement, never an unsafe email-based merge.
- **Paid web chat:** isolated ordinary text chat is implemented with Sonnet/Opus and the existing usage rates. It deliberately has no tools, image/voice generation, ensemble or memory processing; those existing API-key and Messages paths are unchanged. Shared provider funds are an external blocker, so its account action stays unavailable and failed attempts leave balances unchanged. A real completed provider reply and debit have not yet been verified.
- **Live payments:** Stripe onboarding is incomplete. Claim/connect the sandbox, complete Stripe activation and install the Lovable app on the live account. Live credentials, live prices/webhooks and readiness must then be verified. The sandbox expires on 8 February 2027 unless claimed.
- **Verified:** a real preview Plus test purchase granted 300 monthly credits; two 500-credit packs charged a $58 subtotal and granted 1,000 top-up credits; the receipt returned to preview; portal opened with no new page errors. Regression tests cover policy and lifecycle rules. SQL tests cover annual monthly grants, unpaid/expired coverage, environment isolation and duplicate checkout. Full clock-based renewal/upgrade/downgrade/cancellation testing remains part of the checklist, not a claimed end-to-end verification.
- **Not published:** the audit changes remain in preview. Do not call this an all-clear security assessment; unrelated findings were not fixed or ignored.
- **Catalog maintenance:** account plan/pack display and SQL allowance/fulfillment values still mirror the server catalog and must change together if prices or allowances change. The account picker displays up to 10 packs, server checkout accepts up to 100, and Messages checkout buys one pack; these intentionally different presentation limits were preserved. The unused 50-credit test price is not offered by any checkout path.
- **Final verification:** 45 focused tests passed. Disposable-account SQL checks passed for two-credit Opus completion, no early/failed charges, replay deduplication, zero-balance rejection, environment isolation, concurrency, 550-credit upgrade deduplication and canceled paid-period access; all test writes rolled back. Signed-in browser checks confirmed Plus/1,300-credit readback, account security controls, Escape dismissal, no mobile horizontal overflow, the unavailable-chat notice and disabled send action, with no page errors. No email-change/reset email was sent, and no account was deleted for verification.

## Findings outside billing
The current security report contains informational guest-access and public-profile-file-listing findings. They were inspected, not changed or ignored. The dependency result is older than the current code, so this is not an all-clear security assessment.