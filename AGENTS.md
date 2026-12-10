# Architecture rules

- The iMessage memory bridge uses its own scoped read-only continuity loaders and shared-secret authentication; this prevents identity seeding and cross-agent defaults from changing or exposing unrelated data.

- Account exports keep resumable state in private account-portability storage, never credentials in job previews; bounded packaging and offset-checked uploads let retries reuse collected data.
- iMessage billing uses server-only opaque-account wallets and an idempotent provider-agnostic ledger; annual subscriptions grant credits monthly, and checkout emails never auto-link an existing auth account.
- Memory location (memory_settings.memory_location): in "mac" mode chat-multi must skip every cloud memory read/write and tell the model memory is unavailable — never fall back to cloud. All connector pairing/status/revoke calls live only in src/lib/mnemosMacBridge.ts; connector OAuth tokens stay server-only in mnemos_connector_tokens.
