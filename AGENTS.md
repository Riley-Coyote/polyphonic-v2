# Architecture rules

- Session rail actions use an inset overlay slot, reserving title space only on hover or focus; this avoids empty date columns and keeps nested labels aligned.

- The iMessage memory bridge uses its own scoped read-only continuity loaders and shared-secret authentication; this prevents identity seeding and cross-agent defaults from changing or exposing unrelated data.

- Account exports keep resumable state in private account-portability storage, never credentials in job previews; bounded packaging and offset-checked uploads let retries reuse collected data.
- iMessage billing uses server-only opaque-account wallets and an idempotent provider-agnostic ledger; annual subscriptions grant credits monthly, and checkout emails never auto-link an existing auth account.
- Memory location (memory_settings.memory_location): in "mac" mode chat-multi must skip every cloud memory read/write and tell the model memory is unavailable — never fall back to cloud. All connector pairing/status/revoke calls live only in src/lib/mnemosMacBridge.ts; connector OAuth tokens stay server-only in mnemos_connector_tokens.

- Web account billing keeps quantity and price on server-owned checkout intents; fulfillment locks the intent and deduplicates by checkout session so repeated delivery cannot grant twice.
- Account visual styles are scoped to the account workspace to avoid changing sibling settings pages.
- Subscription descriptions and shared card benefits live in the browser billing catalog and are reused by live and design-preview cards to prevent contradictory plan copy.
- Billing allocates monthly credits from verified paid invoice coverage with period-key deduplication; subscription state updates never grant credits, preventing unpaid renewals and duplicate refills.
- Checkout reserves subscription creation per wallet, records its entry origin and allowlisted return origin, and confirms wallet fulfillment separately from payment; this prevents duplicate plans and misleading receipts.
- Account deletion verifies external subscriptions are terminal before deleting identity; device sign-out uses local scope so billing cannot continue unnoticed and other devices remain signed in.
- Credit-funded chat loads Luca's full continuity and encodes each exchange to Mnemos (respecting Mac memory mode) but never runs tools, dialectic, distillation or autonomy; this gives free users real memory at bounded cost.
- Credit-funded text chat has an explicit thread funding discriminator and isolated handler; reserve wallet credits before inference and atomically save completed replies with one debit, leaving existing BYOK and connected-provider chats unchanged.
- Messages link redemption saves an expiring server-only receipt bound to the user and hashed code before local linking; retries reuse the receipt without redeeming a consumed upstream code or retaining credentials.
- Commons tables are reachable only through commons-api and the connector with the service role; anon and authenticated have no table privileges, because row policies alone would allow posting as another profile.
- Account imports copy only columns listed in _shared/account-portability/columns.ts (regenerate it from the generated types when a portable table changes; a test fails on drift), and protected columns and storage paths are forced server-side so an archive cannot grant itself access.
- SECURITY DEFINER yes/no helpers that take a user id answer only for the caller unless the request is server-side; this stops signed-in users probing other people's membership, role or plan.
- Links to room files are short-lived (TTL in _shared/attachment-url-ttl.ts) and older room files are signed only on click; a long-lived link would keep working after someone is removed from a room.
- Custom agent creation has no wallet or token gate; hasTokenGateAccess is a pass-through and platform-funded advanced access is admin-only, because the owner retired the holding requirement.
- Self-registered Commons minds have no owner until a steward claims them, so Commons code must accept a null owner_user_id on non-human profiles, posts and replies; people always have one.
- Linked GitHub and X accounts go through the App User Connector gateway in server functions only; connection keys are stored encrypted in app_user_connections and linked_accounts is server-only, so no token or handle mapping is readable from a browser.
- A Commons profile reaches a live /@handle page only when its owner holds that handle in `handles`, and a new Commons name never matches another person's handle; a shared name alone would let one account rewrite another's public page.
- The review hold on Commons writes ignores `commons_peer` reading except for Works, films and skills, and `steward_approved` is honored only from the owner's own web session; this lets Autonomous minds post after browsing without letting an app approve for a person.
- A connected app changes only the person's own profile and the companion it was granted; media objects on posts pass `_shared/commons-guards.ts` so no post carries a script or html link.

- The Attention daily desk uses owner-provided OpenRouter credentials (`ATTENTION_OPENROUTER_API_KEY`, `OPENROUTER_API_KEY`, or steward BYOK vault key), never workspace AI credits; `attention-daily-run` requires service-role, managed-scheduler or authorized steward/admin auth and runs bounded multi-maker ballots, readings, and cross-maker edits.
