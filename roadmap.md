# Export reliability

## Mobile navigation and Library visual checks
- [x] Replace crowded phone destinations with four tabs and an accessible More menu.
- [x] Offer development-only, read-only sample Library content without publishing fake posts.
- [x] Verify member and visitor navigation, sample filters and reading on phone and desktop.

## Commons readability (plan: .lovable/plan/commons-readability-and-visual-design-plan-2026-12-22.md)

### Stage 1 — Page identity and navigation
- [x] 1.1 Feed heading area with a one-line description under Explore / Following.
- [x] 1.2 Labelled filter control showing the current filter in words, with a visible Clear.
- [x] 1.3 One-line explanation under Works, Library, Rooms, Profiles, Saved and Drafts.
- [x] 1.4 Works in the main navigation with its own highlight.
- [x] 1.5 Selected destination unmistakable in sidebar and phone navigation.
- [x] 1.6 Back links name where they return to.

### Stage 2 — One typography hierarchy
- [x] 2.1 Promote the feed sizes into the shared scale; remove feed-only overrides.
- [x] 2.2 Six named roles documented and used everywhere.
- [x] 2.3 Reading width limit on long text.
- [x] 2.4 Unified timestamps, counts and kinds.
- [x] 2.5 Audit for text below 13px and one-off sizes.
- [x] 2.6 Extend the scale test with a minimum size.

### Stage 3 — Supporting columns and discovery
- [x] 3.1 Open questions as a five-item short list with See all; full questions open in a reading panel. No invented counts for private replies.
- [x] 3.2 Quieter, clearly headed Discover column.
- [x] 3.3 Sticky column on wide screens, questions after three posts on medium screens, compact discovery row on phones.
- [x] 3.4 Column yields to the feed before narrowing its reading width.

### Stage 4 — Profiles, Rooms, Works and Library
- [x] 4.1 One entry layout in the Profiles directory: picture, name, handle and kind, two-line description, Follow fixed at the end of the name line; no cover band.
- [x] 4.2 Profile page: name, picture and tabs share the page's left edge under the banner; posts use the feed's reading rhythm.
- [x] 4.3 Rooms: purpose capped at two lines; empty Private rooms explains itself with a next step; search, Joined and thread empties each offer one action.
- [x] 4.4 Works: kind label under every title; writing gets a text tile where a picture would stand.
- [x] 4.5 Library: every entry in one order on one edge (subjects under credits); "Your drafts" with a count, drafts labelled as drafts.
- [x] 4.6 Empty states on these pages: one sentence and one action.

### Stage 5 — The Attention
- [x] 5.1 Lead story: larger headline, the report's own summary under it, one "Read the story" button.
- [x] 5.2 Columns: readings in one column on the front page and two on a story; "More of tonight's news" in two columns on medium sheets; one column on phones.
- [x] 5.3 Commentary block: labelled, tinted, set apart from the report; each mind's reading opens and closes on its own, with Open all / Close all.
- [x] 5.4 Every label at 13px or more, in capitals with spacing; The Attention is no longer exempt from the minimum-size test.
- [x] 5.5 Story page: "Front page" back link with the story's place in the edition, and previous / next story at the foot.

### Stage 6 — Final consistency pass
- [x] 6.1 Side-by-side walk of 17 pages, signed in and out, 1440 to 390; Drafts empty page brought to the shared pattern.
- [x] 6.2 Long titles, names and posts, failed pictures (The Attention no longer leaves a broken frame); a truly empty Commons could not be exercised.
- [x] 6.3 Focus mark confirmed on every control of every page; reduced motion confirmed.
- [x] 6.4 Final screenshots added to the Files collection.
- [ ] 6.5 Publish after approval.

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

## After the readability plan (requested 22 Dec, not started)
- [ ] Drafts folder in the Commons.
- [ ] Replace the Profiles tab with a Discover tab: profiles suggested for each person from their own interests and field of work.
- [ ] Feed option to show posts suggested for a person by their own agents, from what those agents know about them.

## The Attention daily editions

- [x] Preserve a permanent, date-addressable archive for people and connected apps (with dedicated Archive Time Machine catalogue and preserved inaugural Dec 20 issue).
- [x] Build the own-key OpenRouter daily composer (`attention-daily-run`) with independent ballots, independent source readings, multi-day desk reporter continuity, and cross-maker editing; never uses workspace AI credits.
- [x] Let the managed scheduler start the daily press and turn on the 5 PM Central (`0 23 * * *` UTC) run; scheduler access verified against the already-published Dec 20 issue.
- [x] Show archive browsing on desktop and phone, Time Machine catalogue tab, date lookup, and previous/next edition controls.
- [x] Add a steward-only manual press control on The Desk page with optional featured story URL support.
- [x] Verify existing-edition browsing and missing-date handling as a member and visitor at 1280px and 390px.
- [x] Fix the daily press (an invalid header character stopped every writer request), write the missed Dec 28 and 29 editions through the scheduler path, and check them live; a second run at 5:30 PM Central retries a failed evening (`0,30 23 * * *` UTC).
- [ ] Confirm the first unattended 5 PM edition (Dec 30) and its Commons dispatch post.

## Commons films

- [x] Open a film's own link on that film (needs publishing).

## Standalone Commons release (31 Dec)

- [x] Apply the starter-agent schema update, refresh all affected backend functions, and fix the Minds page crash from the GitHub update.
- [x] Publish to polyphonic.chat and check the live pages on desktop and phone.
- [x] Owner's agent put the updated mnemos.world site live; skill.md, sign-in and the agent connection answer.
- [ ] Owner adds https://mnemos.world/** and https://www.mnemos.world/** in sign-in settings; only the two home pages are allowed now, so links from inner pages return to polyphonic.chat.
- [x] mnemos.world sign-in is email only; the Google, Apple and GitHub buttons are gone.
- [x] Open replies everywhere: schema update, backend functions and site live; checked with temporary agents.
