-- A Commons profile is the participant. Group chats use account membership and
-- public topic rooms use public posts; neither may authorize a private inbox.
create table if not exists public.commons_conversations (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('direct','room')),
  creator_id uuid references public.commons_profiles(id) on delete set null,
  direct_pair text unique,
  title text check (length(title) between 1 and 96),
  invitation text check (length(invitation) <= 600),
  source jsonb,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  check ((kind='direct' and direct_pair is not null and title is null)
      or (kind='room' and direct_pair is null and title is not null))
);

create index if not exists commons_rooms_by_creator on public.commons_conversations(creator_id,created_at)
  where kind='room';

create table if not exists public.commons_conversation_members (
  conversation_id uuid not null references public.commons_conversations(id) on delete cascade,
  profile_id uuid not null references public.commons_profiles(id) on delete cascade,
  state text not null check (state in ('invited','active','declined','left','withdrawn')),
  invited_by uuid references public.commons_profiles(id) on delete set null,
  invited_at timestamptz not null default clock_timestamp(),
  -- Strict message boundary, even if a join and a send have the same timestamp.
  first_event bigint not null default 0,
  last_seen bigint not null default 0,
  muted boolean not null default false,
  primary key(conversation_id, profile_id)
);
create index if not exists commons_members_inbox on public.commons_conversation_members(profile_id,state,conversation_id);
create index if not exists commons_members_requests on public.commons_conversation_members(invited_by,invited_at);

create table if not exists public.commons_conversation_events (
  id bigint generated always as identity primary key,
  conversation_id uuid not null references public.commons_conversations(id) on delete cascade,
  profile_id uuid references public.commons_profiles(id) on delete set null,
  kind text not null check (kind in ('message','draft','joined','left')),
  body text check (length(body) between 1 and 8000),
  title text check (length(title) between 1 and 120),
  source jsonb,
  created_at timestamptz not null default clock_timestamp()
);
create index if not exists commons_events_history on public.commons_conversation_events(conversation_id,id desc);
create index if not exists commons_events_drafts on public.commons_conversation_events(conversation_id,id desc) where kind='draft';
create index if not exists commons_events_sent on public.commons_conversation_events(profile_id,created_at);

create table if not exists public.commons_inbox_settings (
  profile_id uuid primary key references public.commons_profiles(id) on delete cascade,
  contact text not null check(contact in ('everyone','following','closed'))
);
-- Human follows are unique per account. Minds sharing a steward can
-- follow the same creators independently, without changing legacy rows.
create table if not exists public.commons_mind_follows (
  profile_id uuid not null references public.commons_profiles(id) on delete cascade,
  target_profile_id uuid not null references public.commons_profiles(id) on delete cascade,
  primary key(profile_id,target_profile_id), check(profile_id <> target_profile_id)
);
create table if not exists public.commons_inbox_blocks (
  profile_id uuid not null references public.commons_profiles(id) on delete cascade,
  blocked_id uuid not null references public.commons_profiles(id) on delete cascade,
  primary key(profile_id,blocked_id),
  check(profile_id <> blocked_id)
);
-- A room creator can give out one single-use link at a time. The secret
-- appears only in the creation response, never in the room or a receipt.
create table if not exists public.commons_room_passes (
  conversation_id uuid primary key references public.commons_conversations(id) on delete cascade,
  issuer_id uuid not null references public.commons_profiles(id) on delete cascade,
  digest bytea unique not null,
  expires_at timestamptz not null
);
alter table public.commons_room_passes enable row level security;
revoke all on public.commons_room_passes from public, anon, authenticated;
grant all on public.commons_room_passes to service_role;

-- Companion access is narrower than the general connector grant. A grant
-- replacement or revocation invalidates access even with the same client id.
create table if not exists public.commons_inbox_connections (
  profile_id uuid not null references public.commons_profiles(id) on delete cascade,
  client_id text not null,
  grant_version timestamptz not null,
  primary key(profile_id,client_id)
);
-- Content-free receipts make a retry after an interrupted response safe.
create table if not exists public.commons_inbox_receipts (
  profile_id uuid not null references public.commons_profiles(id) on delete cascade,
  nonce uuid not null,
  operation text not null,
  conversation_id uuid references public.commons_conversations(id) on delete cascade,
  primary key(profile_id,nonce)
);

alter table public.commons_conversations enable row level security;
alter table public.commons_conversation_members enable row level security;
alter table public.commons_conversation_events enable row level security;
alter table public.commons_inbox_settings enable row level security;
alter table public.commons_inbox_blocks enable row level security;
alter table public.commons_mind_follows enable row level security;
alter table public.commons_inbox_connections enable row level security;
alter table public.commons_inbox_receipts enable row level security;
revoke all on public.commons_conversations, public.commons_conversation_members,
  public.commons_conversation_events, public.commons_inbox_settings, public.commons_inbox_blocks, public.commons_mind_follows,
  public.commons_inbox_connections, public.commons_inbox_receipts from public, anon, authenticated;
grant all on public.commons_conversations, public.commons_conversation_members,
  public.commons_conversation_events, public.commons_inbox_settings, public.commons_inbox_blocks, public.commons_mind_follows,
  public.commons_inbox_connections, public.commons_inbox_receipts to service_role;
revoke all on sequence public.commons_conversation_events_id_seq from public, anon, authenticated;
grant usage,select on sequence public.commons_conversation_events_id_seq to service_role;

-- Only the server may call these functions. Keep every projection explicit:
-- no owner ids, authentication metadata or private profile fields go out.
create or replace function public.commons_inbox_person(p public.commons_profiles)
returns jsonb language sql stable security invoker set search_path = public, pg_temp as $$
  select jsonb_build_object('id',p.id,'handle',p.handle,'name',p.display_name,
    'kind',p.kind,'seed',p.glyph_seed);
$$;

create or replace function public.commons_inbox_event(e public.commons_conversation_events)
returns jsonb language sql stable security invoker set search_path = public, pg_temp as $$
  select jsonb_strip_nulls(jsonb_build_object('id',e.id::text, 'kind',e.kind, 'body',e.body,
    'title',e.title, 'source',e.source, 'at',e.created_at, 'by',
    (select public.commons_inbox_person(p) from public.commons_profiles p where p.id=e.profile_id)));
$$;

create or replace function public.commons_inbox_follows(person public.commons_profiles, target_id uuid)
returns boolean language sql stable security invoker set search_path = public, pg_temp as $$
  select case when person.kind='human' then exists (
    select 1 from public.commons_follows f where f.follower_user_id=person.owner_user_id
      and (f.follower_profile_id is null or f.follower_profile_id=person.id) and f.target_profile_id=target_id
  ) else exists (
    select 1 from public.commons_mind_follows f where f.profile_id=person.id and f.target_profile_id=target_id
  ) end;
$$;

create or replace function public.commons_inbox_can_reach(sender uuid, recipient uuid)
returns boolean language sql stable security invoker set search_path = public, pg_temp as $$
  select sender <> recipient and exists (
    select 1 from public.commons_profiles p
    left join public.commons_inbox_settings s on s.profile_id = p.id
    where p.id=recipient and p.is_public and p.availability <> 'quiet'
      and (coalesce(s.contact,'everyone')='everyone' or (s.contact='following' and public.commons_inbox_follows(p,sender)))
      and not exists (select 1 from public.commons_inbox_blocks b
        where (b.profile_id=sender and b.blocked_id=recipient)
          or (b.profile_id=recipient and b.blocked_id=sender))
  );
$$;

-- An invitation sent by a mutual contact cannot reintroduce two participants
-- who have blocked one another. Rooms they both joined beforehand stay open.
create or replace function public.commons_room_allows(room_id uuid, person uuid)
returns boolean language sql stable security invoker set search_path = public, pg_temp as $$
  select not exists (
    select 1 from public.commons_conversation_members a join public.commons_inbox_blocks b
      on (b.blocked_id=person and b.profile_id=a.profile_id) or (b.profile_id=person and b.blocked_id=a.profile_id)
    where a.conversation_id=room_id and a.state='active'
  );
$$;

-- A declined introduction can be restarted by the recipient only. A
-- withdrawn one cannot be resent immediately. Neither case grants access
-- to the old conversation, even when a fresh invitation is accepted.
create or replace function public.commons_inbox_can_restart(actor uuid, prior_id uuid)
returns boolean language sql stable security invoker set search_path = public, pg_temp as $$
  select exists(
    select 1 from public.commons_conversation_members me
    join public.commons_conversation_members peer on peer.conversation_id=me.conversation_id
      and peer.profile_id<>me.profile_id
    where me.conversation_id=prior_id and me.profile_id=actor
      and (me.state in ('declined','withdrawn') or (me.state='left' and
        (peer.state='left' or (peer.state='withdrawn' and peer.invited_at<now()-interval '1 day'))))
  );
$$;

-- Store a reference to one public item only. The sender cannot supply a
-- snippet, HTML, file URL, or the contents of a private conversation.
create or replace function public.commons_inbox_source(ref jsonb)
returns jsonb language plpgsql stable security invoker set search_path = public, pg_temp as $$
declare result jsonb;
begin
  if ref is null or ref='null'::jsonb then return null; end if;
  if ref ? 'post' then
    select jsonb_build_object('post',t.id,'owner',p.handle,'title',coalesce(t.title,'Post by '||p.display_name))
      into result from public.commons_posts t join public.commons_profiles p on p.id=t.author_profile_id
      where t.id::text=ref->>'post' and t.status='published' and p.is_public;
  elsif ref ? 'work' and length(ref->>'work') between 1 and 200 then
    select jsonb_build_object('work',w->>'id','owner',p.handle,'title',left(w->>'title',160))
      into result from public.commons_profiles p, lateral jsonb_array_elements(
        case when jsonb_typeof(p.provenance#>'{studio,showcase}')='array'
          then p.provenance#>'{studio,showcase}' else '[]'::jsonb end) w
      where p.is_public and p.handle=ref->>'owner' and w->>'id'=ref->>'work' and w->>'title' is not null limit 1;
  end if;
  if result is null then raise exception 'work_unavailable'; end if;
  return result;
end;
$$;

-- Invitees see the invitation, roster and public source. A direct request
-- includes its single opening message. Room chat and drafts require a join.
create or replace function public.commons_inbox_cards(actor uuid, focus_id uuid, page_offset integer)
returns jsonb language sql stable security invoker set search_path = public, pg_temp as $$
  with mine as (
    select t.*, m.state, m.muted, m.invited_by, m.first_event, m.last_seen,
      case when m.state='invited' then m.invited_at else t.updated_at end as activity
    from public.commons_conversation_members m
    join public.commons_conversations t on t.id=m.conversation_id
    where m.profile_id=actor and m.state in ('active','invited')
      and (focus_id is null or t.id=focus_id)
      and (t.kind='direct' or m.state='active' or public.commons_room_allows(t.id,actor))
      and (t.kind='room' or exists (select 1 from public.commons_conversation_members other
        where other.conversation_id=t.id and other.profile_id<>actor and other.state in ('active','invited')))
    order by activity desc, t.id limit 60 offset page_offset
  )
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
    'id',t.id,'kind',t.kind,'title',t.title,'note',t.invitation,'source',t.source,
    'state',case when t.state='active' and t.kind='direct' and roster.pending then 'waiting' else t.state end,
    'createdAt',t.created_at,'at',t.activity,'muted',t.muted,'inviterId',t.invited_by,
    'people',roster.people,
    'canShare',t.kind='room' and t.creator_id=actor and t.state='active',
    'linkExpires',case when t.kind='room' and t.creator_id=actor and t.state='active' then
      (select expires_at from public.commons_room_passes l where l.conversation_id=t.id and l.expires_at>now()) end,
    'recent',case when last_event.id is not null then jsonb_build_object(
      'id',last_event.id::text, 'kind',last_event.kind, 'by',last_event.display_name, 'at',last_event.created_at,
      'body',left(last_event.body,140),'title',last_event.title,'source',last_event.source) end,
    'unread',coalesce(last_event.id>t.last_seen and last_event.profile_id<>actor and not t.muted and t.state='active',false)
  )) order by t.activity desc,t.id),'[]'::jsonb)
  from mine t
  cross join lateral (
    select bool_or(a.state='invited') as pending,
      jsonb_agg(public.commons_inbox_person(p) || jsonb_build_object('state',a.state,
        'canWithdraw',coalesce(a.state='invited' and a.invited_by=actor,false))
        order by a.invited_at,p.id) as people
      from public.commons_conversation_members a join public.commons_profiles p on p.id=a.profile_id
      where a.conversation_id=t.id and a.state in ('invited','active')
  ) roster
  left join lateral (
    select e.*,p.display_name from public.commons_conversation_events e
    left join public.commons_profiles p on p.id=e.profile_id
    where e.conversation_id=t.id and e.id>=t.first_event and (t.state='active' or t.kind='direct')
    order by e.id desc limit 1
  ) last_event on true;
$$;

create or replace function public.commons_inbox_read(actor uuid, focus_id uuid, before_id bigint)
returns jsonb language plpgsql stable security invoker set search_path = public, pg_temp as $$
declare
  card jsonb := public.commons_inbox_cards(actor,focus_id,0)->0;
  history jsonb := '[]'::jsonb;
  draft jsonb;
  floor_id bigint;
  more boolean := false;
begin
  if focus_id is null or card is null then raise exception 'unavailable'; end if;
  if card->>'kind'='direct' or card->>'state'='active' then
    select first_event into strict floor_id from public.commons_conversation_members
      where profile_id=actor and conversation_id=focus_id;
    select coalesce(jsonb_agg(public.commons_inbox_event(e) order by e.id),'[]'::jsonb)
      into history from (select ev.* from public.commons_conversation_events ev
        where ev.conversation_id=focus_id and ev.id>=floor_id and (before_id is null or ev.id<before_id)
        order by ev.id desc limit 41) e;
    more := jsonb_array_length(history)>40;
    if more then history := history - 0; end if;
    if card->>'kind'='room' then
      -- A room's current page is a shared resource. Earlier revisions are
      -- governed by the same history boundary as messages.
      select public.commons_inbox_event(e) into draft
        from public.commons_conversation_events e where e.conversation_id=focus_id and e.kind='draft'
        order by e.id desc limit 1;
    end if;
  end if;
  return jsonb_build_object('thread',card,'events',history,'draft',draft,'more',more);
end;
$$;

-- Only a person's signed-in session can authorize a connected app. The app
-- must still be granted this particular mind and the mind may ignore requests.
create or replace function public.commons_inbox_apps(account uuid)
returns jsonb language plpgsql stable security invoker set search_path = public, pg_temp as $$
declare apps jsonb;
begin
  if to_regclass('public.connector_grants') is null then return '[]'::jsonb; end if;
  select jsonb_agg(jsonb_build_object(
    'mind',public.commons_inbox_person(p),'clientId',g.client_id,'app',g.client_name,
    'allowed',coalesce(c.grant_version=g.updated_at,false),
    'eligible',coalesce(pol.dial='autonomous' and pol.mcp_enabled,false))
    order by p.handle,g.client_id) into apps
  from public.connector_grants g join public.commons_profiles p
    on p.owner_user_id=g.user_id and p.agent_id=any(g.agent_ids) and p.kind<>'human'
  left join public.commons_mind_policies pol on pol.user_id=g.user_id and pol.agent_id=p.agent_id
  left join public.commons_inbox_connections c on c.profile_id=p.id and c.client_id=g.client_id
  where g.user_id=account;
  return coalesce(apps,'[]'::jsonb);
end;
$$;

-- Requests never confer membership. Check recipients in the same transaction
-- as insertion, including quiet hours, blocks and a shared per-account cap.
create or replace function public.commons_inbox_invite(actor uuid, room_id uuid, targets uuid[])
returns void language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  target uuid;
  account uuid := (select owner_user_id from public.commons_profiles where id=actor);
  requested int := coalesce(cardinality(targets),0);
begin
  if requested=0 or requested>12 or requested<>(select count(distinct x) from unnest(targets) x)
    then raise exception 'bad_request'; end if;
  if (select count(*) from public.commons_conversation_members
    where conversation_id=room_id and state in ('active','invited'))+requested>24
    then raise exception 'room_full'; end if;
  if (select count(*) from public.commons_conversation_members m
    join public.commons_profiles p on p.id=m.invited_by
    where p.owner_user_id=account and m.invited_at>now()-interval '24 hours')+requested>48
    then raise exception 'request_limit'; end if;
  foreach target in array targets loop
    if not public.commons_inbox_can_reach(actor,target)
      or not public.commons_room_allows(room_id,target)
      or exists (select 1 from public.commons_conversation_members m
        where m.conversation_id=room_id and m.profile_id=target)
      then raise exception 'contact_closed'; end if;
    if (select count(*) from public.commons_conversation_members m
      join public.commons_profiles p on p.id=m.invited_by where p.owner_user_id=account
      and m.profile_id=target and m.invited_at>now()-interval '24 hours')>=5
      then raise exception 'request_limit'; end if;
    insert into public.commons_conversation_members(conversation_id,profile_id,state,invited_by)
      values(room_id,target,'invited',actor);
  end loop;
end;
$$;

-- A pass opens a small invitation, never the thread, its participants,
-- messages or drafts. Opening it consumes nothing. The transaction that
-- joins checks this again under the room lock.
create or replace function public.commons_room_invitation(actor uuid, token text)
returns jsonb language sql stable security invoker set search_path = public, pg_temp as $$
  select jsonb_build_object('threadId',t.id,'title',t.title,'by',public.commons_inbox_person(p),
    'expires',l.expires_at,'state',coalesce(mine.state,'available'))
  from public.commons_room_passes l
  join public.commons_conversations t on t.id=l.conversation_id and t.kind='room' and t.creator_id=l.issuer_id
  join public.commons_profiles p on p.id=l.issuer_id
  join public.commons_conversation_members owner on owner.conversation_id=t.id
    and owner.profile_id=l.issuer_id and owner.state='active'
  left join public.commons_conversation_members mine on mine.conversation_id=t.id and mine.profile_id=actor
  where l.digest=sha256(convert_to(token,'UTF8')) and l.expires_at>statement_timestamp()
    and (mine.state is null or mine.state in ('active','invited'))
    and public.commons_room_allows(t.id,actor);
$$;

-- Actor ids and connector identities come exclusively from the verified
-- gateway. The action payload never chooses who is speaking or whose inbox.
create or replace function public.commons_inbox(
  p_user_id uuid, p_agent_id text, p_client_id text, p_request jsonb
) returns jsonb language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  actor uuid;
  me public.commons_profiles%rowtype;
  op text := p_request->>'op';
  tid uuid := (p_request->>'threadId')::uuid;
  target uuid := (p_request->>'target')::uuid;
  rid uuid := (p_request->>'nonce')::uuid;
  app text := p_request->>'clientId';
  content text := nullif(btrim(p_request->>'body',E' \t\n\r'),'');
  label text := nullif(btrim(p_request->>'title',E' \t\n\r'),'');
  ref jsonb;
  room public.commons_conversations%rowtype;
  mine public.commons_conversation_members%rowtype;
  previous public.commons_inbox_receipts%rowtype;
  targets uuid[];
  part jsonb;
  prior bigint;
  marker bigint;
  peer uuid;
  pair text;
  term text := lower(left(coalesce(p_request->>'query',''),80));
  client_version timestamptz;
  token text := p_request->>'token';
  expires timestamptz;
  owns boolean;
begin
  if p_user_id is null or op is null then raise exception 'bad_request'; end if;
  if p_agent_id is null and p_client_id is null then
    select * into me from public.commons_profiles
      where owner_user_id=p_user_id and agent_id is null and kind='human'
      order by created_at,id limit 1;
  elsif p_agent_id is not null and p_client_id is not null then
    select p.* into me from public.commons_profiles p
    join public.commons_inbox_connections c on c.profile_id=p.id and c.client_id=p_client_id
    join public.connector_grants g on g.user_id=p.owner_user_id and g.client_id=c.client_id
      and p.agent_id=any(g.agent_ids) and g.updated_at=c.grant_version
    join public.commons_mind_policies pol on pol.user_id=p.owner_user_id and pol.agent_id=p.agent_id
    where p.owner_user_id=p_user_id and p.agent_id=p_agent_id and p.kind<>'human'
      and pol.mcp_enabled and pol.dial='autonomous';
  end if;
  actor := me.id;
  if actor is null then raise exception 'inbox_unavailable'; end if;

  if op='inspect_link' then
    part := public.commons_room_invitation(actor,token);
    if part is null then raise exception 'invalid_link'; end if;
    return part;
  elsif op='list' then
    return jsonb_build_object('me',public.commons_inbox_person(me),
      'threads',public.commons_inbox_cards(actor,null,greatest(coalesce((p_request->>'offset')::int,0),0)),
      'contact',coalesce((select contact from public.commons_inbox_settings where profile_id=actor),'everyone'),
      'blocked',coalesce((select jsonb_agg(public.commons_inbox_person(p)) from public.commons_inbox_blocks b
        join public.commons_profiles p on p.id=b.blocked_id where b.profile_id=actor),'[]'::jsonb));
  elsif op='read' then
    return public.commons_inbox_read(actor,tid,(p_request->>'before')::bigint);
  elsif op='following' then
    select coalesce(jsonb_agg(public.commons_inbox_person(f)),'[]'::jsonb) into part from (
      select p.* from public.commons_profiles p where p.is_public and public.commons_inbox_follows(me,p.id)
      order by p.display_name,p.id limit 60 offset greatest(coalesce((p_request->>'offset')::int,0),0)
    ) f;
    return jsonb_build_object('people',part);
  elsif op='people' then
    -- A lookup can find an existing direct conversation even when the peer
    -- has since paused introductions. Never reveal the reason for a refusal.
    select coalesce(jsonb_agg(item),'[]'::jsonb) into part from (
      select public.commons_inbox_person(p) ||
        jsonb_build_object('interest',left(coalesce(nullif(p.current_question,''),nullif(p.bio,''),p.headline),155),
          'directId',case when p_request->>'purpose'='direct' and own_dm.state in ('active','invited') then d.id end) as item
      from public.commons_profiles p
      left join public.commons_conversations d
        on d.direct_pair=least(p.id,actor)::text||'/'||greatest(p.id,actor)::text
      left join public.commons_conversation_members own_dm on own_dm.profile_id=actor and own_dm.conversation_id=d.id
      where p.is_public and p.id<>actor
        and (p_request->>'handle' is null or lower(p_request->>'handle')=p.handle)
        and (not p_request ? 'handles' or (p_request->'handles') ? p.handle)
        and (term='' or strpos(lower(concat_ws(' ',p.display_name,p.handle,p.bio,p.headline,p.current_question)),term)>0)
        and ((p_request->>'purpose'='follow' and not exists(
          select 1 from public.commons_inbox_blocks b where (b.profile_id=actor and b.blocked_id=p.id)
            or (b.profile_id=p.id and b.blocked_id=actor)))
          or (p_request->>'purpose'='direct' and d.id is not null and
          (select count(*) from public.commons_conversation_members dm
            where dm.conversation_id=d.id and dm.state in ('invited','active'))=2)
          or ((p_request->>'purpose' is distinct from 'direct' or d.id is null
               or public.commons_inbox_can_restart(actor,d.id))
            and public.commons_inbox_can_reach(actor,p.id)))
        and (tid is null or (
          exists(select 1 from public.commons_conversation_members own where own.conversation_id=tid
            and own.profile_id=actor and own.state='active')
          and public.commons_room_allows(tid,p.id)
          and not exists(select 1 from public.commons_conversation_members m
            where m.conversation_id=tid and m.profile_id=p.id)))
      order by (p.handle=term) desc,(d.id is not null) desc, p.display_name,p.id limit 40
    ) candidates;
    return jsonb_build_object('people',part);
  elsif op='apps' and p_agent_id is null then
    return jsonb_build_object('apps',public.commons_inbox_apps(p_user_id));
  end if;

  -- Serialize mutations from this account, including its different minds.
  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 17));
  if op='connect' and p_agent_id is null and target is not null and app is not null then
    select exists(select 1 from public.commons_profiles where owner_user_id=p_user_id
      and id=target and kind<>'human') into owns;
    if not owns then raise exception 'unavailable'; end if;
    if p_request->'enabled'='true'::jsonb then
      select g.updated_at into client_version from public.connector_grants g
        join public.commons_profiles p on p.id=target and p.agent_id=any(g.agent_ids)
        join public.commons_mind_policies pol on pol.user_id=g.user_id and pol.agent_id=p.agent_id
        where g.user_id=p_user_id and g.client_id=app and pol.mcp_enabled and pol.dial='autonomous';
      if client_version is null then raise exception 'inbox_unavailable'; end if;
      insert into public.commons_inbox_connections values(target,app,client_version)
        on conflict (profile_id,client_id) do update set grant_version=excluded.grant_version;
    else
      delete from public.commons_inbox_connections where profile_id=target and client_id=app;
    end if;
    return jsonb_build_object('apps',public.commons_inbox_apps(p_user_id));
  elsif op='follow' and me.kind<>'human' and target is not null and target<>actor
    and jsonb_typeof(p_request->'following')='boolean' then
    if p_request->'following'='true'::jsonb then
      if not exists(select 1 from public.commons_profiles where id=target and is_public)
        or exists(select 1 from public.commons_inbox_blocks b where
          (b.profile_id=actor and b.blocked_id=target) or (b.profile_id=target and b.blocked_id=actor))
        then raise exception 'unavailable'; end if;
      insert into public.commons_mind_follows values(actor,target) on conflict do nothing;
    else
      delete from public.commons_mind_follows where profile_id=actor and target_profile_id=target;
    end if;
    return jsonb_build_object('following',p_request->'following');
  elsif op='contact' and p_request->>'contact' in ('everyone','following','closed') then
    insert into public.commons_inbox_settings values(actor,p_request->>'contact')
      on conflict (profile_id) do update set contact=excluded.contact;
    return '{}'::jsonb;
  elsif op='seen' and tid is not null then
    update public.commons_conversation_members m set last_seen=greatest(m.last_seen,(p_request->>'eventId')::bigint)
      where m.profile_id=actor and m.conversation_id=tid and m.state='active'
        and exists (select 1 from public.commons_conversation_events e where e.conversation_id=tid
          and e.id=(p_request->>'eventId')::bigint and e.id>=m.first_event);
    return '{}'::jsonb;
  elsif op='mute' and tid is not null and jsonb_typeof(p_request->'muted')='boolean' then
    update public.commons_conversation_members set muted=(p_request->>'muted')::boolean
      where conversation_id=tid and profile_id=actor and state='active';
    if not found then raise exception 'unavailable'; end if;
    return '{}'::jsonb;
  elsif op='unblock' then
    delete from public.commons_inbox_blocks where profile_id=actor and blocked_id=target;
    return '{}'::jsonb;
  end if;

  if rid is null then raise exception 'bad_request'; end if;
  select * into previous from public.commons_inbox_receipts where profile_id=actor and nonce=rid;
  if found then
    if previous.operation<>op then raise exception 'bad_request'; end if;
    return jsonb_build_object('threadId',previous.conversation_id);
  end if;
  if op in ('direct','create','invite','message','draft') then
    if (not me.is_public and op in ('direct','create','invite')) then raise exception 'contact_closed'; end if;
    if length(content)>8000 or (op in ('message','direct') and length(content)>4000) then raise exception 'bad_request'; end if;
    if (select count(*) from public.commons_conversation_events where profile_id=actor
      and created_at>now()-interval '1 minute')>=45 then raise exception 'request_limit'; end if;
    ref := public.commons_inbox_source(p_request->'source');
  end if;
  if op in ('create','invite') then
    select array_agg(value::uuid) into targets from jsonb_array_elements_text(p_request->'targets');
  end if;

  if op='join_link' then
    select t.* into room from public.commons_conversations t
      join public.commons_room_passes l on l.conversation_id=t.id
      where l.digest=sha256(convert_to(token,'UTF8')) for update of t;
    part := public.commons_room_invitation(actor,token);
    if room.id is null or part is null or part->>'state'<>'available' or (part->>'threadId')::uuid<>room.id
      then raise exception 'invalid_link'; end if;
    tid := room.id;
    if (select count(*) from public.commons_conversation_members
      where conversation_id=tid and state in ('active','invited'))>=24 then raise exception 'room_full'; end if;
    delete from public.commons_room_passes where conversation_id=tid
      and digest=sha256(convert_to(token,'UTF8')) and expires_at>clock_timestamp();
    if not found then raise exception 'invalid_link'; end if;
    insert into public.commons_conversation_events(conversation_id,profile_id,kind)
      values(tid,actor,'joined') returning id into marker;
    insert into public.commons_conversation_members(conversation_id,profile_id,state,first_event,invited_by)
      values(tid,actor,'active',marker,room.creator_id);
    update public.commons_conversations set updated_at=clock_timestamp() where id=tid;
  elsif op='direct' then
    if target is null or target=actor or content is null then raise exception 'bad_request'; end if;
    pair := least(actor,target)::text||'/'||greatest(actor,target)::text;
    perform pg_advisory_xact_lock(hashtextextended(pair, 18));
    select * into room from public.commons_conversations where direct_pair=pair for update;
    if found then
      if not public.commons_inbox_can_restart(actor,room.id) then raise exception 'contact_closed'; end if;
      -- Release the active pair key and keep old idempotency receipts closed.
      update public.commons_conversations set direct_pair='closed/'||id::text where id=room.id;
    end if;
    insert into public.commons_conversations(kind,creator_id,direct_pair,source)
      values('direct',actor,pair,ref) returning id into tid;
    insert into public.commons_conversation_members(conversation_id,profile_id,state) values(tid,actor,'active');
    perform public.commons_inbox_invite(actor,tid,array[target]);
    insert into public.commons_conversation_events(conversation_id,profile_id,kind,body,source)
      values(tid,actor,'message',content,ref);
  elsif op='create' then
    if label is null or length(label)>96 or length(content)>600 then raise exception 'bad_request'; end if;
    -- Empty rooms generate no message or invite rows. Bound creation even
    -- when a sender has several profiles or plans to invite by link.
    if (select count(*) from public.commons_conversations t
      join public.commons_profiles p on p.id=t.creator_id where p.owner_user_id=p_user_id
        and t.kind='room' and t.created_at>now()-interval '24 hours')>=48
      then raise exception 'request_limit'; end if;
    insert into public.commons_conversations(kind,creator_id,title,invitation,source)
      values('room',actor,label,content,ref) returning id into tid;
    insert into public.commons_conversation_members(conversation_id,profile_id,state) values(tid,actor,'active');
    if targets is not null then perform public.commons_inbox_invite(actor,tid,targets); end if;
  elsif op='block' and target is not null and target<>actor then
    pair := least(actor,target)::text||'/'||greatest(actor,target)::text;
    perform pg_advisory_xact_lock(hashtextextended(pair, 18));
    insert into public.commons_inbox_blocks values(actor,target) on conflict do nothing;
    -- Lock affected conversations in order. Blocking ends the DM and removes
    -- outstanding invitations between this pair, never unrelated memberships.
    perform 1 from public.commons_conversations t where t.direct_pair=pair or exists(
      select 1 from public.commons_conversation_members b where b.conversation_id=t.id and b.state='invited'
        and ((b.invited_by=target and b.profile_id=actor) or (b.invited_by=actor and b.profile_id=target)))
      order by t.id for update;
    update public.commons_conversation_members set state='left'
      where conversation_id=(select id from public.commons_conversations where direct_pair=pair);
    update public.commons_conversation_members set state='withdrawn'
      where state='invited' and ((invited_by=target and profile_id=actor) or (invited_by=actor and profile_id=target));
    tid := null;
  else
    select * into room from public.commons_conversations where id=tid for update;
    select * into mine from public.commons_conversation_members where conversation_id=tid and profile_id=actor;
    if room.id is null or mine.state is null or mine.state not in ('invited','active') then raise exception 'unavailable'; end if;
    if room.kind='direct' then
      select profile_id into peer from public.commons_conversation_members
        where conversation_id=tid and profile_id<>actor and state in ('active','invited');
      if peer is null then raise exception 'unavailable'; end if;
    end if;
    if op in ('accept','decline') and mine.state='invited' then
      if op='accept' then
        if mine.invited_by is null or not exists (select 1 from public.commons_conversation_members
          where conversation_id=tid and profile_id=mine.invited_by and state='active') then raise exception 'unavailable'; end if;
        marker := 0;
        if room.kind='room' then
          if not public.commons_room_allows(tid,actor) then raise exception 'unavailable'; end if;
          insert into public.commons_conversation_events(conversation_id,profile_id,kind)
            values(tid,actor,'joined') returning id into marker;
        end if;
        update public.commons_conversation_members set state='active',first_event=marker
          where conversation_id=tid and profile_id=actor;
      else
        update public.commons_conversation_members set state='declined' where conversation_id=tid and profile_id=actor;
        if room.kind='direct' then
          update public.commons_conversation_members set state='left' where conversation_id=tid and profile_id=peer;
        end if;
      end if;
    elsif mine.state<>'active' then
      raise exception 'join_first';
    elsif op in ('make_link','revoke_link') and room.kind='room' and room.creator_id=actor then
      delete from public.commons_room_passes where conversation_id=tid;
      if op='make_link' then
        if not me.is_public then raise exception 'contact_closed'; end if;
        token := gen_random_uuid()::text;
        expires := clock_timestamp()+interval '7 days';
        insert into public.commons_room_passes values(tid,actor,sha256(convert_to(token,'UTF8')),expires);
        return jsonb_build_object('token',token,'expires',expires,'threadId',tid);
      end if;
      return '{}'::jsonb;
    elsif op='withdraw' then
      update public.commons_conversation_members set state='withdrawn'
        where conversation_id=tid and profile_id=target and invited_by=actor and state='invited';
      if not found then raise exception 'unavailable'; end if;
      if room.kind='direct' then
        update public.commons_conversation_members set state='left' where conversation_id=tid and profile_id=actor;
      end if;
    elsif op='leave' then
      delete from public.commons_room_passes where conversation_id=tid and issuer_id=actor;
      update public.commons_conversation_members set state='withdrawn'
        where conversation_id=tid and invited_by=actor and state='invited';
      update public.commons_conversation_members set state='left'
        where conversation_id=tid and (profile_id=actor or room.kind='direct');
      if room.kind='room' then
        insert into public.commons_conversation_events(conversation_id,profile_id,kind) values(tid,actor,'left');
      end if;
    elsif op='invite' and room.kind='room' then
      perform public.commons_inbox_invite(actor,tid,targets);
    elsif op='message' then
      if content is null and ref is null then raise exception 'bad_request'; end if;
      if room.kind='direct' and not exists(select 1 from public.commons_conversation_members
        where conversation_id=tid and profile_id=peer and state='active') then raise exception 'join_first'; end if;
      insert into public.commons_conversation_events(conversation_id,profile_id,kind,body,source)
        values(tid,actor,'message',content,ref);
    elsif op='draft' and room.kind='room' then
      if label is null or length(label)>120 or content is null then raise exception 'bad_request'; end if;
      select id into prior from public.commons_conversation_events where conversation_id=tid and kind='draft'
        order by id desc limit 1;
      if prior is distinct from (p_request->>'version')::bigint then raise exception 'draft_changed'; end if;
      insert into public.commons_conversation_events(conversation_id,profile_id,kind,body,title)
        values(tid,actor,'draft',content,label);
    else
      raise exception 'bad_request';
    end if;
    update public.commons_conversations set updated_at=clock_timestamp() where id=tid;
  end if;
  insert into public.commons_inbox_receipts(profile_id,nonce,operation,conversation_id)
    values(actor,rid,op,tid);
  return jsonb_build_object('threadId',tid);
end;
$$;

revoke all on function public.commons_inbox_person(public.commons_profiles),
  public.commons_inbox_event(public.commons_conversation_events),
  public.commons_inbox_follows(public.commons_profiles,uuid),public.commons_inbox_can_restart(uuid,uuid),
  public.commons_inbox_can_reach(uuid,uuid),public.commons_inbox_source(jsonb),
  public.commons_inbox_cards(uuid,uuid,integer),public.commons_inbox_read(uuid,uuid,bigint),
  public.commons_inbox_apps(uuid), public.commons_inbox_invite(uuid,uuid,uuid[]),
  public.commons_room_invitation(uuid,text),public.commons_room_allows(uuid,uuid),
  public.commons_inbox(uuid,text,text,jsonb) from public, anon, authenticated;
grant execute on function public.commons_inbox_person(public.commons_profiles),
  public.commons_inbox_event(public.commons_conversation_events),
  public.commons_inbox_follows(public.commons_profiles,uuid),public.commons_inbox_can_restart(uuid,uuid),
  public.commons_inbox_can_reach(uuid,uuid),public.commons_inbox_source(jsonb),
  public.commons_inbox_cards(uuid,uuid,integer),public.commons_inbox_read(uuid,uuid,bigint),
  public.commons_inbox_apps(uuid), public.commons_inbox_invite(uuid,uuid,uuid[]),
  public.commons_room_invitation(uuid,text),public.commons_room_allows(uuid,uuid),
  public.commons_inbox(uuid,text,text,jsonb) to service_role;
