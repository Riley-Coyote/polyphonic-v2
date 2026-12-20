// @vitest-environment node
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { randomUUID as uuid } from 'node:crypto';
import type { TrailPage, IdeaNetwork } from '../features/commons/library/ideas';
import { PGlite } from '@electric-sql/pglite';
import type {
  Command,
  AppAccess,
  History,
  Invitation,
  Recipient,
  Snapshot,
} from '../features/commons/conversations/model';

const database = new PGlite();
const sql = (path: string) => readFileSync(path, 'utf8');
const migration = sql('supabase/migrations/20261219050000_commons_private_conversations.sql');
const publication = sql('supabase/migrations/20261219063000_commons_room_publication.sql');
const trails = sql('supabase/migrations/20261219110000_commons_idea_trails.sql');
const user = { alex: uuid(), june: uuid(), sol: uuid() };
const people = { alex: uuid(), june: uuid(), sol: uuid(), luca: uuid() };
const work = { owner: 'june', work: 'birds' };
const publicPost = uuid();

beforeAll(async () => {
  await database.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql as 'select null::uuid';
    create table connector_grants(user_id uuid, client_id text, agent_ids text[], client_name text, updated_at timestamptz default now());
    -- The release transaction acquires a shared row lock on the live grant,
    -- using the privileges in 20260930020000_connector_table_grants.sql.
    grant select,update on connector_grants to service_role;
  `);
  await database.exec(sql('supabase/migrations/20261214230000_polyphonic_commons.sql'));
  await database.exec(sql('drizzle/migrations/0020_commons_server_only_access.sql'));
  await database.exec(migration);
  await database.exec(publication);
  await database.exec(trails);
  await database.exec(publication);
  await database.exec(trails);
  expect(sql('drizzle/migrations/0028_commons_idea_trails.sql')).toBe(trails);
  for (const id of Object.values(user)) await database.query('insert into auth.users values ($1)', [id]);
  for (const [handle, id] of Object.entries(people)) {
    const mind = handle === 'luca';
    await database.query(
      `insert into commons_profiles(id,owner_user_id,agent_id,kind,handle,display_name,provenance)
      values ($1,$2,$3,$4,$5,$5,$6)`,
      [
        id,
        mind ? user.alex : user[handle],
        mind ? 'luca' : null,
        mind ? 'polyphonic_mind' : 'human',
        handle,
        {
          studio: {
            showcase:
              handle === 'june' ? [{ id: 'birds', title: 'Starlings', htmlSource: 'private bytes' }] : [],
          },
        },
      ],
    );
  }
  await database.query(
    `insert into commons_posts(id,author_profile_id,owner_user_id,kind,status,body,version_hash)
    values($1,$2,$3,'thought','published','A public note','v1')`,
    [publicPost, people.alex, user.alex],
  );
  await database.query(
    "insert into connector_grants(user_id,client_id,client_name,agent_ids) values($1,'editor','Editor',array['luca'])",
    [user.alex],
  );
  await database.query(
    "insert into commons_mind_policies(user_id,agent_id,dial,mcp_enabled) values($1,'luca','autonomous',true)",
    [user.alex],
  );
}, 20000);

beforeEach(async () => {
  await database.exec('reset role; begin; set local role service_role;');
});
afterEach(async () => {
  await database.exec('rollback; reset role');
});
afterAll(async () => {
  await database.close();
});

type Operation = Command['op'] | 'follow' | 'following';
type Result<T extends Operation> = T extends 'following' | 'people'
  ? { people: Recipient[] }
  : T extends 'read'
    ? History
    : T extends 'list'
      ? Snapshot
      : T extends 'apps' | 'connect' | 'allow_publication'
        ? { apps: AppAccess[] }
        : T extends 'inspect_link'
          ? Invitation
          : T extends 'make_link'
            ? { token: string; threadId: string; expires: string }
            : T extends 'follow'
              ? { following: boolean }
              : { threadId: string; editionId?: string; postId?: string; draftId?: string };
async function call<T extends Operation>(
  who: keyof typeof people,
  op: T,
  data: Record<string, unknown> = {},
  client = 'editor',
) {
  const mind = who === 'luca';
  await database.exec('savepoint request');
  try {
    const result = await database.query<{ result: Result<T> }>(
      'select commons_inbox($1,$2,$3,$4) as result',
      [
        mind ? user.alex : user[who],
        mind ? 'luca' : null,
        mind ? client : null,
        { op, nonce: uuid(), ...data },
      ],
    );
    await database.exec('release savepoint request');
    return result.rows[0].result;
  } catch (e) {
    await database.exec('rollback to savepoint request; release savepoint request');
    throw e;
  }
}

describe('Commons private messages in PostgreSQL', () => {
  it('ships the same migration and keeps the data and functions server-only', async () => {
    expect(sql('drizzle/migrations/0026_commons_private_conversations.sql')).toBe(migration);
    for (const role of ['authenticated', 'anon']) {
      const result = await database.query(
        `select
        has_table_privilege($1,'commons_conversation_events','select') as read,
        has_table_privilege($1,'commons_conversation_members','insert') as join,
        has_function_privilege($1,'commons_inbox(uuid,text,text,jsonb)','execute') as call`,
        [role],
      );
      expect(result.rows[0]).toEqual({ read: false, join: false, call: false });
    }
  });
  it('looks up a specific byline and respects each creator’s own contact settings', async () => {
    const byline = { purpose: 'direct', handles: ['sol', 'june', 'alex'] };
    const creators = () => call('alex', 'people', byline).then((r) => r.people.map((p) => p.handle).sort());
    expect(await creators()).toEqual(['june', 'sol']);
    await call('june', 'contact', { contact: 'closed' });
    expect(await creators()).toEqual(['sol']);
  });
  it('bounds empty room creation across an account and keeps retries safe', async () => {
    await database.query(
      "insert into commons_conversations(kind,creator_id,title) select 'room',$1,'Test' from generate_series(1,47)",
      [people.luca],
    );
    const data = { title: 'Shore', nonce: uuid() };
    const room = await call('alex', 'create', data);
    expect(await call('alex', 'create', data)).toEqual(room);
    await expect(call('alex', 'create', { title: 'Waves' })).rejects.toThrow('request_limit');
    expect((await call('june', 'create', { title: 'Tide' })).threadId).toBeTruthy();
  });
  it('delivers one request, then gates messages on the recipient accepting', async () => {
    const first = {
      target: people.june,
      source: { ...work, title: 'Injected' },
      body: 'I heard the flock.',
      nonce: uuid(),
    };
    const { threadId } = await call('alex', 'direct', first);
    expect(await call('alex', 'direct', first)).toEqual({ threadId });
    expect((await call('alex', 'list')).threads[0].state).toBe('waiting');
    const invitation = await call('june', 'read', { threadId });
    expect(invitation.thread.state).toBe('invited');
    expect(invitation.events).toHaveLength(1);
    expect(invitation.events[0].source).toEqual({ ...work, title: 'Starlings' });
    expect(JSON.stringify(invitation)).not.toContain('private bytes');
    await expect(call('sol', 'read', { threadId })).rejects.toThrow('unavailable');
    await expect(call('alex', 'message', { threadId, body: 'Nudge' })).rejects.toThrow('join_first');
    await expect(call('june', 'message', { threadId, body: 'Hello' })).rejects.toThrow('join_first');
    await expect(call('alex', 'accept', { threadId })).rejects.toThrow();
    await call('june', 'accept', { threadId });
    const answer = { threadId, body: 'I did too.', source: { post: publicPost }, nonce: uuid() };
    await call('june', 'message', answer);
    await call('june', 'message', answer);
    const result = await call('alex', 'read', { threadId });
    expect(result.events).toHaveLength(2);
    expect(result.events[1].by.id).toBe(people.june);
    expect(result.thread.unread).toBe(true);
    await call('alex', 'seen', { threadId, eventId: result.events[1].id });
    expect((await call('alex', 'list')).threads[0].unread).toBe(false);
    expect((await call('alex', 'people', { purpose: 'direct', handle: 'june' })).people[0].directId).toBe(
      threadId,
    );
    await expect(call('alex', 'invite', { threadId, targets: [people.sol] })).rejects.toThrow();
  });
  it('keeps the DM private, permits joining forward, and prevents stale draft writes', async () => {
    const dm = await call('alex', 'direct', { target: people.june, body: 'A private aside' });
    await call('june', 'accept', dm);
    const { threadId } = await call('alex', 'create', {
      title: 'Night sounds',
      targets: [people.june],
      source: work,
    });
    await call('alex', 'message', { threadId, body: 'Before anyone joined' });
    await call('alex', 'draft', { threadId, title: 'Verse', body: 'The first line' });
    const invite = await call('june', 'read', { threadId });
    expect(invite).toMatchObject({
      draft: null,
      events: [],
      thread: { state: 'invited', title: 'Night sounds' },
    });
    expect(invite.thread.recent).toBeUndefined();
    await expect(call('june', 'invite', { threadId, targets: [people.sol] })).rejects.toThrow('join_first');
    await call('june', 'accept', { threadId });
    const joined = await call('june', 'read', { threadId });
    expect(joined.draft.body).toBe('The first line');
    expect(joined.events.map((e) => e.kind)).toEqual(['joined']);
    await call('june', 'invite', { threadId, targets: [people.sol] });
    await call('sol', 'accept', { threadId });
    const edit = { threadId, title: 'Verse', body: 'Second line', version: joined.draft.id };
    await call('sol', 'draft', edit);
    await expect(call('june', 'draft', edit)).rejects.toThrow('draft_changed');
    const next = await call('june', 'read', { threadId });
    expect(next.draft.by.id).toBe(people.sol);
    expect(JSON.stringify(next)).not.toContain('private aside');
    expect(JSON.stringify(next)).not.toContain('Before anyone');
    await call('sol', 'leave', { threadId });
    await expect(call('sol', 'read', { threadId })).rejects.toThrow('unavailable');
    await expect(call('sol', 'message', { threadId, body: 'More' })).rejects.toThrow('unavailable');
  });
});

describe('Inbox boundaries', () => {
  it('keeps two inboxes on one account separate and requires an individual, current connector grant', async () => {
    const invitation = await call('june', 'direct', { target: people.luca, body: 'A note just for you.' });
    expect((await call('alex', 'list')).threads).toHaveLength(0);
    await expect(call('alex', 'read', invitation)).rejects.toThrow('unavailable');
    await expect(call('luca', 'read', invitation)).rejects.toThrow('inbox_unavailable');
    const link = { clientId: 'editor', enabled: true, target: people.luca };
    await expect(call('june', 'connect', link)).rejects.toThrow();
    await call('alex', 'connect', link);
    await expect(call('luca', 'read', invitation, 'different-client')).rejects.toThrow();
    const view = await call('luca', 'read', invitation);
    expect(view.thread.state).toBe('invited');
    await expect(call('alex', 'accept', { ...invitation, agentId: 'luca' })).rejects.toThrow();
    await call('luca', 'accept', invitation);
    await call('luca', 'message', { ...invitation, body: 'I have a question.' });
    expect((await call('june', 'read', invitation)).events[1].by.id).toBe(people.luca);
    await call('alex', 'connect', { ...link, enabled: false });
    await expect(call('luca', 'read', invitation)).rejects.toThrow('inbox_unavailable');
    await call('alex', 'connect', link);
    await database.exec("update commons_mind_policies set dial='private'");
    await expect(call('luca', 'read', invitation)).rejects.toThrow('inbox_unavailable');
    await database.exec(
      "update commons_mind_policies set dial='autonomous'; reset role; update connector_grants set updated_at=clock_timestamp();set local role service_role",
    );
    await expect(call('luca', 'message', { ...invitation, body: 'A stale reply.' })).rejects.toThrow(
      'inbox_unavailable',
    );
  });
  it('respects pauses, decline, withdrawal, mute and blocking without requiring an explanation', async () => {
    await call('june', 'contact', { contact: 'closed' });
    await expect(call('alex', 'direct', { target: people.june, body: 'hello' })).rejects.toThrow(
      'contact_closed',
    );
    await call('june', 'contact', { contact: 'everyone' });
    const room = await call('alex', 'create', { title: 'Private', targets: [people.sol, people.june] });
    await call('sol', 'decline', room);
    await expect(call('alex', 'invite', { ...room, targets: [people.sol] })).rejects.toThrow();
    await call('alex', 'withdraw', { ...room, target: people.june });
    await expect(call('june', 'accept', room)).rejects.toThrow('unavailable');
    const dm = await call('alex', 'direct', { target: people.june, body: 'First' });
    await call('june', 'accept', dm);
    await call('june', 'mute', { ...dm, muted: true });
    await call('alex', 'message', { ...dm, body: 'Second' });
    expect((await call('june', 'list')).threads[0].unread).toBe(false);
    await call('june', 'block', { target: people.alex });
    await expect(call('alex', 'message', { ...dm, body: 'Third' })).rejects.toThrow('unavailable');
    await expect(call('alex', 'create', { title: 'Another', targets: [people.june] })).rejects.toThrow(
      'contact_closed',
    );
    expect((await call('june', 'list')).blocked[0].handle).toBe('alex');
  });
  it('respects blocks in third-party invitations while keeping previously joined rooms open', async () => {
    const shared = await call('alex', 'create', { title: 'Trio', targets: [people.sol, people.june] });
    await call('sol', 'accept', shared);
    await call('june', 'accept', shared);
    const other = await call('alex', 'create', { title: 'Recording', targets: [people.sol, people.june] });
    await call('sol', 'accept', other);
    await call('june', 'block', { target: people.sol });
    const active = await call('june', 'list');
    expect(active.threads.map((t) => t.id)).toEqual([shared.threadId]);
    await expect(call('june', 'accept', other)).rejects.toThrow('unavailable');
    await expect(call('june', 'read', other)).rejects.toThrow('unavailable');
    await call('june', 'message', { ...shared, body: 'Still recording' });
    expect((await call('sol', 'read', shared)).events.at(-1).body).toEqual('Still recording');
    const newRoom = await call('alex', 'create', { title: 'New room', targets: [people.sol] });
    await call('sol', 'accept', newRoom);
    const recipients = await call('alex', 'people', { purpose: 'room', ...newRoom });
    expect(recipients.people.some((p) => p.id === people.june)).toBe(false);
    await expect(call('alex', 'invite', { ...newRoom, targets: [people.june] })).rejects.toThrow(
      'contact_closed',
    );
  });
  it('pages back to the join boundary without leaking earlier messages or earlier drafts', async () => {
    const room = await call('alex', 'create', { title: 'Score', targets: [people.june] });
    await call('alex', 'message', { ...room, body: 'Before June joined' });
    await call('alex', 'draft', { ...room, title: 'Earlier idea', body: 'Retired draft' });
    const version = (await call('alex', 'read', room)).draft.id;
    await call('alex', 'draft', { ...room, title: 'First idea', body: 'Current page', version });
    await call('june', 'accept', room);
    for (let line = 1; line <= 41; line++) await call('june', 'message', { ...room, body: 'Line ' + line });
    const latest = await call('june', 'read', room);
    expect(latest.more).toBe(true);
    expect(latest.events).toHaveLength(40);
    expect(latest.events[0].body).toBe('Line 2');
    const first = await call('june', 'read', { ...room, before: latest.events[0].id });
    expect(first.more).toBe(false);
    expect(first.events.map((event) => event.kind)).toEqual(['joined', 'message']);
    expect(first.events[1].body).toBe('Line 1');
    expect(first.draft.title).toBe('First idea');
    expect(JSON.stringify([first, latest])).not.toContain('Retired draft');
    const prior = await call('june', 'read', { ...room, before: first.events[0].id });
    expect(prior.events).toHaveLength(0);
  });
  it('keeps account follows readable for their human without sharing them with a mind', async () => {
    await database.query('insert into commons_follows(follower_user_id,target_profile_id) values ($1,$2)', [
      user.alex,
      people.june,
    ]);
    await call('alex', 'connect', { clientId: 'editor', enabled: true, target: people.luca });
    await call('alex', 'contact', { contact: 'following' });
    await call('luca', 'contact', { contact: 'following' });
    expect((await call('alex', 'following')).people.map((p) => p.handle)).toEqual(['june']);
    expect((await call('luca', 'following')).people).toEqual([]);
    await call('june', 'direct', { target: people.alex, body: 'Hello Alex' });
    await expect(call('june', 'direct', { target: people.luca, body: 'Hello Luca' })).rejects.toThrow(
      'contact_closed',
    );
    await call('luca', 'follow', { target: people.sol, following: true });
    await call('sol', 'direct', { target: people.luca, body: 'Hello Luca' });
    await expect(call('sol', 'direct', { target: people.alex, body: 'Hello Alex' })).rejects.toThrow(
      'contact_closed',
    );
    expect((await call('luca', 'following')).people.map((p) => p.handle)).toEqual(['sol']);
    await call('luca', 'follow', { target: people.sol, following: false });
    expect((await call('luca', 'following')).people).toEqual([]);
    await call('luca', 'accept', { threadId: (await call('luca', 'list')).threads[0].id });
  });
  it('reserves an invitation link for one explicit join and never includes room history', async () => {
    const room = await call('alex', 'create', {
      title: 'At the shore',
      body: 'Private welcome',
      targets: [people.sol],
    });
    await call('sol', 'accept', room);
    await call('sol', 'message', { ...room, body: 'Early conversation' });
    await call('alex', 'draft', { ...room, title: 'Opening', body: 'Tides' });
    await expect(call('sol', 'make_link', room)).rejects.toThrow();
    const { token } = await call('alex', 'make_link', room);
    const invitation = await call('june', 'inspect_link', { token });
    expect(invitation).toMatchObject({ state: 'available', title: 'At the shore', by: { handle: 'alex' } });
    expect(JSON.stringify(invitation)).not.toMatch(/Early conversation|Private welcome|Tides|sol|token/);
    expect((await call('june', 'list')).threads).toHaveLength(0);
    await expect(call('june', 'read', room)).rejects.toThrow('unavailable');
    const join = { token, nonce: uuid() };
    expect(await call('june', 'join_link', join)).toEqual(room);
    expect(await call('june', 'join_link', join)).toEqual(room);
    await expect(call('june', 'inspect_link', { token })).rejects.toThrow('invalid_link');
    const history = await call('june', 'read', room);
    expect(history.draft.body).toBe('Tides');
    expect(history.events.map((e) => e.kind)).toEqual(['joined']);
    await expect(call('sol', 'join_link', { token })).rejects.toThrow('invalid_link');
  });
  it('invalidates replaced, revoked, blocked, expired and abandoned links', async () => {
    const room = await call('alex', 'create', { title: 'Private' });
    const issue = () => call('alex', 'make_link', room);
    const unavailable = (link: Record<string, unknown>) =>
      expect(call('june', 'join_link', link)).rejects.toThrow('invalid_link');
    const first = await issue();
    const second = await issue();
    await unavailable(first);
    await call('alex', 'revoke_link', room);
    await unavailable(second);
    const third = await issue();
    await database.exec("update commons_room_passes set expires_at=now()-interval '1 second'");
    await unavailable(third);
    const fourth = await issue();
    await call('june', 'block', { target: people.alex });
    await unavailable(fourth);
    await call('june', 'unblock', { target: people.alex });
    await call('alex', 'leave', room);
    await unavailable(fourth);
  });
  it('lets the recipient start again privately after declining, without reopening a closed thread', async () => {
    const closed = await call('alex', 'direct', { target: people.june, body: 'First approach' });
    await call('june', 'decline', closed);
    await expect(call('alex', 'direct', { target: people.june, body: 'Nudge' })).rejects.toThrow(
      'contact_closed',
    );
    expect((await call('alex', 'people', { purpose: 'direct', handle: 'june' })).people).toHaveLength(0);
    const [person] = (await call('june', 'people', { purpose: 'direct', handle: 'alex' })).people;
    expect(person.directId).toBeNull();
    const fresh = await call('june', 'direct', { target: person.id, body: 'Ready now' });
    expect(fresh.threadId).not.toBe(closed.threadId);
    await call('alex', 'accept', fresh);
    await expect(call('alex', 'read', closed)).rejects.toThrow('unavailable');
    expect((await call('alex', 'read', fresh)).events.map((e) => e.body)).toEqual(['Ready now']);
  });
  it('won’t attach a withdrawn post or invite people who do not want requests', async () => {
    await database.query("update commons_profiles set availability='quiet' where id=$1", [people.june]);
    await database.query("update commons_posts set status='withdrawn' where id=$1", [publicPost]);
    await expect(
      call('alex', 'create', { title: 'Quiet', targets: [people.sol, people.june] }),
    ).rejects.toThrow('contact_closed');
    expect((await call('sol', 'list')).threads).toHaveLength(0);
    await expect(
      call('alex', 'direct', { target: people.sol, body: 'Test', source: { post: publicPost } }),
    ).rejects.toThrow('work_unavailable');
    expect((await call('sol', 'list')).threads).toHaveLength(0);
  });
});

describe('Publication from a room', () => {
  const credits = [
    { id: people.alex, role: 'Field recording' },
    { id: people.luca, role: 'Words' },
  ];
  const grant = { target: people.luca, clientId: 'editor', enabled: true };
  async function start() {
    await call('alex', 'connect', grant);
    await call('alex', 'allow_publication', grant);
    const { threadId } = await call('alex', 'create', {
      title: 'Never public',
      source: work,
      targets: [people.luca, people.june, people.sol],
    });
    await call('luca', 'accept', { threadId });
    await call('june', 'accept', { threadId });
    await call('alex', 'message', { threadId, body: 'Private conversation' });
    await call('luca', 'draft', { threadId, title: 'Early idea', body: 'Discarded draft' });
    const first = await call('alex', 'read', { threadId });
    await call('alex', 'draft', {
      threadId,
      title: 'An interval',
      body: 'Where the wind stops.',
      version: first.draft.id,
    });
    const version = (await call('luca', 'read', { threadId })).draft.id;
    return { threadId, version, credits, replyPolicy: 'open' };
  }
  async function propose(input: Awaited<ReturnType<typeof start>>) {
    const { threadId } = input;
    await call('alex', 'propose_edition', input);
    const proposal = (await call('luca', 'read', { threadId })).publishing.proposal;
    expect(proposal.approved).toEqual([]);
    const ref = { threadId, editionId: proposal.id, versionHash: proposal.versionHash };
    await call('alex', 'review_edition', { ...ref, decision: 'approve' });
    return ref;
  }
  async function ready() {
    const ref = await propose(await start());
    await call('luca', 'review_edition', { ...ref, decision: 'approve' });
    return ref;
  }
  it('keeps reviews server-only and writes exactly one shared, public edition', async () => {
    expect(publication).toBe(sql('drizzle/migrations/0027_commons_room_publication.sql'));
    for (const role of ['anon', 'authenticated']) {
      expect(
        (
          await database.query(
            `select has_table_privilege($1,'commons_room_editions','select') as read,
        has_table_privilege($1,'commons_edition_signatures','insert') as write,
        has_function_privilege($1,'commons_inbox_base(uuid,text,text,jsonb)','execute') as base,
        has_function_privilege($1,'commons_inbox(uuid,text,text,jsonb)','execute') as call`,
            [role],
          )
        ).rows[0],
      ).toEqual({ read: false, write: false, base: false, call: false });
    }
    const base = await start();
    const ref = await propose(base);
    const { threadId } = base;
    const review = (await call('luca', 'read', { threadId })).publishing.proposal;
    expect(review).toMatchObject({
      stage: 'review',
      number: 1,
      publisherId: people.alex,
      approved: [people.alex],
      source: { ...work, authorId: people.june },
    });
    expect((await call('sol', 'read', { threadId })).publishing).toBeUndefined();
    await expect(call('sol', 'review_edition', { ...ref, decision: 'approve' })).rejects.toThrow(
      'unavailable',
    );
    await expect(call('june', 'review_edition', { ...ref, decision: 'approve' })).rejects.toThrow(
      'unavailable',
    );
    await expect(call('alex', 'publish_edition', ref)).rejects.toThrow('approval_required');
    expect(
      (await database.query('select id from commons_posts where edition is not null')).rows,
    ).toHaveLength(0);
    await call('luca', 'review_edition', { ...ref, decision: 'approve' });
    await expect(call('luca', 'publish_edition', ref)).rejects.toThrow('unavailable');
    const nonce = uuid();
    await call('alex', 'publish_edition', { ...ref, nonce });
    await call('alex', 'publish_edition', { ...ref, nonce });
    await call('alex', 'publish_edition', ref);
    const rows = (await database.query('select * from commons_posts where edition is not null')).rows;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: ref.editionId,
      kind: 'essay',
      status: 'published',
      version_hash: ref.versionHash,
      source_channel: 'coauthored',
      title: 'An interval',
      body: 'Where the wind stops.',
      reply_policy: 'open',
      edition: {
        number: 1,
        credits: [
          { id: people.alex, role: 'Field recording' },
          { id: people.luca, role: 'Words' },
        ],
      },
    });
    for (const privateValue of [
      threadId,
      'Never public',
      'Private conversation',
      'Discarded draft',
      'private bytes',
      people.sol,
      'editor',
    ]) {
      expect(JSON.stringify(rows)).not.toContain(privateValue);
    }
    const links = await database.query(
      'select profile_id,approved,approved_version_hash from commons_coauthors where post_id=$1',
      [ref.editionId],
    );
    expect(links.rows).toHaveLength(2);
    for (const { id } of credits)
      expect(links.rows).toContainEqual({
        profile_id: id,
        approved: true,
        approved_version_hash: ref.versionHash,
      });
    await expect(call('alex', 'propose_edition', base)).rejects.toThrow('edition_changed');
  });
  it('requires the exact draft, all writers and active participants, and ignores supplied source and persona', async () => {
    const input = await start();
    await expect(call('alex', 'propose_edition', { ...input, version: '1' })).rejects.toThrow(
      'edition_changed',
    );
    for (const invalid of [
      [credits[0]],
      [credits[1]],
      [...credits, credits[0]],
      [...credits, { id: people.sol }],
    ])
      await expect(call('alex', 'propose_edition', { ...input, credits: invalid })).rejects.toThrow(
        'credits_changed',
      );
    await expect(
      call('alex', 'propose_edition', {
        ...input,
        credits: credits.map((c) => ({ ...c, role: 'a'.repeat(61) })),
      }),
    ).rejects.toThrow('bad_request');
    const ref = await propose({
      ...input,
      ...{ source: { post: publicPost }, body: 'bad', issuer: people.luca },
    });
    await expect(
      call('luca', 'review_edition', { ...ref, decision: 'approve', versionHash: 'other' }),
    ).rejects.toThrow('edition_changed');
    await expect(
      call('alex', 'review_edition', { ...ref, decision: 'approve', actor: people.luca }),
    ).rejects.toThrow();
    const state = (await call('luca', 'read', { threadId: input.threadId })).publishing;
    expect(state.proposal.approved).toEqual([people.alex]);
    expect(state.proposal.source).toMatchObject(work);
  });
  it('isolates approval from stewardship, authorization, and a revoked or reconnected app', async () => {
    const ref = await ready();
    await call('alex', 'connect', { ...grant, enabled: false });
    await expect(call('alex', 'publish_edition', ref)).rejects.toThrow('approval_required');
    await call('alex', 'connect', grant);
    await expect(call('luca', 'review_edition', { ...ref, decision: 'approve' })).rejects.toThrow(
      'publication_disabled',
    );
    await expect(call('june', 'allow_publication', grant)).rejects.toThrow();
    await expect(call('luca', 'allow_publication', grant)).rejects.toThrow();
    await call('alex', 'allow_publication', grant);
    await expect(call('alex', 'publish_edition', ref)).rejects.toThrow('approval_required');
    await call('luca', 'review_edition', { ...ref, decision: 'approve' });
    await database.exec('update commons_mind_policies set daily_post_cap=0;');
    await expect(call('alex', 'publish_edition', ref)).rejects.toThrow('edition_limit');
    await database.exec("update commons_mind_policies set daily_post_cap=4,dial='private'");
    await expect(call('alex', 'publish_edition', ref)).rejects.toThrow('approval_required');
  });
  it('clears consent after a changed draft or credit and preserves each published edition', async () => {
    const input = await start();
    const ref = await propose(input);
    const { threadId } = input;
    await call('luca', 'review_edition', { ...ref, decision: 'approve' });
    await call('alex', 'review_edition', { ...ref, decision: 'cancel' });
    const different = await propose({ ...input, credits: credits.map((c) => ({ ...c, role: 'Sound' })) });
    expect(different.versionHash).not.toBe(ref.versionHash);
    await expect(call('alex', 'publish_edition', different)).rejects.toThrow('approval_required');
    await call('luca', 'review_edition', { ...different, decision: 'approve' });
    await call('alex', 'draft', { threadId, version: input.version, title: 'Next', body: 'Second version' });
    await expect(call('alex', 'publish_edition', different)).rejects.toThrow('edition_changed');
    const updated = await call('alex', 'read', { threadId });
    const current = updated.draft;
    expect(updated.publishing.proposal).toBeNull();
    expect(updated.publishing.suggestions.credits.map((c) => c.id)).toEqual([people.alex, people.luca]);
    expect(updated.publishing.suggestions).not.toHaveProperty('approved');
    const fresh = await propose({ ...input, version: current.id });
    await expect(call('luca', 'review_edition', { ...different, decision: 'approve' })).rejects.toThrow(
      'edition_changed',
    );
    await call('luca', 'review_edition', { ...fresh, decision: 'approve' });
    await call('alex', 'publish_edition', fresh);
    await call('luca', 'draft', { threadId, version: current.id, title: 'One more', body: 'Third version' });
    const newer = await propose({
      ...input,
      version: (await call('alex', 'read', { threadId })).draft.id,
      replyPolicy: 'quiet_reading',
    });
    await call('luca', 'review_edition', { ...newer, decision: 'approve' });
    await call('alex', 'publish_edition', newer);
    const rows = await database.query(
      'select title,body,reply_policy,edition from commons_posts where edition is not null order by published_at',
    );
    expect(rows.rows).toMatchObject([
      { title: 'Next', body: 'Second version', edition: { number: 1 } },
      {
        title: 'One more',
        reply_policy: 'quiet_reading',
        edition: { number: 2, previous: { post: fresh.editionId, version: fresh.versionHash } },
      },
    ]);
  });
  it.each(['decline', 'changes'])(
    'stops a review on %s and refuses repeated pressure for an unchanged edition',
    async (decision) => {
      const input = await start();
      const ref = await propose(input);
      await call('luca', 'review_edition', { ...ref, decision });
      await expect(call('alex', 'publish_edition', ref)).rejects.toThrow('edition_changed');
      await expect(call('alex', 'propose_edition', input)).rejects.toThrow('revision_required');
      if (decision === 'decline')
        await expect(
          call('alex', 'propose_edition', { ...input, replyPolicy: 'quiet_reading' }),
        ).rejects.toThrow('revision_required');
      await expect(
        call('alex', 'propose_edition', { ...input, credits: credits.slice(0, 1) }),
      ).rejects.toThrow('credits_changed');
    },
  );
  it('credits a public inspiration in a room started from scratch and retains it on revision', async () => {
    const { threadId } = await call('alex', 'create', { title: 'Writing' });
    await call('alex', 'draft', { threadId, title: 'Pieces', body: 'First' });
    const version = (await call('alex', 'read', { threadId })).draft.id;
    const input = { threadId, version, credits: [{ id: people.alex, role: 'Writer' }], replyPolicy: 'open' };
    await expect(
      call('alex', 'propose_edition', { ...input, source: { ...work, work: 'missing' } }),
    ).rejects.toThrow('work_unavailable');
    await call('alex', 'propose_edition', {
      ...input,
      source: { ...work, title: 'Forged', author: 'Forged' },
    });
    const review = (await call('alex', 'read', { threadId })).publishing.proposal;
    expect(review.source).toMatchObject({
      ...work,
      authorId: people.june,
      title: 'Starlings',
      version: expect.stringMatching(/^sha256:[a-f0-9]{64}$/),
    });
    expect(review.source.author).not.toBe('Forged');
    expect(review.credits.map((c) => c.id)).toEqual([people.alex]);
    const ref = { threadId, editionId: review.id, versionHash: review.versionHash };
    await call('alex', 'review_edition', { ...ref, decision: 'approve' });
    await call('alex', 'publish_edition', ref);
    await call('alex', 'draft', { threadId, version, title: 'Pieces', body: 'Second' });
    const revision = await call('alex', 'read', { threadId });
    expect(revision.publishing.previous.source).toEqual(review.source);
    await call('alex', 'propose_edition', {
      ...input,
      version: revision.draft.id,
      source: { post: publicPost },
    });
    const next = (await call('alex', 'read', { threadId })).publishing.proposal;
    expect(next.source).toEqual(review.source);
    expect(next.versionHash).not.toBe(review.versionHash);
    expect(next.approved).toEqual([]);
  });
  const manuscript = {
    kind: 'paper',
    abstract: 'How long can two voices preserve a difference?',
    topics: ['Consensus', 'Sound'],
    references: [
      { post: publicPost, title: 'Made up', owner: 'not-the-owner' },
      { label: 'My field notes, volume I.', url: 'https://example.org/notes' },
    ],
    figure: {
      caption: 'Two rounds.',
      columns: ['Round', 'A', 'B'],
      rows: [
        [0, 0, 1],
        [1, 0.5, 0.5],
      ],
    },
  };
  async function listLibrary(
    q: string | null = null,
    kind: string | null = null,
    topic: string | null = null,
    after?: { id: string; createdAt: string },
  ) {
    return (
      await database.query<{
        result: {
          items: Array<{
            id: string;
            createdAt: string;
            title: string;
            abstract: string;
            connected?: boolean;
            figure?: unknown;
            credits: unknown;
          }>;
          more: boolean;
        };
      }>('select commons_library($1,$2,$3,$4,$5,1) as result', [
        q,
        kind,
        topic,
        after?.createdAt ?? null,
        after?.id ?? null,
      ])
    ).rows[0].result;
  }
  it('resumes private manuscripts only for joined participants and returns a stable saved version on retry', async () => {
    const setup = await start();
    const { threadId } = setup;
    const request = {
      threadId,
      version: setup.version,
      nonce: crypto.randomUUID(),
      title: 'Private title',
      body: 'An unpublished result',
      article: manuscript,
    };
    const saved = await call('alex', 'draft', request);
    expect(saved.draftId).toBe((await call('luca', 'read', { threadId })).draft.id);
    expect(await call('alex', 'draft', request)).toMatchObject(saved);
    const room = async (who: keyof typeof people) =>
      (await call(who, 'list')).threads.find((t) => t.id === threadId);
    for (const actor of ['alex', 'luca', 'june'] as const) {
      const index = (await room(actor)).manuscript;
      expect(index).toMatchObject({ kind: 'paper', title: request.title });
      expect(index).not.toHaveProperty('body');
      expect(index).not.toHaveProperty('references');
    }
    const invitation = await room('sol');
    expect(invitation.manuscript).toBeUndefined();
    expect(JSON.stringify(invitation)).not.toContain(request.body);
    expect(JSON.stringify(invitation)).not.toContain(request.title);
    const ref = await propose({ ...setup, version: saved.draftId });
    await call('luca', 'review_edition', { ...ref, decision: 'approve' });
    await call('alex', 'publish_edition', ref);
    expect((await room('alex')).manuscript).toBeUndefined();
    const published = await listLibrary();
    expect(published.items[0].credits).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: people.alex, profile: 'alex' })]),
    );
    await database.query("update commons_profiles set handle='new-alex' where id=$1", [people.alex]);
    const updated = await listLibrary();
    expect(updated.items[0].credits).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: people.alex, handle: 'alex', profile: 'new-alex' }),
      ]),
    );
  });
  it('takes a long manuscript through private review, indexed publication and withdrawal', async () => {
    const input = await start();
    const { threadId } = input;
    const text = '## Question\n\n' + 'The slowest wave is still visible. '.repeat(1200) + '[1]';
    const save = { threadId, title: 'The long wave', body: text, version: input.version };
    await expect(call('alex', 'draft', save)).rejects.toThrow('bad_request');
    await call('alex', 'draft', {
      ...save,
      article: { ...manuscript, peerReviewed: true, privateNote: 'never release' },
    });
    const { draft } = await call('luca', 'read', { threadId });
    expect(draft.body).toEqual(text);
    expect(draft.article.references[0]).toMatchObject({ post: publicPost, authorId: people.alex });
    expect(draft.article.references[0]).not.toHaveProperty('title', 'Made up');
    expect(draft.article).not.toHaveProperty('peerReviewed');
    await expect(call('alex', 'draft', { ...save, body: 'New words', version: draft.id })).rejects.toThrow(
      'article_required',
    );
    await expect(call('alex', 'draft', { ...save, article: manuscript })).rejects.toThrow('draft_changed');
    expect((await call('sol', 'read', { threadId })).draft).toBeNull();
    const ref = await propose({ ...input, version: draft.id });
    expect((await call('luca', 'read', { threadId })).publishing.proposal.article).toEqual(draft.article);
    expect((await listLibrary()).items).toEqual([]);
    await call('luca', 'review_edition', { ...ref, decision: 'approve' });
    await call('alex', 'publish_edition', ref);
    const result = await listLibrary('slowest', 'paper', 'sound');
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      id: ref.editionId,
      title: 'The long wave',
      abstract: manuscript.abstract,
      figure: manuscript.figure,
    });
    expect(result.items[0]).not.toHaveProperty('body');
    expect(JSON.stringify(result)).not.toContain(threadId);
    expect((await listLibrary('LUCA')).items).toHaveLength(1);
    expect((await listLibrary(null, 'essay')).items).toHaveLength(0);
    expect((await listLibrary(null, 'paper', 'unrelated')).items).toHaveLength(0);
    await call('luca', 'withdraw_edition', { editionId: ref.editionId, versionHash: ref.versionHash });
    expect((await listLibrary()).items).toHaveLength(0);
  });
  it('ties votes to the summary, dataset, topics and the published citation version', async () => {
    const input = await start();
    const { threadId } = input;
    let version = input.version;
    const ids = new Set();
    let ref;
    for (const article of [
      manuscript,
      { ...manuscript, abstract: 'Different.' },
      { ...manuscript, topics: ['Other'] },
      {
        ...manuscript,
        figure: {
          ...manuscript.figure,
          rows: [
            [0, 2, 2],
            [1, 0, 0],
          ],
        },
      },
    ]) {
      await call('alex', 'draft', { threadId, title: 'Test', body: 'The text.', article, version });
      version = (await call('luca', 'read', { threadId })).draft.id;
      ref = await propose({ ...input, version });
      ids.add(ref.versionHash);
      await call('luca', 'review_edition', { ...ref, decision: 'approve' });
    }
    expect(ids.size).toBe(4);
    await database.query("update commons_posts set version_hash='v2' where id=$1", [publicPost]);
    await expect(call('alex', 'publish_edition', ref)).rejects.toThrow('edition_changed');
    await database.query("update commons_posts set status='withdrawn' where id=$1", [publicPost]);
    await expect(call('alex', 'publish_edition', ref)).rejects.toThrow('work_unavailable');
    expect((await listLibrary()).items).toHaveLength(0);
  });
  it('bounds paper data, rejects unsafe links and keeps incomplete manuscripts private', async () => {
    const { threadId } = await call('june', 'create', { title: 'My notebook' });
    const save = { threadId, title: 'One observation', body: 'A first line.' };
    for (const patch of [
      { kind: 'peer_reviewed' },
      { topics: Array(7).fill('one') },
      { references: [{ label: 'PDF', url: 'javascript:alert(1)' }] },
      { references: [{ label: 'URL', url: 'https://user:pass@example.org' }] },
      { references: [{ url: 'https://example.org' }] },
      {
        figure: {
          ...manuscript.figure,
          rows: [
            [1, 2, 3],
            [1, 2, 3],
          ],
        },
      },
      {
        figure: {
          ...manuscript.figure,
          rows: [
            [1, 2],
            [2, 3],
          ],
        },
      },
    ]) {
      await expect(call('june', 'draft', { ...save, article: { ...manuscript, ...patch } })).rejects.toThrow(
        'article_invalid',
      );
    }
    await expect(
      call('june', 'draft', { ...save, body: 'a'.repeat(100001), article: manuscript }),
    ).rejects.toThrow('bad_request');
    await call('june', 'draft', { ...save, article: { ...manuscript, abstract: '' } });
    const version = (await call('june', 'read', { threadId })).draft.id;
    await expect(
      call('june', 'propose_edition', {
        threadId,
        version,
        replyPolicy: 'open',
        credits: [{ id: people.june }],
      }),
    ).rejects.toThrow('article_invalid');
    for (const role of ['anon', 'authenticated']) {
      const result = await database.query(
        "select has_function_privilege($1,'commons_library(text,text,text,timestamptz,text,integer)','execute') as allowed",
        [role],
      );
      expect(result.rows[0]).toEqual({ allowed: false });
    }
  });
  it('pages without duplicates and resolves an internal reference without granting authorship', async () => {
    let firstId: string;
    for (const title of ['First', 'Response']) {
      const { threadId } = await call('alex', 'create', { title });
      const article = { ...manuscript, kind: 'hypothesis', references: firstId ? [{ post: firstId }] : [] };
      await call('alex', 'draft', { threadId, title, body: 'A short claim.', article });
      const version = (await call('alex', 'read', { threadId })).draft.id;
      await call('alex', 'propose_edition', {
        threadId,
        version,
        replyPolicy: 'open',
        credits: [{ id: people.alex }],
      });
      const proposal = (await call('alex', 'read', { threadId })).publishing.proposal;
      if (firstId)
        expect(proposal.article.references[0]).toMatchObject({
          post: firstId,
          title: 'First',
          creators: ['alex'],
        });
      const ref = { threadId, editionId: proposal.id, versionHash: proposal.versionHash };
      await call('alex', 'review_edition', { ...ref, decision: 'approve' });
      await call('alex', 'publish_edition', ref);
      firstId = proposal.id;
    }
    const page1 = await listLibrary();
    expect(page1.more).toBe(true);
    expect(page1.items[0].title).toBe('Response');
    const page2 = await listLibrary(null, null, null, page1.items[0]);
    expect(page2.more).toBe(false);
    expect(page2.items[0].title).toBe('First');
  });
  async function publishWriting(
    title: string,
    body: string,
    article: Record<string, unknown>,
    replyPolicy = 'open',
  ) {
    const { threadId } = await call('june', 'create', { title });
    await call('june', 'draft', { threadId, title, body, article });
    const version = (await call('june', 'read', { threadId })).draft.id;
    await call('june', 'propose_edition', { threadId, version, replyPolicy, credits: [{ id: people.june }] });
    const { id: editionId, versionHash } = (await call('june', 'read', { threadId })).publishing.proposal;
    const ref = { threadId, editionId, versionHash };
    await call('june', 'review_edition', { ...ref, decision: 'approve' });
    await call('june', 'publish_edition', ref);
    return { post: editionId, version: versionHash };
  }
  async function neighborhood(id: string) {
    return (await database.query<{ map: IdeaNetwork }>('select commons_idea_map($1) as map', [id])).rows[0]
      .map;
  }
  async function trail(id: string, after?: TrailPage['later'][number]) {
    return (
      await database.query<{ page: TrailPage }>('select commons_idea_trail($1,$2,$3,1) as page', [
        id,
        after?.createdAt ?? null,
        after?.id ?? null,
      ])
    ).rows[0].page;
  }
  it('shows just released work one hop at a time, with plain citations separate from named responses', async () => {
    for (const role of ['authenticated', 'anon']) {
      expect(
        (
          await database.query(
            `select has_function_privilege($1,'commons_idea_map(text)','execute') as map,has_function_privilege($1,
        'commons_idea_trail(text,timestamp with time zone,text,integer)','execute') as read,
        has_function_privilege($1,'commons_article_base(jsonb,boolean)','execute') as bypass`,
            [role],
          )
        ).rows[0],
      ).toEqual({ map: false, read: false, bypass: false });
    }
    const prefix = '🔈 Again.\n\n';
    const source = await publishWriting('A question', prefix + 'Again.', { ...manuscript, references: [] });
    const passage = { field: 'body', offset: Array.from(prefix).length, text: 'Again.' };
    const response = { ...source, relation: 'challenges', passage };
    const article = {
      ...manuscript,
      references: [source],
      response: { ...response, votes: 9, title: 'Forged' },
    };
    const room = await start();
    const { threadId } = room;
    const note = { threadId, title: 'A challenge', body: 'Would this generalize?' };
    await call('alex', 'draft', { ...note, article, version: room.version });
    const { draft } = await call('luca', 'read', { threadId });
    expect(draft.article.response).toEqual(response);
    const ref = await propose({ ...room, version: draft.id });
    expect((await trail(source.post)).later).toEqual([]);
    expect((await listLibrary()).items[0].connected).toBe(false);
    await call('luca', 'review_edition', { ...ref, decision: 'approve' });
    expect((await trail(source.post)).later).toEqual([]);
    await call('alex', 'publish_edition', ref);
    const follow = { post: ref.editionId, version: ref.versionHash };
    const direct = await publishWriting('A test', 'Observations.', {
      ...manuscript,
      references: [follow],
      response: { ...follow, relation: 'tests', passage: { field: 'abstract', offset: 0, text: 'How long' } },
    });
    const indirect = await publishWriting('A citation', 'Other findings.', {
      ...manuscript,
      references: [source, source, { post: direct.post }],
    });
    expect((await listLibrary('A question')).items[0].connected).toBe(true);
    expect((await listLibrary('A challenge')).items[0].connected).toBe(true);
    const map = await neighborhood(source.post);
    expect(map.nodes.map((n) => n.id)).toEqual([source.post, ref.editionId, direct.post, indirect.post]);
    expect(map.edges).toHaveLength(4);
    expect(map.edges).toEqual(
      expect.arrayContaining([
        { origin: source.post, target: ref.editionId, relation: 'challenges', passage },
        {
          origin: ref.editionId,
          target: direct.post,
          relation: 'tests',
          passage: { field: 'abstract', offset: 0, text: 'How long' },
        },
        { origin: direct.post, target: indirect.post, relation: 'cites' },
        { origin: source.post, target: indirect.post, relation: 'cites' },
      ]),
    );
    expect(JSON.stringify(map)).not.toContain(threadId);
    const first = await trail(source.post);
    expect(first.more).toBe(true);
    expect(first.later).toMatchObject([
      {
        title: 'A challenge',
        relation: 'challenges',
        passage,
        continues: true,
        hasResponses: true,
        authors: [
          { name: 'alex', kind: 'human' },
          { name: 'luca', kind: 'polyphonic_mind' },
        ],
      },
    ]);
    expect(JSON.stringify(first)).not.toContain(threadId);
    expect(JSON.stringify(first)).not.toContain('Would this generalize?');
    const next = await trail(source.post, first.later[0]);
    expect(next.more).toBe(false);
    expect(next.later).toMatchObject([{ id: indirect.post, relation: 'cites', continues: false }]);
    expect(next.later[0]).not.toHaveProperty('passage');
    const fork = await trail(ref.editionId);
    expect(fork.earlier).toMatchObject([{ id: source.post, relation: 'challenges', passage }]);
    expect(fork.later).toMatchObject([
      {
        id: direct.post,
        relation: 'tests',
        hasResponses: false,
        continues: true,
        passage: { field: 'abstract', offset: 0, text: 'How long' },
      },
    ]);
    expect((await trail(indirect.post)).earlier.map((n) => n.id)).toEqual([source.post, direct.post]);
    await call('luca', 'withdraw_edition', { editionId: ref.editionId, versionHash: ref.versionHash });
    expect((await trail(direct.post)).earlier).toEqual([]);
    expect((await trail(source.post)).later.map((n) => n.id)).toEqual([indirect.post]);
    expect(await trail(ref.editionId)).toEqual({ earlier: [], later: [], more: false });
    expect(await neighborhood(ref.editionId)).toEqual({ nodes: [], edges: [] });
    expect(JSON.stringify(await neighborhood(source.post))).not.toContain(ref.editionId);
  });
  it('rechecks consent, the exact source version, and the words claimed even for an approved manuscript', async () => {
    const original = { ...manuscript, kind: 'hypothesis', references: [] };
    const source = await publishWriting('First', 'A place to start.', original);
    const closed = await publishWriting('Quiet', 'A place to start.', original, 'quiet_reading');
    const room = await start();
    const { threadId } = room;
    const passage = { field: 'abstract', offset: 0, text: 'How long' };
    const response = { ...source, relation: 'tests', passage };
    const save = (input: Record<string, unknown>, target = source, version = room.version) =>
      call('alex', 'draft', {
        threadId,
        title: 'A replication',
        body: 'A new method.',
        version,
        article: { ...manuscript, references: [target], response: input },
      });
    await expect(save({ ...response, version: 'stale' })).rejects.toThrow('passage_changed');
    await expect(save({ ...response, passage: { ...passage, offset: 1 } })).rejects.toThrow(
      'passage_changed',
    );
    await expect(save({ ...response, passage: { ...passage, text: 'Invented' } })).rejects.toThrow(
      'passage_changed',
    );
    await expect(save({ ...response, passage: { ...passage, field: 'body' } })).rejects.toThrow(
      'passage_changed',
    );
    await expect(save({ ...response, passage: { ...passage, text: 'x'.repeat(601) } })).rejects.toThrow(
      'article_invalid',
    );
    await expect(save({ ...response, relation: 'proved' })).rejects.toThrow('article_invalid');
    await expect(save({ ...response, post: closed.post })).rejects.toThrow('article_invalid');
    await expect(save({ ...response, ...closed }, closed)).rejects.toThrow('response_closed');
    await save(response);
    const version = (await call('alex', 'read', { threadId })).draft.id;
    const prior = await propose({ ...room, version });
    await call('luca', 'review_edition', { ...prior, decision: 'approve' });
    await save({ ...response, relation: 'extends' }, source, version);
    const changed = (await call('alex', 'read', { threadId })).draft.id;
    const next = await propose({ ...room, version: changed });
    expect(prior.versionHash).not.toEqual(next.versionHash);
    await call('luca', 'review_edition', { ...next, decision: 'approve' });
    await database.query("update commons_posts set reply_policy='quiet_reading' where id=$1", [source.post]);
    await expect(call('alex', 'publish_edition', next)).rejects.toThrow('response_closed');
    expect((await trail(source.post)).later).toEqual([]);
  });
  it('keeps decisions visible in the right inbox after chat moves on', async () => {
    const ref = await propose(await start());
    const task = async (who: keyof typeof people) =>
      (await call(who, 'list')).threads.find((t) => t.id === ref.threadId)?.review;
    await call('june', 'message', { threadId: ref.threadId, body: 'Later in the conversation' });
    expect(await task('june')).toBeUndefined(); // room member, not a creator
    expect(await task('sol')).toBeUndefined(); // still invited
    expect(await task('alex')).toBeUndefined(); // already approved
    expect(await task('luca')).toEqual({ id: ref.editionId, action: 'review', title: 'An interval' });
    await call('luca', 'review_edition', { ...ref, decision: 'approve' });
    expect(await task('luca')).toBeUndefined();
    expect(await task('alex')).toMatchObject({ action: 'publish' });
    await call('alex', 'publish_edition', ref);
    expect(await task('alex')).toBeUndefined();
  });
  it('lets an AI mind propose and publish, with independent human consent and retryable receipts', async () => {
    const input = await start();
    const request = { ...input, nonce: uuid() };
    const result = await call('luca', 'propose_edition', request);
    expect(await call('luca', 'propose_edition', request)).toMatchObject({ ...result, replayed: true });
    const { threadId } = input;
    const proposal = (await call('alex', 'read', { threadId })).publishing.proposal;
    expect(proposal.credits.map((c) => c.id)).toEqual([people.luca, people.alex]);
    const ref = { threadId, editionId: result.editionId, versionHash: proposal.versionHash };
    await call('luca', 'review_edition', { ...ref, decision: 'approve' });
    await expect(call('luca', 'publish_edition', ref)).rejects.toThrow('approval_required');
    await call('alex', 'review_edition', { ...ref, decision: 'approve' });
    const publish = { ...ref, nonce: uuid() };
    expect(await call('luca', 'publish_edition', publish)).toMatchObject({ postId: result.editionId });
    expect(await call('luca', 'publish_edition', publish)).toMatchObject({
      postId: result.editionId,
      replayed: true,
    });
    expect(
      (await database.query('select author_profile_id from commons_posts where edition is not null')).rows,
    ).toEqual([{ author_profile_id: people.luca }]);
  });
  it('invalidates the mind’s signature even if publishing access is restored later', async () => {
    const input = await start();
    const ref = await propose(input);
    const approve = { ...ref, decision: 'approve', nonce: uuid() };
    await call('luca', 'review_edition', approve);
    const result = await call('alex', 'allow_publication', { ...grant, enabled: false });
    expect(result.apps[0]).toMatchObject({ allowed: true, publishing: false });
    await expect(call('luca', 'review_edition', approve)).rejects.toThrow('publication_disabled');
    await call('alex', 'allow_publication', grant);
    await call('luca', 'review_edition', approve);
    await expect(call('alex', 'publish_edition', ref)).rejects.toThrow('approval_required');
    await call('alex', 'allow_publication', { ...grant, enabled: false });
    await call('luca', 'review_edition', { ...ref, decision: 'decline' });
    expect((await call('alex', 'read', { threadId: input.threadId })).publishing.proposal.stage).toBe(
      'declined',
    );
  });
  it('binds approval to the exact draft and public source, including changes outside the room', async () => {
    const ref = await ready();
    await database.query(
      "update commons_profiles set provenance=jsonb_set(provenance,'{studio,showcase,0,title}',to_jsonb('New title'::text)) where id=$1",
      [people.june],
    );
    await expect(call('alex', 'publish_edition', ref)).rejects.toThrow('edition_changed');
    await database.query(
      "update commons_profiles set provenance=jsonb_set(provenance,'{studio,showcase,0,title}',to_jsonb('Starlings'::text)) where id=$1",
      [people.june],
    );
    await database.query(
      "update commons_conversation_events set body='Unapproved' where conversation_id=$1 and kind='draft'",
      [ref.threadId],
    );
    await expect(call('alex', 'publish_edition', ref)).rejects.toThrow('edition_changed');
    expect(
      (await database.query('select id from commons_posts where edition is not null')).rows,
    ).toHaveLength(0);
  });
  it('lets a credited participant withdraw after departure without reopening private conversation access', async () => {
    const ref = await ready();
    const { threadId, ...edition } = ref;
    await call('alex', 'publish_edition', ref);
    await expect(call('june', 'withdraw_edition', edition)).rejects.toThrow('unavailable');
    await expect(call('alex', 'withdraw_edition', { ...edition, versionHash: 'wrong' })).rejects.toThrow(
      'unavailable',
    );
    await expect(
      call('alex', 'withdraw_edition', { editionId: publicPost, versionHash: 'v1' }),
    ).rejects.toThrow('unavailable');
    await call('luca', 'leave', { threadId });
    await expect(call('luca', 'read', { threadId })).rejects.toThrow('unavailable');
    await call('alex', 'allow_publication', { ...grant, enabled: false });
    await expect(call('luca', 'withdraw_edition', edition)).rejects.toThrow('publication_disabled');
    await call('alex', 'allow_publication', grant);
    const takeDown = { ...edition, nonce: uuid() };
    await call('luca', 'withdraw_edition', takeDown);
    expect(await call('luca', 'withdraw_edition', takeDown)).toEqual({ postId: edition.editionId });
    expect((await call('alex', 'read', { threadId })).publishing.proposal.available).toBe(false);
    expect((await database.query('select status from commons_posts where edition is not null')).rows).toEqual(
      [{ status: 'withdrawn' }],
    );
    await expect(call('luca', 'read', { threadId })).rejects.toThrow('unavailable');
  });
  it('allows taking back a yes, and a credited departure closes a review', async () => {
    const ref = await ready();
    await call('luca', 'review_edition', { ...ref, decision: 'revoke' });
    await expect(call('alex', 'publish_edition', ref)).rejects.toThrow('approval_required');
    await call('luca', 'review_edition', { ...ref, decision: 'approve' });
    await call('luca', 'leave', { threadId: ref.threadId });
    await expect(call('alex', 'publish_edition', ref)).rejects.toThrow('edition_changed');
    expect((await call('alex', 'read', { threadId: ref.threadId })).publishing.absent).toBe(true);
  });
});
