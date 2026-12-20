import { runOperation, type PreviewRequest } from './inboxOperations';
import { InboxError } from '@/features/commons/conversations/model';
import { PGlite } from '@electric-sql/pglite';
import { worker } from '@electric-sql/pglite/worker';
import migration from '../../../supabase/migrations/20261219050000_commons_private_conversations.sql?raw';
import catalog from './inbox.fixture.sql?raw';
import upgrade from './editions.fixture.sql?raw';
import trails from '../../../supabase/migrations/20261219110000_commons_idea_trails.sql?raw';
import publication from '../../../supabase/migrations/20261219063000_commons_room_publication.sql?raw';

// Only for /__dev/commons. The private relations and all of their operations
// are the production migration. Stand in for the pre-existing public catalog
// and Auth without any access to Supabase. Exhibition post IDs are strings.
void worker({
  async init() {
    const db = new PGlite('idb://polyphonic-private-preview-2');
    const check = await db.query<{ present: string | null }>(
      "select to_regclass('public.commons_conversations') as present",
    );
    await db.transaction(async (tx) => {
      if (!check.rows[0].present) await tx.exec(catalog);
      // Replay idempotent DDL to upgrade existing local preview conversations.
      await tx.exec(migration);
      await tx.exec(upgrade);
      await tx.exec(publication);
      await tx.exec(trails);
      // Only simulated actors have this connection in the offline exhibition.
      await tx.exec(
        "update commons_inbox_connections set publication_version=grant_version where client_id='preview' and publication_version is null",
      );
    });
    // Model the API's structured denials at the worker boundary. This
    // prevents expected rejections from logging private SQL arguments.
    await db.exec(`create or replace function preview_inbox(person uuid, agent text, client text, command jsonb)
      returns jsonb language plpgsql as $$
      begin
        return public.commons_inbox(person,agent,client,command);
      exception when raise_exception then return jsonb_build_object('denied',sqlerrm);
      end;
      $$;`);

    // One elected worker owns all SQL, including commit or rollback if
    // the calling tab disappears. A reply has a private, one-use address.
    const requests = new BroadcastChannel('polyphonic:preview:transactions');
    requests.onmessage = async ({ data }: MessageEvent<PreviewRequest>) => {
      const answer = new BroadcastChannel(data.reply);
      try {
        const value = await db.transaction((tx) => runOperation(tx, data.operation));
        answer.postMessage({ value });
      } catch (err) {
        answer.postMessage({ error: err instanceof InboxError ? err.code : 'service_unavailable' });
      } finally {
        answer.close();
      }
    };
    return db;
  },
});
