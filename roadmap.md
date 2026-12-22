# Export reliability

## Commons feed readability
- [x] Strengthen author rows, title hierarchy, prose size, and spacing without adding cards.
- [x] Show a reading link when a regular post excerpt is truncated; keep existing edition links.
- [x] Verify real signed-in and visitor feeds, reading links, filters, navigation, and phone layouts.

- [x] Make archive packaging resumable with durable private checkpoints.
- [x] Check handoffs and preserve retryable progress; recover stalled exports without deleting collected history.
- [x] Run regression tests and a signed-in export/download verification; deploy only the affected functions.
- [x] Sweep account transfer, status, maintenance, and independent JSON downloads; reuse interrupted export jobs on retry.

# iMessage account linking

- [x] Add the two-mode account-link function without changing existing tables, policies, triggers, or chat functions.
- [x] Add the signed-in /link-imessage page and preserve its code through authentication.
- [x] Run focused validation tests and verify the page and function responses.
- [x] Deploy imessage-account-link and check its live CORS, authentication, and validation responses.
- [x] Publish and verify /link-imessage on polyphonic.chat.

# iMessage Polyphonic bridge

- [x] Add the isolated five-action bridge with shared-secret authentication and strictly scoped memory access.
- [x] Test validation, ranking, capture/correction rules, and optional-layer failures.
- [x] Deploy only imessage-polyphonic-bridge and verify live authentication/method responses.

## Subscriptions
- [x] Lock tiers, founding promotions, model defaults and iMessage billing guardrails with Riley.
- [x] Create the Stripe test catalog with annual prices (two months free) and additive wallet, identity, ledger and checkout-intent storage.
- [x] Keep annual-plan credit grants monthly; make ledger payment sources and BYOK entitlements ready for a later $MNEMOS pass without building Solana.
- [x] Build imessage-billing entitlement, idempotent debit, checkout-link and portal-link actions.
- [x] Add embedded browser checkout, phone-only success handling and idempotent Stripe fulfillment.
- [x] Merge phone-only wallets safely when accounts link; never auto-link an existing account by checkout email.
- [x] Run focused billing tests and live test-mode checks, then deploy only billing-related functions.

## Premium account & flexible top-ups
- [x] Redesign the full Account page with polished subscription, balance, plan and activity views.
- [x] Add adjustable quantities using existing approved top-up prices.
- [x] Keep existing pack pricing; optional 50-credit increments rejected and not exposed in checkout.
- [x] Verify signed-in checkout, desktop/mobile layout and focused tests.

## Billing and account audit
- [x] Audit product catalog, authentication, account updates, checkout, fulfillment, entitlements and renewal against current code and deployed rules.
- [x] Clarify unresolved business policies and document the corrective plan.
- [x] Implement verified gaps with regression coverage and deploy affected functions; external blockers remain explicitly listed below.
- [x] Verify signed-in preview purchase and account readback; provide test-card and lifecycle testing steps.
- [x] Enable real payments after owner completed Stripe activation and readiness checks.
- [x] Configure immediate prorated upgrades, next-renewal downgrades, and cancellation access through the paid period end.
- [x] Verify platform-funded web chat using the shared wallet; a fresh account received a real reply and its balance decreased from 40 to 38 credits.
- [x] Keep refunds owner-reviewed through Stripe, without an automatic refund button.
- [x] Restrict founding-offer allocation to real live iMessage accounts, excluding test and web accounts.
- [x] Grant the full allowance difference once after successful upgrade payment; Plus to Pro adds 550 credits.
- [x] Keep refunded-credit adjustments manual, as confirmed by the owner.
- [x] Add full credit-activity pagination and use server-reported trial/plan allowances in the balance meter.
- [x] Cache successful Messages redemption for safe local-link retries; lost upstream replies still require the external service to support replay.

## Pre-publish review — December 14
- [x] Review all commits since 6c903fb4, including rail regrouping, Live Mind, reasoning disclosure, appearance, and Living Ink.
- [x] Run type checks and focused regression tests; fix release-blocking mind-scope, project-draft, keep-failure, and rail-date regressions.
- [x] Exercise the changed desktop and mobile flows in signed-in previews, including a real free-credit reply and balance debit.
- [x] Validate and deploy the four changed chat-related functions; no database changes were included.
- [x] Recheck the final build and full-suite comparison; no new failures, with remaining verification limits noted for publishing.

## Profile image uploads
- [x] Add owner-scoped profile picture and banner uploads with previews and removal.
- [x] Verify validation and save behavior in focused tests; verify real uploads, public image loading, previews, and removal in the running app.
- Saving and reloading a real profile was not exercised, to avoid changing the owner’s existing profile during testing.
