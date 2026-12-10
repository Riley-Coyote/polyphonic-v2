# Export reliability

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
- [ ] Decide tiers/prices with Riley, then create plans, checkout, plan management, usage limits, iMessage upgrade link
