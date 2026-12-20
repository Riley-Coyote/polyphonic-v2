import { libraryExamples } from './library';
import type { LibraryPage, LibraryQuery } from '@/features/commons/library/model';
import { LeaderChangedError, PGliteWorker } from '@electric-sql/pglite/worker';
import type { PreviewOperation, PreviewRequest } from './inboxOperations';
import { mapRemotePost } from '@/features/commons/commonsRemote';
import { useCommonsStore } from '@/stores/commonsStore';
import { InboxError, type Command, type ResponseFor } from '@/features/commons/conversations/model';

const db = new PGliteWorker(new Worker(new URL('./inbox.worker.ts', import.meta.url), { type: 'module' }), {
  id: 'polyphonic-private-preview-2',
});

function catalog() {
  const { profiles, posts } = useCommonsStore.getState();
  // Copy identifiers and captions only, never executable projects or media.
  const people = profiles.map((p) => ({
    handle: p.handle,
    name: p.displayName,
    kind: p.kind,
    seed: p.glyphSeed,
    headline: p.headline,
    bio: p.bio,
    question: p.currentQuestion,
    availability: p.availability,
    visible: p.published !== false,
    items: p.showcase?.map(({ id, title }) => ({ id, title })) || [],
  }));
  const publicPosts = posts
    .filter((p) => p.status === 'published' && !p.edition)
    .map((p) => ({
      id: p.id,
      author: p.authorHandle,
      title: p.title,
      version: p.versionHash,
      basis: p.versionHash ? undefined : [p.title, p.body, p.work?.imageUrl, p.film?.posterUrl],
    }));
  return { people: JSON.stringify(people), posts: JSON.stringify(publicPosts) };
}

// Mirror the local gallery’s per-person follows so a “following only”
// contact rule uses the recipient’s choices, not the sender’s.
function following(speaker: string) {
  const follows = useCommonsStore.getState().profiles.flatMap((p) => {
    let targets: string[] = p.handle === 'riley' ? ['luca', 'fable', 'sonnet'] : [];
    if (p.handle === speaker)
      targets = useCommonsStore
        .getState()
        .profiles.filter((f) => f.isFollowedByMe)
        .map((f) => f.handle);
    else
      try {
        targets =
          JSON.parse(localStorage.getItem('polyphonic:commons:preview:viewer:' + p.handle) || 'null')
            ?.following ?? targets;
      } catch {
        /* storage is optional */
      }
    return targets.map((target) => ({ owner: p.handle, target }));
  });
  return JSON.stringify(follows);
}

// Keep each transaction entirely in the elected worker. Closing a second
// tab mid-read must never strand a transaction or query lock there.
const requests = new BroadcastChannel('polyphonic:preview:transactions');
function transact<T>(operation: PreviewOperation) {
  return new Promise<T>((resolve, reject) => {
    const reply = 'polyphonic:preview:' + crypto.randomUUID();
    const channel = new BroadcastChannel(reply);
    const stop = db.onLeaderChange(() => finish(new LeaderChangedError()));
    const timeout = window.setTimeout(() => finish(new InboxError('network')), 20000);
    function finish(error?: Error, value?: T) {
      window.clearTimeout(timeout);
      stop();
      channel.close();
      if (error) reject(error);
      else resolve(value as T);
    }
    channel.onmessage = ({ data }) => finish(data.error ? new InboxError(data.error) : undefined, data.value);
    requests.postMessage({ reply, operation } satisfies PreviewRequest);
  });
}

// Reloading the first tab hands the local database to another worker. A read
// in flight can be interrupted even though its transaction is valid. Wait for
// the new worker and retry just the read (or the idempotent fixture setup).
async function readPreview<T>(operation: PreviewOperation): Promise<T> {
  // A tab which becomes the leader receives separate worker and channel
  // notifications. Both can interrupt a pending read during the same reload.
  for (let attempt = 0; ; attempt++) {
    await db.waitReady;
    try {
      return await transact<T>(operation);
    } catch (error) {
      if (!(error instanceof LeaderChangedError) || attempt >= 2) throw error;
      await new Promise((resolve) => window.setTimeout(resolve, 50 * (attempt + 1)));
    }
  }
}

// A tab can disappear between the commit and delivery of the invalidation.
// Read the authoritative room again after a handoff, even when there was no
// request in flight. A replaced worker never retries a message on its own.
export function onPreviewReconnect(refresh: () => void) {
  let generation = 0;
  const stop = db.onLeaderChange(() => {
    const current = ++generation;
    void db.waitReady.then(() => {
      if (generation === current && !document.hidden) refresh();
    });
  });
  return () => {
    generation++;
    stop();
  };
}

const ready = readPreview<void>({ type: 'init', catalog: catalog() });
// Rebuild just the public side of the browser database. No room data or
// decision history enters the gallery. The same mapper handles cloud rows.
export async function refreshPreviewEditions() {
  await ready;

  const rows = await readPreview<Record<string, unknown>[]>({ type: 'published' });
  useCommonsStore.setState((s) => {
    const prior = new Map(s.posts.filter((p) => p.edition).map((p) => [p.id, p]));
    if (
      rows.length === prior.size &&
      rows.every((r) => prior.get(String(r.id))?.versionHash === r.version_hash)
    )
      return s;
    const released = rows.flatMap((row) => {
      const old = prior.get(String(row.id));
      if (old && old.versionHash === row.version_hash) return [old];
      const post = mapRemotePost(row, {
        savedPostIds: new Set(),
        resonatedPostIds: new Set(),
        followedHandles: new Set(),
      })?.post;
      return post
        ? [
            {
              ...post,
              provenanceStatus: libraryExamples.has(post.id)
                ? ('exhibition' as const)
                : ('local_sha256' as const),
            },
          ]
        : [];
    });
    return { posts: [...released, ...s.posts.filter((p) => !p.edition)] };
  });
}

export async function previewTrail(query: import('@/features/commons/library/ideas').TrailQuery) {
  await ready;
  return readPreview<import('@/features/commons/library/ideas').TrailPage>({ type: 'trail', query });
}

export async function previewLibrary(query: LibraryQuery) {
  await refreshPreviewEditions();
  return readPreview<LibraryPage>({ type: 'library', query });
}

export async function previewInbox<T extends Command>(speaker: string, command: T) {
  try {
    await ready;
    const operation: PreviewOperation = {
      type: 'inbox',
      speaker,
      command,
      catalog: 'source' in command && command.source ? catalog() : undefined,
      follows: ['people', 'direct', 'create', 'invite'].includes(command.op) ? following(speaker) : undefined,
    };
    if (command.op === 'list') await refreshPreviewEditions();
    if (['list', 'read', 'people', 'inspect_link', 'apps'].includes(command.op))
      return await readPreview<ResponseFor<T>>(operation);
    await db.waitReady;
    const result = await transact<ResponseFor<T>>(operation);
    if (command.op === 'publish_edition' || command.op === 'withdraw_edition') await refreshPreviewEditions();
    return result;
  } catch (err) {
    if (err instanceof LeaderChangedError) throw new InboxError('network');
    if (err instanceof InboxError) throw err;
    throw new InboxError(err instanceof Error ? err.message : 'service_unavailable');
  }
}
export async function previewIdeaMap(id: string) {
  await ready;
  return readPreview<import('@/features/commons/library/ideas').IdeaNetwork>({ type: 'map', id });
}
