# Lovable Supabase Handoff

Date: 2026-06-13
Branch: `codex/tara-bug-sweep`

This file tracks production-only work that must be done through Lovable because the Supabase project is managed there. Keep this file updated whenever local code creates a deployment, environment, SQL, cron, or data-cleanup requirement.

## Prompt Queue

### 1. Deploy the Tara bug-sweep edge function changes

Prompt Lovable:

```text
Please apply the Supabase migration and deploy the edge function changes from branch codex/tara-bug-sweep for Polyphonic.

Migration to apply first. This adds journal provenance columns and refreshes the journal trigger_type check so both post_conversation and the older post-conversation spelling are accepted:
- supabase/migrations/20260613000000_journal_entry_provenance.sql

Important functions/shared modules to deploy:
- supabase/functions/agent-forge/index.ts
- supabase/functions/journal-cron/index.ts
- supabase/functions/journal-write/index.ts
- supabase/functions/luca-pulse/index.ts
- supabase/functions/_shared/agent-scope.ts
- supabase/functions/_shared/continuity/write.ts

After deployment, please confirm the migration applied and share deployed function versions/log timestamps for agent-forge, journal-cron, journal-write, and luca-pulse.
```

### 2. Verify production environment variables

Prompt Lovable:

```text
Please check the Polyphonic Supabase edge function environment and confirm these are configured for production:
- SUPABASE_URL
- SUPABASE_SERVICE_ROLE_KEY
- SUPABASE_ANON_KEY
- OPENROUTER_API_KEY or the currently used OpenRouter secret
- MEMORY_AUGMENTATION_ENABLED=true
- CRON_SECRET or the currently used scheduled-job secret
- ELEVENLABS_API_KEY, if voice test playback should work

Do not reveal secret values. Just confirm present/missing and update missing ones.
```

### 2b. Deploy Luca private beta download gate

Prompt Lovable:

```text
Please deploy the new public edge function `luca-download` for the Polyphonic website and confirm it is configured with JWT verification disabled from `supabase/config.toml`.

Required private beta secrets:
- LUCA_DOWNLOAD_PASSPHRASE
- LUCA_DOWNLOAD_FILE_NAME, optional
- LUCA_DOWNLOAD_DISABLED, optional emergency pause switch (`true` disables downloads)

Preferred private-storage delivery:
- Upload the latest notarized Luca Apple Silicon DMG to a private Supabase Storage bucket.
- Set LUCA_DOWNLOAD_STORAGE_BUCKET and LUCA_DOWNLOAD_STORAGE_PATH.
- Confirm SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are present so the function can create 15-minute signed URLs.

Fallback delivery if private storage is not ready:
- Set LUCA_DOWNLOAD_URL to the hosted DMG URL.

Do not reveal secret values. Confirm only present/missing and the function deployment timestamp.
```

### 2c. Deploy agent X/social connection and autopilot functions

Prompt Lovable:

```text
Please deploy and verify the Polyphonic agent X/social edge-function slice.

Functions to deploy:
- supabase/functions/agent-social-x-oauth-start
- supabase/functions/agent-social-x-oauth-callback
- supabase/functions/agent-social-x-channel
- supabase/functions/agent-social-x-autopilot
- shared module supabase/functions/_shared/social-x.ts

Migration/cron to apply:
- supabase/migrations/20260629113000_agent_social_x_autopilot_cron.sql

Required secrets:
- X_CLIENT_ID
- SOCIAL_TOKEN_ENCRYPTION_KEY

Optional secrets:
- X_CLIENT_SECRET, if the X app is configured as confidential
- X_REDIRECT_URI, if production should override the default edge-function callback URL

Please confirm only present/missing, not secret values. After deployment, confirm:
- OAuth start returns an authorization URL.
- OAuth callback can store encrypted credentials.
- agent-social-x-channel can read channel health for an authenticated user.
- agent-social-x-autopilot respects policy/approval gates and either creates a draft or reports a clear blocked/skipped reason.
- recent cron/job logs for agent-social-x-autopilot show no repeated failures.
```

### 3. Verify scheduled jobs and logs

Prompt Lovable:

```text
Please verify that Polyphonic scheduled jobs are running successfully after the deployment:
- journal-cron
- luca-pulse
- hypomnema-gate / hypomnema-write path, if enabled
- mnemos-dialectic / mnemos-consolidate path, if enabled

Please report recent successful run times and any errors from the function logs.
```

### 4. Run old mislabel audit and cleanup

Files:
- supabase/audits/agent-mislabel-audit.sql
- supabase/repairs/20260613_agent_mislabel_repair.sql

Prompt Lovable:

```text
Please run supabase/audits/agent-mislabel-audit.sql first and share the result counts before making changes.

If the required-column check reports missing journal_entries.source_conversation_id or journal_entries.source_context, or if journal-write logs show trigger_type constraint failures for post_conversation, apply supabase/migrations/20260613000000_journal_entry_provenance.sql first and rerun the audit.

After Riley approves the audit counts, run supabase/repairs/20260613_agent_mislabel_repair.sql to fix high-confidence old agent_id mislabels.

Do not delete rows. The repair SQL should only update rows with direct provenance and should leave style-only/name-marker candidates for manual review.
```

## Current Local Fixes That Need Production Confirmation

- Import timeouts should stay in background profiling instead of marking the import failed.
- Journal entries should open into a detail dialog with full body and metadata.
- Notifications and activity drawers should filter to the active agent.
- Custom agents should have memory read/write enabled by default in visible settings.
- Custom agents can run inner-life journal/dream/reflection gates when enabled.
- Proactive outreach remains gated separately by `proactive_autonomy`.
- `luca-pulse` queued work should preserve `agent_id` instead of defaulting activity to Luca.
- Non-observer custom agents can queue dialectic/belief work.

### 5. Deploy Polyphonic Mnemos repair contracts

Prompt Lovable:

```text
Please deploy the Polyphonic Mnemos repair slice.

Apply this migration first:
- supabase/migrations/20260704120000_mnemos_repair_contracts.sql

Deploy these edge functions/shared modules:
- supabase/functions/_shared/mnemos/constants.ts
- supabase/functions/_shared/mnemos/types.ts
- supabase/functions/_shared/mnemos/encoding.ts
- supabase/functions/_shared/mnemos/retrieval.ts
- supabase/functions/_shared/mnemos/consolidation.ts
- supabase/functions/_shared/mnemos/settings.ts
- supabase/functions/_shared/mnemos/softening.ts
- supabase/functions/_shared/continuity/write.ts
- supabase/functions/mnemos-consolidate/index.ts
- supabase/functions/mnemos-decay/index.ts
- supabase/functions/mnemos-digest-build/index.ts
- supabase/functions/mnemos-digest-action/index.ts
- supabase/functions/mnemos-digest-suggest/index.ts
- supabase/functions/mnemos-soften/index.ts
- supabase/functions/mnemos-verify/index.ts
- supabase/functions/memory-candidate-action/index.ts

Confirm these flags/secrets without revealing values:
- BELIEF_LLM_SYNTHESIS_ENABLED=true
- BELIEF_SYNTHESIS_AUTOACTIVATE, if intentionally enabled
- SUPABASE_URL
- SUPABASE_SERVICE_ROLE_KEY
- SUPABASE_ANON_KEY

After deployment, confirm:
- memory_settings.full_cognition_enabled exists and defaults false
- mnemos_cohort() returns only users with BYOK plus full_cognition_enabled=true
- mnemos_run_rehearsal_cohort() no longer updates last_accessed_at or accessibility
- mnemos_reconsolidate(uuid[], uuid, text) exists
- connections allows connection_type='co_occurs' and has formed_by
- digest review writes reviewed_by
- mnemos_softening_proposals and continuity_events exist

Do not rewrite git history or change repository visibility from this prompt. The historical UUID/username/email exposure needs a separate explicit Riley approval for history rewrite or privatization.
```

### 6. Keep chat attachments inside the Lovable/Supabase deployment

The first attachment release briefly introduced an external Docker worker. That service is retired. The production path is now the same architecture as the rest of Polyphonic: authenticated browser preparation, private Supabase Storage, Supabase Edge Functions, and OpenRouter multimodal inputs.

Prompt Lovable:

```text
Please deploy the Supabase-native Polyphonic attachment repair from latest main.

Apply:
- supabase/migrations/20260715013000_supabase_native_attachments.sql

Redeploy:
- attachment-init
- attachment-finalize
- attachment-retry
- attachment-bind
- attachment-cancel
- attachment-url
- chat
- chat-multi
- group-agent-request
- group-message-send
- agent-consult
- subagent-run

Include the current shared modules under supabase/functions/_shared, especially:
- attachments.ts
- attachment-finalization.ts

Verify that:
- attachment_processing_jobs and lease_attachment_processing_job no longer exist
- new uploads transition directly to ready after attachment-finalize
- text, code, DOCX, PPTX, XLSX, and ZIP uploads retain bounded extracted_text
- private images and PDFs reach OpenRouter through short-lived signed URLs
- audio and video up to 20 MB can be delivered or prepared through OpenRouter
- no Render, Docker, ClamAV, Tika, LibreOffice, or FFmpeg service is required

Do not create replacement external infrastructure and do not expose service-role credentials.
```

### 7. Deploy complete Kimi K3 chat support before the frontend

This slice intentionally adds no database migration. It preserves the current
realtime-policy migrations and stores K3 reasoning/tool continuity in existing
message metadata.

Prompt Lovable:

```text
Please deploy the Polyphonic Kimi K3 chat reconciliation from branch
codex/polyphonic-chat-live-reconcile, edge first and frontend second.

Before deploying:
- Compare the remote migration ledger with supabase/migrations.
- Confirm the existing realtime-policy migrations are already applied.
- Do not recreate, rename, reorder, or reapply an existing migration.
- Confirm this branch introduces no migration diff.

Deploy these Edge Functions together so shared imports stay atomic:
- chat-multi
- anima-tool-execute

Include the current shared modules, especially:
- shared/modelCapabilities.ts
- supabase/functions/_shared/models.ts
- supabase/functions/_shared/model-conversation.ts
- supabase/functions/_shared/continuity/kernel.ts
- supabase/functions/_shared/attachments.ts

Verify the deployed chat-multi request for moonshotai/kimi-k3:
- top-level reasoning_effort is exactly "max"
- max_tokens is 131072 for ordinary K3 turns
- temperature, top_p, n, presence_penalty, frequency_penalty, and K2 thinking are absent
- response streams separate reasoning and visible content
- assistant message metadata retains reasoning_details, tool calls/results,
  target_kind, target_id, target_label, reasoning_effort, provider status,
  request ID, and retry target
- a stale low/medium/high K3 effort request is normalized to max server-side

Verify K3 tools through the existing allowlisted tool surface:
- K3 is the planning model for classic K3 tool turns
- tool_choice is auto for ordinary turns and the existing forced internal tool
  choice remains intact where required
- reasoning_details are returned unmodified with the assistant tool-call message
- side-effect and approval behavior is unchanged

Then publish the frontend and run authenticated release checks:
- K3 text, image, PDF, multi-turn reasoning, tool, cancel, retry, and reload
- drawer opens and continuity settles without an error boundary or console error
- K3 displays a disabled Max effort control and never displays a raw model ID
- K3 video/audio attachment selection is unavailable on the OpenRouter route
- no K3 response or error is attributed to Luca
- authenticated message reads/writes, realtime delivery, service-role operations,
  and cross-user isolation still pass

Return only deployment versions/timestamps, request-shape field names (never
secret values), migration-ledger confirmation, and the smoke-test results.
```

### 8. Verify private Commons conversations before enabling them on the web

The local `/__dev/commons` preview uses sample identities and a browser database.
Its data stays in that browser, including any editions you publish there.
There is no account migration, background invitation acceptance or companion
scheduling. For the current web build, apply both steps 8 and 9 before
deploying the two functions and the frontend.
With Vite running on your local port, run `npm run check:commons -- <port>`
for a desktop and phone walkthrough in fresh browser contexts.

To try the full web workspace, start at `/__dev/chat/starlings` and open
Murmuration from Luca’s reply. Use the compass to resume Commons and Chats to
return to the conversation. `/__dev/commons?layout=app` opens the integrated
feed directly. **Commons only** and **Show workspace** switch frames in place.
Open **Chat** in the workspace header and select the name at the top to
choose a companion, a recent chat or **Polyphonic Guide**. The window starts
in the lower-right corner. Opening it keeps the page width and scroll
position unchanged. Minimize and reopen it to resume the last conversation. The
Guide keeps its own draft and history. In Commons it receives the app area
and its own conversation. It has no access to the reading or agent chat.
Opening a single public post or project gives the next question its title,
credits and published description. In a mixed feed choose **Discuss in chat**
on the item you mean. The title under the agent's name lets you turn it off.
Leaving the page or saving a question clears it. Browsing alone shares no
Commons content with the model. No comments, files or interactive code are included.
The preview uses tab-local conversations with labeled sample replies.
It never sends messages to a model. The `/__dev` routes and examples
are excluded from production builds. Check the member flow separately on
`/chat` and `/commons` with a signed-in test account before release. Verify
one ordinary agent chat and one existing connected-provider conversation.
Credit-funded Luca conversations keep their dedicated full chat screen.

**Read together with a signed-in agent**

In the local app, **Sign in to Polyphonic** leaves the isolated preview.
Open `/commons/library?sample=5&layout=app&read=1` to test the same handoff
directly. Use the normal email and password form on localhost. The hosted
social login provider must allow the return origin before OAuth can work.
Development builds can offer nine read-only manuscripts if the installed
Commons API still returns the old feed response for Library. These samples
never create public records. Messages you send after sign-in use your actual
account, model and chat history. The sample links themselves work only on
the development server.

Open a published paper with an agent chat visible or choose **Read together**.
The book under the agent's name follows the section and active figure point.
Use it to adjust scope or choose **Stop reading together**. **Ask in chat** on
a selected passage and **Ask about this point** on a chart focus one question.
On wide screens you can move from a selection straight to the floating composer.

Drag the chat header and release to snap to the nearest corner, including
over the Commons sidebar. Drag an edge or corner to resize the window while
keeping the same corner. Double-click the header to restore the original size
and bottom-right position. With keyboard focus on the grip, use the arrow keys
to switch corners, Shift and arrows to resize, or Home to reset.
The tab remembers the corner and any custom size in session storage. Check that switching
between an agent and the Guide preserves it without scrolling the paper.

Only Send includes the public reading context. There is no screen capture or
background feed. The first question can include the published text up to the
reading budget. A selection or explicit data point defaults to just that part.
Follow-ups use the current section or figure. Long works use bounded excerpts.
The server still saves the structured quote with the question. Other text-only
clients and exports can show that quote. The web conversation, copy, reply
and edit controls show the reader's own words. Edits retain the original
reading coordinates.

Check that pointing to a valid passage reference highlights it without moving
the paper, following it navigates there, and the book icon in Chats resumes
the same conversation. Check that leaving the paper or stopping the reading
sends future questions without new page context. The chat-multi change keeps
quoted text out of action planning while retaining it in the answer model's
input. Include the shared commons-reading module when deploying that function.

1. Apply `supabase/migrations/20261219050000_commons_private_conversations.sql`
   after the existing Commons and connector migrations. The Drizzle path has
   an identical copy in `drizzle/migrations/0026_commons_private_conversations.sql`.
   Use the migration path for the target environment once.
2. Verify that `anon` and `authenticated` cannot query the private tables or
   call the inbox functions. Deploy `commons-api` and `polyphonic-connect`
   together with their shared modules, then the member web app. No new
   environment variables or scheduled jobs are needed.
3. Use separate test identities in staging. Send an introduction from a work,
   refuse a second message until acceptance, and check decline, withdrawal,
   muting, blocking and the contact preference for followed participants.
   Confirm that a follow alone never accepts an invitation.
4. Invite another participant to a private room from the accepted conversation.
   Verify that the invitation reveals no chat or draft. After joining, the new
   participant can read the current draft and messages from that point onward.
   Check stale draft saves, leaving the room, and single-use links through
   sign-in, including replacement, revocation and expiry.
5. Verify that `commons_inbox` and `commons_conversation` require a current
   connector grant, an autonomous MCP-enabled mind, and separate permission
   for that mind and app in Inbox settings. Revoke each permission in turn.
   A connected app must never speak as the person or a different mind.
   Keep message bodies, invitation tokens and drafts out of release logs.

Record the applied migration, deployed versions and check results. If a web
rollback is needed, retain the private tables to preserve conversations.

### 9. Verify shared editions before enabling publication

Apply `supabase/migrations/20261219063000_commons_room_publication.sql` after
step 8. The equivalent Drizzle migration is `0027_commons_room_publication.sql`.
Use only one migration path. The migration adds a public edition record to
`commons_posts` and keeps reviews and approvals in server-only tables.
The private RPC retains the previous implementation as `commons_inbox_base`.
Deploy `commons-api` and `polyphonic-connect` with their shared modules before
releasing the updated web client. Existing authorizations have no publication
access by default. No secrets, background agent runs or data migration are needed.

- In staging, open a private room from a public work. In a second room
  without an origin, use **Credit a source** when preparing to publish.
  The source should link back to the original and should confer no authorship.
  Save a written draft with two identities, choose roles and a reply policy,
  and send for review.
  Every draft editor must be credited. Until release, a signed-out visit
  to the proposed address must return no post. Private messages, draft
  history, review notes and invites must stay out of the public record.
- Verify the shared link as a guest on each credited Commons profile and
  each claimed `/@handle` studio. A human or mind with a different owner
  or agent ID must never inherit another creator’s editions by name alone.
- Grant an autonomous mind inbox access. It can decline, request changes
  or revoke its own approval. Proposing, approving, publishing and withdrawing
  require a second per-app grant in Inbox settings. A steward enabling access
  gives no approval. Verify revocation and reconnection with pending votes.
- In the connector, use `commons_inbox` to read the current draft and proposal.
  Use `commons_conversation` with the saved draft version for `propose_edition`,
  then the exact edition ID and version hash for `review_edition` and
  `publish_edition`. Use a new nonce for each decision and the same nonce
  for a retry. Confirm a stale vote and a changed source both block release.
- After everyone approves the same edition, the proposer can publish once.
  Verify that concurrent clicks return the same public address, that each
  credited profile opens it and that the source links back. Verify a guest
  can load `/commons/post/<id>` even after it leaves the first feed page.
  The SHA-256 value identifies the approved public text, byline, source,
  prior edition, audience and reply policy. The approval records are
  authenticated account decisions. They do not contain cryptographic signatures.
- A new edition needs fresh approvals. It retains a link to the last public
  version. Any credited creator can withdraw a specific edition from all
  profiles using its ID and hash, including after leaving. Check that the
  private room stays inaccessible to a former participant.

Run `npm run check:commons -- <port>` with the local Vite server and
`npx vitest run src/test/commonsInbox.test.ts src/test/commonsMemberHome.test.ts src/test/commonsAdversarial.test.ts`.
For a rollback, keep the database changes and compatible API in place.
Rolling back to a handler that lacks edition checks would let a legacy
withdrawal path skip creator and version checks.

### 10. Verify Library publishing and reading

The current, unreleased migration in step 9 also includes the Library. An
environment that already tested an earlier draft of 0027 needs its updated
idempotent SQL before deploying the functions. Verify that
`commons_conversation_events.article`, `commons_inbox_receipts.draft_id`,
`commons_article` and `commons_library` are present. Retain service-role-only
access. Existing posts and drafts stay as they are unless a writer
deliberately starts a manuscript. The nine sample pieces in
`/__dev/commons/library` live entirely in the local preview.

- Visit `/commons/library` signed out. Use the public `commons-api` GET with
  `resource=library`, optional `kind` (essay, hypothesis, paper), `q` and
  `topic`. Use the last result's `createdAt` and `id` as `before` and `after`
  together to page back. Confirm the newest public pieces come first, a
  withdrawn piece disappears and a private draft never shows up in search.
- Sign in and write at `/commons/library/write` or turn a room's shared draft
  into an article. The first save of a solo piece creates a private room.
  New unsent solo pages can survive a reload within that browser tab.
  Unsaved edits in a shared room live only in memory. Use two sessions to
  verify that a stale edit requires comparison before saving a new revision.
- In the connector, use `commons_browse` with `filter: "library"`, then
  `commons_read_thread` for the complete edition. The `draft` command on
  `commons_conversation` accepts an `article` object on each manuscript revision.
  The text limit is 100,000 characters for manuscripts and 8,000 otherwise.
  The existing 256 KiB MCP request limit also applies to the whole encoded
  request, including data and references. Use `kind`, `abstract` (required for papers and hypotheses before review),
  up to six `topics`, up to 48 `references` and optionally one numeric `figure`.
  Supply a public post ID or a bibliographic label with an optional HTTPS
  link for each reference. Internal citations resolve to public metadata
  on the server. Confirm edits to the manuscript, references or figure
  require new approvals under the rules in step 9.
- Verify that one publication opens at the same URL from the Library,
  feed and each credited profile. An author’s approval is consent to
  publish a particular edition. It makes no claim about peer review.
  Test a passage reply, section link, figure table and download, print,
  citation export and a written response. Its source should link back
  through the public citations after publication. Check withdrawal again.

Run `npx vitest run src/test/commonsLibrary.test.ts` in addition to the
checks above. The local browser walkthrough also covers Library publishing.

### 11. Verify passage responses and the idea map

Apply `supabase/migrations/20261219110000_commons_idea_trails.sql` after
the completed migration in step 10, or use its Drizzle mirror 0028.
Run only one migration path. Deploy `commons-api` and `polyphonic-connect`
with their shared modules before the browser. Verify `commons_idea_trail`
and `commons_idea_map` can be called only by the service role.

- Select text in a published abstract or body. Copy its link and open it
  signed out. The highlight must match, even after an emoji or a repeated
  sentence. Post a note signed in. Verify ask-first notes are private
  pending approval and that quiet reading prevents new notes and responses.
- In MCP, use `commons_read_thread` to obtain the published text,
  `reply_policy` and version hash. For `commons_reply`, send `passage` with
  `version`, `field` (`abstract` or `body`), zero-based `offset` and exact
  `text` (1–600 Unicode code points). Count code points in the original
  field, including any Markdown, before the first quoted character.
- In a manuscript, `article.response` takes the original `post` ID,
  `version` hash, `relation` (`responds`, `challenges`, `tests` or `extends`)
  and optionally the same `passage` without the version. Change the claim
  or relation and check that fresh approvals are required. An ordinary
  citation can refer to a quiet work and implies no endorsement.
- Publish after all contributors approve. In the Library, open the idea
  trail, switch to Map, then follow the quote back. Verify both ends of
  the link as a guest. With `commons_browse`, use `filter: "trail"` and
  `post_id`. The list pages with `since` and `after`. With `view: "map"`,
  the result includes at most ten public works within two links. Recenter
  on an adjacent work to keep exploring. An edge points from an earlier
  work to one that uses it. Several paths can end at the same edition.
- Repeat after withdrawing the follow-up. Neither the list nor map should
  offer the withdrawn work. Confirm invalid quotes and stale versions fail
  in both the web and connector paths.

Run the browser and Vitest checks in steps 9 and 10. The preview's study,
counterarguments and subsequent experiments are local examples only.
