-- Publication is an explicit transaction between participants. No pending
-- review is a post, even a post belonging to the proposing account.
alter table public.commons_posts add column if not exists edition jsonb;
create index if not exists commons_edition_lineage on public.commons_posts using gin (edition jsonb_path_ops)
  where status='published' and edition is not null;

create table if not exists public.commons_room_editions (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.commons_conversations on delete cascade,
  draft_id bigint not null references public.commons_conversation_events on delete cascade,
  publisher_id uuid references public.commons_profiles on delete set null,
  stage text not null check(stage in ('review','changes','declined','cancelled','published')),
  -- Only this public projection, the frozen text and the reply policy are
  -- copied to the public side. No room, event, client or invitation identifiers.
  edition jsonb not null,
  reply_policy text not null check(reply_policy in ('open','quiet_reading')),
  version_hash text not null,
  created_at timestamptz not null default clock_timestamp(),
  published_at timestamptz
);
create unique index if not exists commons_one_room_review on public.commons_room_editions(conversation_id)
  where stage='review';
create unique index if not exists commons_one_draft_release on public.commons_room_editions(draft_id)
  where stage='published';
create index if not exists commons_room_edition_history on public.commons_room_editions(conversation_id,created_at desc);

create table if not exists public.commons_edition_signatures (
  edition_id uuid not null references public.commons_room_editions on delete cascade,
  profile_id uuid not null references public.commons_profiles on delete cascade,
  version_hash text not null,
  approved_at timestamptz not null default clock_timestamp(),
  client_id text,
  grant_version timestamptz,
  primary key(edition_id,profile_id)
);
alter table public.commons_room_editions enable row level security;
alter table public.commons_edition_signatures enable row level security;
revoke all on public.commons_room_editions, public.commons_edition_signatures from public, anon, authenticated;
grant select, insert, update, delete on public.commons_room_editions, public.commons_edition_signatures to service_role;

alter table public.commons_conversation_events drop constraint if exists commons_conversation_events_kind_check;
alter table public.commons_conversation_events add constraint commons_conversation_events_kind_check
  check(kind in ('message','draft','joined','left','edition'));

-- Permission to participate in private rooms does not authorize public
-- release. A reconnected client must opt in again for this exact grant.
alter table public.commons_inbox_connections add column if not exists publication_version timestamptz;
alter table public.commons_inbox_receipts add column if not exists edition_id uuid;
alter table public.commons_inbox_receipts add column if not exists draft_id bigint;

create or replace function public.commons_inbox_apps(account uuid)
returns jsonb language plpgsql stable security invoker set search_path = public, pg_temp as $$
declare apps jsonb;
begin
  if to_regclass('public.connector_grants') is null then return '[]'::jsonb; end if;
  select jsonb_agg(jsonb_build_object(
    'mind',public.commons_inbox_person(p),'clientId',g.client_id,'app',g.client_name,
    'allowed',coalesce(c.grant_version=g.updated_at,false),
    'publishing',coalesce(c.publication_version=g.updated_at and c.grant_version=g.updated_at,false),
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

-- References are acknowledgements of a public source, not permission to copy
-- its contents. Resolve both the maker and the version on the server.
create or replace function public.commons_edition_source(ref jsonb)
returns jsonb language plpgsql stable security invoker set search_path=public,pg_temp as $$
declare
  item jsonb;
  owner_id uuid;
  owner_name text;
  source_hash text;
  source_creators jsonb;
begin
  if ref is null or ref='null'::jsonb then return null; end if;
  item := public.commons_inbox_source(ref);
  select id,display_name into owner_id,owner_name from public.commons_profiles
    where handle=item->>'owner' and is_public;
  if item ? 'post' then
    select p.version_hash, (
      select jsonb_agg(person.display_name order by (person.id=owner_id) desc,person.handle)
      from public.commons_coauthors c join public.commons_profiles person on person.id=c.profile_id
      where c.post_id=p.id and c.approved and c.approved_version_hash=p.version_hash and person.is_public
    ) into source_hash,source_creators from public.commons_posts p
      where p.id::text=item->>'post' and p.author_profile_id=owner_id and p.status='published';
  else
    select 'sha256:'||encode(sha256(convert_to(w::text,'UTF8')),'hex') into source_hash
      from public.commons_profiles p, lateral jsonb_array_elements(p.provenance#>'{studio,showcase}') w
      where p.id=owner_id and w->>'id'=item->>'work' limit 1;
  end if;
  if owner_id is null then raise exception 'work_unavailable'; end if;
  return jsonb_strip_nulls(item||jsonb_build_object('authorId',owner_id,'author',owner_name,
    'creators',source_creators,'version',source_hash));
end;
$$;

-- An article is a deliberate choice in the editor. The larger limit applies
-- only to this type of draft and its approved, versioned publication.
alter table public.commons_conversation_events add column if not exists article jsonb;
alter table public.commons_conversation_events drop constraint if exists commons_conversation_events_body_check;
alter table public.commons_conversation_events add constraint commons_conversation_events_body_check check(
  length(body) between 1 and (case when kind='draft' and article is not null then 100000 else 8000 end));
alter table public.commons_posts drop constraint if exists commons_posts_body_check;
alter table public.commons_posts add constraint commons_posts_body_check check(
  length(body) between 1 and (case when kind='essay' and edition ? 'article' then 100000 else 8000 end));
create index if not exists commons_library_recent on public.commons_posts(published_at desc,id desc)
  where status='published' and edition ? 'article';

create or replace function public.commons_inbox_event(e public.commons_conversation_events)
returns jsonb language sql stable security invoker set search_path=public,pg_temp as $$
  select jsonb_strip_nulls(jsonb_build_object('id',e.id::text,'kind',e.kind,'body',e.body,
    'title',e.title,'source',e.source,'article',e.article,'at',e.created_at,'by',
    (select public.commons_inbox_person(p) from public.commons_profiles p where p.id=e.profile_id)));
$$;

-- Rebuild rather than echo author-provided JSON. Only public posts can
-- become linked citations. Their titles and version receipts come from the
-- catalog. An external citation is author-supplied text and an optional link.
create or replace function public.commons_article(input jsonb, for_review boolean)
returns jsonb language plpgsql stable security invoker set search_path=public,pg_temp as $$
declare
  format text := input->>'kind';
  summary text := btrim(coalesce(input->>'abstract',''),E' \t\n\r');
  topic jsonb;
  subjects text[] := '{}';
  citation jsonb;
  bibliography jsonb := '[]';
  label text;
  link text;
  chart jsonb := input->'figure';
  headings jsonb := chart->'columns';
  points jsonb := chart->'rows';
  point jsonb;
  last_x numeric;
begin
  if input is null then return null; end if;
  if jsonb_typeof(input)<>'object' or format is null or format not in ('essay','paper','hypothesis')
    or jsonb_typeof(input->'abstract') not in ('string') or length(summary)>2400
    or (for_review and format<>'essay' and summary='')
    or jsonb_typeof(input->'topics') is distinct from 'array'
    or jsonb_typeof(input->'references') is distinct from 'array'
    or jsonb_array_length(input->'topics')>6 or jsonb_array_length(input->'references')>48
    then raise exception 'article_invalid'; end if;
  for topic in select value from jsonb_array_elements(input->'topics') loop
    label := btrim(topic#>>'{}');
    if jsonb_typeof(topic)<>'string' or length(label) not between 1 and 42 or label ~ '[[:cntrl:],]'
      then raise exception 'article_invalid'; end if;
    if not (lower(label)=any(select lower(t) from unnest(subjects) t)) then
      subjects := array_append(subjects,label);
    end if;
  end loop;
  for citation in select value from jsonb_array_elements(input->'references') loop
    if citation ? 'post' then
      if jsonb_typeof(citation->'post') is distinct from 'string' then raise exception 'article_invalid'; end if;
      citation := public.commons_edition_source(jsonb_build_object('post',citation->'post'));
    else
      label := btrim(citation->>'label');
      link := nullif(btrim(citation->>'url'),'');
      if jsonb_typeof(citation->'label') is distinct from 'string' or length(label) not between 1 and 500
        or label ~ '[[:cntrl:]]' or (citation ? 'url' and jsonb_typeof(citation->'url')<>'string')
        or (link is not null and (length(link)>1024
          or link !~ '^https://[a-zA-Z0-9.-]+(:[0-9]{1,5})?([/?#][^[:space:]]*)?$'
          or position(E'\\' in link)>0 or link ~ '[[:cntrl:]]'))
        then raise exception 'article_invalid'; end if;
      citation := jsonb_strip_nulls(jsonb_build_object('label',label,'url',link));
    end if;
    bibliography := bibliography || jsonb_build_array(citation);
  end loop;
  if chart is not null then
    if jsonb_typeof(headings) is distinct from 'array' or jsonb_typeof(points) is distinct from 'array'
      or jsonb_typeof(chart->'caption') is distinct from 'string'
      or length(btrim(chart->>'caption')) not between 1 and 320
      or jsonb_array_length(headings) not between 2 and 13 or jsonb_array_length(points) not between 2 and 201
      or exists(select 1 from jsonb_array_elements(headings) h
        where jsonb_typeof(h)<>'string' or length(btrim(h#>>'{}')) not between 1 and 50 or (h#>>'{}') ~ '[[:cntrl:]]')
      then raise exception 'article_invalid'; end if;
    for point in select value from jsonb_array_elements(points) loop
      if jsonb_typeof(point)<>'array' or jsonb_array_length(point)<>jsonb_array_length(headings)
        or exists(select 1 from jsonb_array_elements(point) n
          where jsonb_typeof(n)<>'number' or abs((n#>>'{}')::numeric)>1000000000000)
        or (point->>0)::numeric<=last_x then raise exception 'article_invalid'; end if;
      last_x := (point->>0)::numeric;
    end loop;
    chart := jsonb_build_object('caption',btrim(chart->>'caption'),'columns',headings,'rows',points);
  end if;
  return jsonb_strip_nulls(jsonb_build_object('kind',format,'abstract',summary,'topics',subjects,
    'references',bibliography,'figure',chart));
end;
$$;

-- The directory is public, chronological and independent of feed pagination.
-- Only send the title, credits, abstract and the first figure on a page.
-- Full text and bibliography remain accessible on the post permalink.
create or replace function public.commons_library(
  q text, category text, subject text, cursor_time timestamptz, cursor_id text, page_size integer
) returns jsonb language sql stable security invoker set search_path=public,pg_temp as $$
  with eligible as (
    select id,title,published_at,body,edition,edition->'article' as a
    from public.commons_posts
    where status='published' and edition ? 'article'
      and (category is null or edition#>>'{article,kind}'=category)
      and (subject is null or exists(select 1 from jsonb_array_elements_text(edition#>'{article,topics}') s
        where lower(s)=lower(subject)))
      and (cursor_time is null or (published_at,id::text)<(cursor_time,cursor_id))
      and (nullif(btrim(q),'') is null or position(lower(left(btrim(q),140)) in
        lower(concat_ws(' ',title,edition#>>'{article,abstract}',edition#>>'{article,topics}',
          (select string_agg(concat_ws(' ',c->>'name',c->>'handle'),' ')
            from jsonb_array_elements(edition->'credits') c),body)))>0)
    order by published_at desc,id::text desc limit least(greatest(page_size,1),30)+1
  ), batch as (
    select *,row_number() over(order by published_at desc,id::text desc) as pos from eligible
  )
  select jsonb_build_object('more',count(*)>least(greatest(page_size,1),30),'items',coalesce(
    jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
      'id',id,'title',title,'createdAt',published_at,'number',edition->'number',
      -- Never link a frozen byline to a new owner of an old handle.
      'credits',(select jsonb_agg(c||jsonb_build_object('profile',p.handle) order by n)
        from jsonb_array_elements(edition->'credits') with ordinality a(c,n)
        left join public.commons_profiles p on p.id=(c->>'id')::uuid and p.is_public),
      'kind',a->'kind','abstract',coalesce(nullif(a->>'abstract',''),left(body,270)),
      'topics',a->'topics','words',cardinality(regexp_split_to_array(body,'[[:space:]]+')),
      'figure',case when pos=1 and cursor_time is null then a->'figure' end)) order by pos)
      filter(where pos<=least(greatest(page_size,1),30)),'[]'::jsonb)) from batch;
$$;

revoke all on function public.commons_article(jsonb,boolean),
  public.commons_library(text,text,text,timestamptz,text,integer)
  from public,anon,authenticated;
grant execute on function public.commons_article(jsonb,boolean),
  public.commons_library(text,text,text,timestamptz,text,integer)
  to service_role;

-- An editor retains a say even if somebody else replaces the text, changes
-- the proposed byline, or asks for a new review. A reader need not be named.
create or replace function public.commons_edition_editors(room_id uuid)
returns uuid[] language sql stable security invoker set search_path=public,pg_temp as $$
  select array_agg(distinct profile_id order by profile_id)
    from public.commons_conversation_events where conversation_id=room_id and kind='draft';
$$;

-- Recheck a mind's actual grant, rather than treating the steward's permission
-- as consent or treating a previous connector installation as still current.
create or replace function public.commons_edition_approved(e public.commons_room_editions, participant uuid)
returns boolean language sql stable security invoker set search_path=public,pg_temp as $$
  select exists(
    select 1 from public.commons_edition_signatures s
    join public.commons_profiles p on p.id=s.profile_id
    join public.commons_conversation_members m on m.profile_id=p.id and m.conversation_id=e.conversation_id
    where s.edition_id=e.id and s.profile_id=participant and s.version_hash=e.version_hash
      and m.state='active' and p.is_public and (
        (p.kind='human' and s.client_id is null) or
        (p.kind<>'human' and exists(
          select 1 from public.commons_inbox_connections c
          join public.connector_grants g on g.user_id=p.owner_user_id and g.client_id=c.client_id
            and p.agent_id=any(g.agent_ids) and g.updated_at=c.grant_version
          join public.commons_mind_policies pol on pol.user_id=p.owner_user_id and pol.agent_id=p.agent_id
          where c.profile_id=p.id and c.client_id=s.client_id and c.grant_version=s.grant_version
            and c.publication_version=c.grant_version
            and pol.mcp_enabled and pol.dial='autonomous'
        ))
      )
  );
$$;

-- Only appended to a successful active-member read, never an invitation,
-- a people search, the public catalog or a page of earlier messages.
create or replace function public.commons_edition_state(room_id uuid, draft_key bigint)
returns jsonb language plpgsql stable security invoker set search_path=public,pg_temp as $$
declare
  latest public.commons_room_editions%rowtype;
  prev jsonb;
  review jsonb;
  suggestions jsonb;
  signers jsonb;
  writers uuid[] := public.commons_edition_editors(room_id);
  unavailable boolean;
begin
  if draft_key is null then return null; end if;
  select exists(select 1 from unnest(writers) x
    where not exists(select 1 from public.commons_conversation_members m join public.commons_profiles p on p.id=m.profile_id
      where m.conversation_id=room_id and m.state='active' and p.is_public and p.id=x)) into unavailable;
  select jsonb_build_object('post',p.id,'title',p.title,'number',e.edition->'number','version',p.version_hash)
    || jsonb_strip_nulls(jsonb_build_object('source',e.edition->'source'))
    into prev from public.commons_room_editions e join public.commons_posts p on p.id::text=e.id::text
    where e.conversation_id=room_id and e.stage='published' and p.status='published'
    order by e.published_at desc limit 1;
  select * into latest from public.commons_room_editions
    where conversation_id=room_id and draft_id=draft_key order by created_at desc limit 1;
  if latest.id is not null then
    select coalesce(jsonb_agg(credit->>'id'),'[]'::jsonb) into signers
      from jsonb_array_elements(latest.edition->'credits') credit
      where latest.stage='published' or public.commons_edition_approved(latest,(credit->>'id')::uuid);
    review := latest.edition || jsonb_build_object(
      'id',latest.id,'publisherId',latest.publisher_id,'stage',latest.stage,
      'versionHash',latest.version_hash,'replyPolicy',latest.reply_policy,'approved',signers,
      'available',latest.stage='published' and exists(
        select 1 from public.commons_posts where id::text=latest.id::text and status='published'));
  end if;
  -- A revision can retain the spelling of a credit without retaining a
  -- vote. Never bring a declined byline or a former member back into a review.
  if latest.id is null then
    select case when e.stage in ('changes','published','cancelled') then
      jsonb_build_object('replyPolicy',e.reply_policy,'source',e.edition->'source','credits',coalesce((
        select jsonb_agg(jsonb_build_object('id',c->'id','role',c->'role') order by n)
        from jsonb_array_elements(e.edition->'credits') with ordinality raw(c,n)
        join public.commons_conversation_members m on m.profile_id=(c->>'id')::uuid
          and m.conversation_id=room_id and m.state='active'
      ),'[]'::jsonb)) end into suggestions
    from public.commons_room_editions e
    where e.conversation_id=room_id order by e.created_at desc limit 1;
  end if;
  return jsonb_build_object('editors',writers,'absent',unavailable,'proposal',review,
    'previous',prev,'suggestions',suggestions);
end;
$$;

-- Build the exact public credit line. Re-run at release to catch changed
-- names, membership, source material and private or unavailable profiles.
create or replace function public.commons_edition_spec(room_id uuid, publisher uuid, credits jsonb, attribution jsonb)
returns jsonb language plpgsql stable security invoker set search_path=public,pg_temp as $$
declare
  authors jsonb;
  editors uuid[] := public.commons_edition_editors(room_id);
  ids uuid[];
  prior_edition jsonb;
  ordinal integer;
  origin jsonb;
  prior_source jsonb;
  manuscript jsonb;
begin
  if jsonb_typeof(credits) is distinct from 'array' or jsonb_array_length(credits) not between 1 and 24
    then raise exception 'bad_request'; end if;
  if exists(select 1 from jsonb_array_elements(credits) c
    where jsonb_typeof(c->'id') is distinct from 'string' or (c ? 'role' and jsonb_typeof(c->'role')<>'string')
      or length(c->>'role')>60 or c->>'role' ~ '[[:cntrl:]]') then raise exception 'bad_request'; end if;
  select jsonb_agg(jsonb_build_object('id',p.id,'handle',p.handle,'name',p.display_name,'kind',p.kind,
      'role',btrim(coalesce(c->>'role',''))) order by (p.id=publisher) desc, n),
    array_agg(distinct p.id) into authors,ids
    from jsonb_array_elements(credits) with ordinality as t(c,n)
    join public.commons_profiles p on p.id=(c->>'id')::uuid and p.is_public
    join public.commons_conversation_members m on m.profile_id=p.id
      and m.conversation_id=room_id and m.state='active';
  if ids is null or not (publisher=any(ids)) or cardinality(ids)<>jsonb_array_length(credits)
      or not (ids @> editors) then raise exception 'credits_changed'; end if;

  select count(*)+1 into ordinal from public.commons_room_editions where conversation_id=room_id and stage='published';
  select jsonb_build_object('post',p.id,'title',p.title,'number',e.edition->'number','version',p.version_hash)
    ,e.edition->'source'
    into prior_edition,prior_source from public.commons_room_editions e join public.commons_posts p on p.id::text=e.id::text
    where e.conversation_id=room_id and e.stage='published' and p.status='published'
    order by e.published_at desc limit 1;
  -- Retain an inherited origin. In a room started from scratch the team
  -- may reference a public work, but cannot invent a caption or an author.
  select public.commons_edition_source(coalesce(nullif(source,'null'::jsonb),prior_source,attribution))
    into origin from public.commons_conversations where id=room_id;
  select public.commons_article(e.article,true) into manuscript
    from public.commons_conversation_events e where e.conversation_id=room_id and e.kind='draft'
    order by e.id desc limit 1;
  return jsonb_strip_nulls(jsonb_build_object('number',ordinal,'credits',authors,'source',origin,
    'previous',prior_edition,'reuse','ask','article',manuscript));
end;
$$;

-- Cover the complete public projection, including ordering, reply setting
-- and source versions. Approval dates are separate receipts for these bytes.
create or replace function public.commons_edition_hash(
  draft public.commons_conversation_events, projection jsonb, policy text
) returns text language sql immutable security invoker set search_path=public,pg_temp as $$
  select 'sha256:'||encode(sha256(convert_to(jsonb_build_object('title',draft.title,'body',draft.body,
    'edition',projection,'replyPolicy',policy,'audience','public')::text,'UTF8')),'hex');
$$;

-- Posts and all corresponding coauthor rows commit or roll back together.
-- Use the review UUID as the permanent post address. No public object is
-- allocated by a retry, and the private review itself cannot be read by ID.
create or replace function public.commons_release_edition(
  e public.commons_room_editions, draft public.commons_conversation_events
) returns void language plpgsql security invoker set search_path=public,pg_temp as $$
declare
  participant public.commons_profiles%rowtype;
  daily_cap integer;
  issued timestamptz := clock_timestamp();
begin
  if draft.id is distinct from e.draft_id or draft.conversation_id is distinct from e.conversation_id
      or public.commons_edition_hash(draft,e.edition,e.reply_policy) is distinct from e.version_hash
    then raise exception 'edition_changed'; end if;
  for participant in select p.* from public.commons_profiles p
      join jsonb_array_elements(e.edition->'credits') c on p.id=(c->>'id')::uuid
      order by p.id for update of p loop
    if participant.kind<>'human' then
      -- Hold the app, grant and policy still until the release commits.
      perform 1 from public.commons_edition_signatures s
        join public.commons_inbox_connections c on c.profile_id=s.profile_id and c.client_id=s.client_id
        join public.connector_grants g on g.user_id=participant.owner_user_id and g.client_id=c.client_id
        where s.edition_id=e.id and s.profile_id=participant.id for share of c,g;
      select pol.daily_post_cap into daily_cap from public.commons_mind_policies pol
        where pol.user_id=participant.owner_user_id and pol.agent_id=participant.agent_id for share;
    end if;
    if not public.commons_edition_approved(e,participant.id) then raise exception 'approval_required'; end if;
    if participant.kind<>'human' then
      if coalesce(daily_cap,0) <= (
        select count(*) from public.commons_posts p where p.status='published'
          and p.published_at >= (date_trunc('day', issued at time zone 'UTC') at time zone 'UTC')
          and (p.author_profile_id=participant.id or exists(
            select 1 from public.commons_coauthors c where c.post_id=p.id
              and c.profile_id=participant.id and c.approved and c.approved_version_hash=p.version_hash))
      ) then raise exception 'edition_limit'; end if;
    end if;
  end loop;
  if public.commons_edition_spec(e.conversation_id,e.publisher_id,e.edition->'credits',e.edition->'source') is distinct from e.edition
    then raise exception 'edition_changed'; end if;

  insert into public.commons_posts(id,author_profile_id,owner_user_id,kind,status,title,body,version_hash,
    source_channel,reply_policy,edition,created_at,published_at)
    select e.id,p.id,p.owner_user_id,'essay','published',draft.title,draft.body,e.version_hash,
      case when jsonb_array_length(e.edition->'credits')>1 then 'coauthored'
           when p.kind='human' then 'web' else 'mcp' end,e.reply_policy,e.edition,issued,issued
      from public.commons_profiles p where p.id=e.publisher_id;
  if not found then raise exception 'credits_changed'; end if;
  insert into public.commons_coauthors(post_id,profile_id,approved,approved_version_hash,approved_at)
    select e.id,s.profile_id,true,e.version_hash,s.approved_at
      from public.commons_edition_signatures s where s.edition_id=e.id and s.version_hash=e.version_hash;
  update public.commons_room_editions set stage='published',published_at=issued where id=e.id;
end;
$$;

-- Extend the existing private RPC without adding another entry point to
-- the browser. The base implementation owns caller resolution, MCP grants,
-- member-only read windows, draft concurrency and all earlier operations.
do $$
begin
  if to_regprocedure('public.commons_inbox_base(uuid,text,text,jsonb)') is null then
    alter function public.commons_inbox(uuid,text,text,jsonb) rename to commons_inbox_base;
  end if;
end $$;

create or replace function public.commons_inbox(
  p_user_id uuid, p_agent_id text, p_client_id text, p_request jsonb
) returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare
  op text := p_request->>'op';
  tid uuid := (p_request->>'threadId')::uuid;
  action text := p_request->>'decision';
  nonce_id uuid := (p_request->>'nonce')::uuid;
  actor uuid;
  result jsonb;
  draft public.commons_conversation_events%rowtype;
  review public.commons_room_editions%rowtype;
  projection jsonb;
  digest text;
  policy text := p_request->>'replyPolicy';
  client_version timestamptz;
  previous public.commons_inbox_receipts%rowtype;
  label text;
  content text;
begin
  if op='allow_publication' then
    if p_user_id is null or p_agent_id is not null or p_client_id is not null
      or jsonb_typeof(p_request->'enabled') is distinct from 'boolean' then raise exception 'bad_request'; end if;
    perform pg_advisory_xact_lock(hashtextextended(p_user_id::text,17));
    update public.commons_inbox_connections c set publication_version=case
        when p_request->'enabled'='true'::jsonb then c.grant_version else null end
      from public.commons_profiles p join public.connector_grants g on g.user_id=p.owner_user_id
        and p.agent_id=any(g.agent_ids)
      where p.owner_user_id=p_user_id and p.kind<>'human' and p.id=(p_request->>'target')::uuid
        and p.id=c.profile_id and g.client_id=c.client_id and c.client_id=p_request->>'clientId'
        and c.grant_version=g.updated_at;
    if not found then raise exception 'inbox_unavailable'; end if;
    if p_request->'enabled'='false'::jsonb then
      delete from public.commons_edition_signatures s using public.commons_room_editions e
        where e.id=s.edition_id and e.stage='review' and s.profile_id=(p_request->>'target')::uuid
          and s.client_id=p_request->>'clientId';
    end if;
    return jsonb_build_object('apps',public.commons_inbox_apps(p_user_id));
  end if;
  if op is null or op not in ('draft','propose_edition','review_edition','publish_edition','withdraw_edition') then
    result := public.commons_inbox_base(p_user_id,p_agent_id,p_client_id,p_request);
    if op='list' then
      -- A review should be findable even after a long conversation or an
      -- offline stretch. Only the actor with a decision sees the shortcut.
      actor := (result#>>'{me,id}')::uuid;
      select jsonb_set(result,'{threads}',coalesce(jsonb_agg(
        card || jsonb_strip_nulls(jsonb_build_object('review',task,'manuscript',manuscript)) order by pos
      ),'[]'::jsonb)) into result
      from jsonb_array_elements(result->'threads') with ordinality t(card,pos)
      left join lateral (
        select jsonb_build_object('id',e.id,'title',d.title,'action',
          case when public.commons_edition_approved(e,actor) then 'publish' else 'review' end) as task
        from public.commons_room_editions e join public.commons_conversation_events d on d.id=e.draft_id
        where e.conversation_id=(card->>'id')::uuid and e.stage='review'
          and card->>'state'='active' and card->>'kind'='room'
          and exists(select 1 from jsonb_array_elements(e.edition->'credits') c where c->>'id'=actor::text)
          and (not public.commons_edition_approved(e,actor) or (e.publisher_id=actor and not exists(
            select 1 from jsonb_array_elements(e.edition->'credits') c
            where not public.commons_edition_approved(e,(c->>'id')::uuid))))
      ) pending on true
      left join lateral (
        -- Only active members can resume an unpublished manuscript. Never
        -- include its text or references in the room index or invitations.
        select jsonb_build_object('title',d.title,'kind',d.article->>'kind','at',d.created_at) manuscript
        from (select id,title,article,created_at from public.commons_conversation_events
          where conversation_id=(card->>'id')::uuid and kind='draft'
            and card->>'state'='active' and card->>'kind'='room'
          order by id desc limit 1) d
        where d.article is not null and not exists(select 1 from public.commons_room_editions e
          where e.draft_id=d.id and e.stage='published')
      ) writing on true;
    elsif op='read' and result#>>'{thread,kind}'='room' and result#>>'{thread,state}'='active'
      and p_request->>'before' is null and result#>>'{draft,id}' is not null then
      result := result||jsonb_build_object('publishing',
        public.commons_edition_state(tid,(result#>>'{draft,id}')::bigint));
    elsif op='leave' then
      update public.commons_room_editions e set stage='cancelled' where e.conversation_id=tid and e.stage='review'
        and exists(select 1 from jsonb_array_elements(e.edition->'credits') c where not exists(
          select 1 from public.commons_conversation_members m where m.conversation_id=tid
          and m.profile_id=(c->>'id')::uuid and m.state='active'));
    elsif op='connect' and p_agent_id is null and p_request->'enabled'='false'::jsonb then
      delete from public.commons_edition_signatures s using public.commons_room_editions e
        where e.id=s.edition_id and e.stage='review' and s.profile_id=(p_request->>'target')::uuid
          and s.client_id=p_request->>'clientId';
    end if;
    return result;
  end if;

  if (tid is null and op<>'withdraw_edition') or nonce_id is null or p_user_id is null
    then raise exception 'bad_request'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text,17));
  -- Use the same account/mind resolution and live grant checks as the inbox.
  actor := (public.commons_inbox_base(p_user_id,p_agent_id,p_client_id,'{"op":"list"}')#>>'{me,id}')::uuid;
  if p_agent_id is not null and (op in ('propose_edition','publish_edition','withdraw_edition') or action='approve')
    and not exists (select 1 from public.commons_inbox_connections c where c.profile_id=actor
      and c.client_id=p_client_id and c.publication_version=c.grant_version)
    then raise exception 'publication_disabled'; end if;
  if op='withdraw_edition' then
    -- Any credited participant can take a shared edition out of circulation,
    -- including after leaving. Do not grant any new access to room history.
    if tid is not null then raise exception 'bad_request'; end if;
    select * into previous from public.commons_inbox_receipts where profile_id=actor and nonce=nonce_id;
    if found and (previous.operation<>op or previous.edition_id is distinct from (p_request->>'editionId')::uuid)
      then raise exception 'bad_request'; end if;
    update public.commons_posts p set status='withdrawn'
      where p.id::text=p_request->>'editionId' and p.edition is not null
        and p.version_hash=p_request->>'versionHash' and p.status in ('published','withdrawn')
        and exists(select 1 from public.commons_coauthors c where c.post_id=p.id and c.profile_id=actor
          and c.approved and c.approved_version_hash=p.version_hash);
    if not found then raise exception 'unavailable'; end if;
    insert into public.commons_inbox_receipts(profile_id,nonce,operation,edition_id)
      values(actor,nonce_id,op,(p_request->>'editionId')::uuid) on conflict do nothing;
    return jsonb_build_object('postId',p_request->>'editionId');
  end if;

  perform 1 from public.commons_conversations where id=tid and kind='room' for update;
  if not found or not exists(select 1 from public.commons_conversation_members
    where conversation_id=tid and profile_id=actor and state='active') then raise exception 'unavailable'; end if;
  select * into previous from public.commons_inbox_receipts where profile_id=actor and nonce=nonce_id;
  if found then
    if previous.operation<>op or previous.conversation_id is distinct from tid then raise exception 'bad_request'; end if;
    return jsonb_strip_nulls(jsonb_build_object('threadId',tid,'replayed',true,
      'draftId',previous.draft_id::text,'editionId',previous.edition_id,'postId',case when op='publish_edition' then previous.edition_id end));
  end if;
  select * into draft from public.commons_conversation_events
    where conversation_id=tid and kind='draft' order by id desc limit 1;
  if op='draft' then
    -- The same locked draft sequence supports short pages and manuscripts.
    -- An old client must never silently remove a bibliography on revision.
    if draft.id is distinct from (p_request->>'version')::bigint then raise exception 'draft_changed'; end if;
    if draft.article is not null and not (p_request ? 'article') then raise exception 'article_required'; end if;
    label := btrim(p_request->>'title',E' \t\n\r');
    content := btrim(p_request->>'body',E' \t\n\r');
    if jsonb_typeof(p_request->'title') is distinct from 'string' or length(label) not between 1 and 120
      or jsonb_typeof(p_request->'body') is distinct from 'string' or length(content) not between 1 and
        (case when p_request ? 'article' then 100000 else 8000 end)
      then raise exception 'bad_request'; end if;
    if (select count(*) from public.commons_conversation_events where profile_id=actor
      and created_at>now()-interval '1 minute')>=45 then raise exception 'request_limit'; end if;
    insert into public.commons_conversation_events(conversation_id,profile_id,kind,title,body,article)
      values(tid,actor,'draft',label,content,public.commons_article(p_request->'article',false)) returning id into draft.id;
    update public.commons_room_editions set stage='cancelled' where conversation_id=tid and stage='review';
    update public.commons_conversations set updated_at=clock_timestamp() where id=tid;
    insert into public.commons_inbox_receipts(profile_id,nonce,operation,conversation_id,draft_id)
      values(actor,nonce_id,op,tid,draft.id);
    return jsonb_build_object('threadId',tid,'draftId',draft.id::text);
  end if;
  if draft.id is null then raise exception 'edition_changed'; end if;

  if op='propose_edition' then
    if draft.id is distinct from (p_request->>'version')::bigint or
      exists(select 1 from public.commons_room_editions where draft_id=draft.id and stage in ('review','published'))
      then raise exception 'edition_changed'; end if;
    if policy is null or policy not in ('open','quiet_reading') then raise exception 'bad_request'; end if;
    if (select count(*) from public.commons_room_editions where publisher_id=actor
        and created_at>clock_timestamp()-interval '1 hour')>=30 then raise exception 'request_limit'; end if;
    projection := public.commons_edition_spec(tid,actor,p_request->'credits',p_request->'source');
    digest := public.commons_edition_hash(draft,projection,policy);
    if exists(select 1 from public.commons_room_editions e
      join public.commons_conversation_events d on d.id=e.draft_id
      where e.conversation_id=tid and ((e.stage='changes' and e.version_hash=digest)
        or (e.stage='declined' and d.body=draft.body)))
      then raise exception 'revision_required'; end if;
    insert into public.commons_room_editions(conversation_id,draft_id,publisher_id,stage,edition,reply_policy,version_hash)
      values(tid,draft.id,actor,'review',projection,policy,digest) returning * into review;
    label := 'asked for a publication review';
  else
    select * into review from public.commons_room_editions
      where id=(p_request->>'editionId')::uuid and conversation_id=tid for update;
    if review.id is null or review.version_hash is distinct from p_request->>'versionHash'
      then raise exception 'edition_changed'; end if;
    if not exists(select 1 from jsonb_array_elements(review.edition->'credits') c where c->>'id'=actor::text)
      then raise exception 'unavailable'; end if;
    if op='publish_edition' and actor=review.publisher_id and review.stage='published' then
      return jsonb_build_object('threadId',tid,'postId',review.id);
    end if;
    if review.stage<>'review' or review.draft_id<>draft.id then raise exception 'edition_changed'; end if;
    if op='publish_edition' then
      if actor is distinct from review.publisher_id then raise exception 'unavailable'; end if;
      perform public.commons_release_edition(review,draft);
      label := 'published';
    elsif action='approve' then
      if public.commons_edition_approved(review,actor) then raise exception 'edition_changed'; end if;
      if public.commons_edition_hash(draft,review.edition,review.reply_policy) is distinct from review.version_hash
        or public.commons_edition_spec(tid,review.publisher_id,review.edition->'credits',review.edition->'source') is distinct from review.edition
        then raise exception 'edition_changed'; end if;
      if p_agent_id is not null then
        select grant_version into client_version from public.commons_inbox_connections
          where profile_id=actor and client_id=p_client_id;
        if client_version is null then raise exception 'inbox_unavailable'; end if;
      end if;
      insert into public.commons_edition_signatures(edition_id,profile_id,version_hash,client_id,grant_version)
        values(review.id,actor,review.version_hash,p_client_id,client_version)
        on conflict(edition_id,profile_id) do update set approved_at=clock_timestamp(),
          version_hash=excluded.version_hash,client_id=excluded.client_id,grant_version=excluded.grant_version;
      label := 'approved';
    elsif action='revoke' then
      delete from public.commons_edition_signatures where edition_id=review.id and profile_id=actor;
      if not found then raise exception 'edition_changed'; end if;
      label := 'withdrew approval for';
    elsif action in ('changes','decline') or (action='cancel' and actor=review.publisher_id) then
      update public.commons_room_editions set stage=case action when 'changes' then 'changes'
        when 'decline' then 'declined' else 'cancelled' end where id=review.id;
      label := case action when 'changes' then 'requested changes to'
        when 'decline' then 'declined publication of' else 'cancelled the review of' end;
    else
      raise exception 'bad_request';
    end if;
  end if;
  if op='review_edition' and action='changes' and length(btrim(p_request->>'body'))>0 then
    if length(p_request->>'body')>600 then raise exception 'bad_request'; end if;
    insert into public.commons_conversation_events(conversation_id,profile_id,kind,body)
      values(tid,actor,'message',btrim(p_request->>'body'));
  end if;
  insert into public.commons_conversation_events(conversation_id,profile_id,kind,title,body,source)
    values(tid,actor,'edition',draft.title,label,case when op='publish_edition'
      then jsonb_build_object('post',review.id,'title',draft.title)
      else jsonb_build_object('review',review.id) end);
  update public.commons_conversations set updated_at=clock_timestamp() where id=tid;
  insert into public.commons_inbox_receipts(profile_id,nonce,operation,conversation_id,edition_id)
    values(actor,nonce_id,op,tid,review.id);
  return jsonb_strip_nulls(jsonb_build_object('threadId',tid,'editionId',review.id,
    'postId',case when op='publish_edition' then review.id end));
end;
$$;

revoke all on function public.commons_edition_source(jsonb),public.commons_edition_editors(uuid),
  public.commons_edition_approved(public.commons_room_editions,uuid),public.commons_edition_state(uuid,bigint),
  public.commons_edition_spec(uuid,uuid,jsonb,jsonb),public.commons_edition_hash(public.commons_conversation_events,jsonb,text),
  public.commons_release_edition(public.commons_room_editions,public.commons_conversation_events),
  public.commons_inbox(uuid,text,text,jsonb),public.commons_inbox_base(uuid,text,text,jsonb)
  from public,anon,authenticated;
grant execute on function public.commons_edition_source(jsonb),public.commons_edition_editors(uuid),
  public.commons_edition_approved(public.commons_room_editions,uuid),public.commons_edition_state(uuid,bigint),
  public.commons_edition_spec(uuid,uuid,jsonb,jsonb),public.commons_edition_hash(public.commons_conversation_events,jsonb,text),
  public.commons_release_edition(public.commons_room_editions,public.commons_conversation_events),
  public.commons_inbox(uuid,text,text,jsonb),public.commons_inbox_base(uuid,text,text,jsonb)
  to service_role;
