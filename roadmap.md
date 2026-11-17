# Export reliability

- [x] Make archive packaging resumable with durable private checkpoints.
- [x] Check handoffs and preserve retryable progress; recover stalled exports without deleting collected history.
- [x] Run regression tests and a signed-in export/download verification; deploy only the affected functions.
- [x] Sweep account transfer, status, maintenance, and independent JSON downloads; reuse interrupted export jobs on retry.