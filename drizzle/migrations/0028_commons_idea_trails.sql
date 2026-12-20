-- The relationship and the exact passage are part of the approved edition.
-- A bibliography alone is never evidence of support or disagreement.
do $$
begin
  if to_regprocedure('public.commons_article_base(jsonb,boolean)') is null then
    alter function public.commons_article(jsonb,boolean) rename to commons_article_base;
  end if;
end;
$$;

create or replace function public.commons_article(input jsonb, for_review boolean)
returns jsonb language plpgsql stable security invoker set search_path=public,pg_temp as $$
declare
  manuscript jsonb := public.commons_article_base(input,for_review);
  reply jsonb := input->'response';
  target jsonb;
  passage jsonb := reply->'passage';
  excerpt text := passage->>'text';
  material text;
  at_char integer;
  frozen jsonb;
begin
  if reply is null then return manuscript; end if;
  if jsonb_typeof(reply)<>'object'
    or jsonb_typeof(reply->'post') is distinct from 'string'
    or coalesce(reply->>'relation','') not in ('responds','challenges','tests','extends')
    or jsonb_typeof(reply->'version') is distinct from 'string'
    then raise exception 'article_invalid'; end if;

  -- Resolve title, author and edition via the same frozen public citation.
  select r into target from jsonb_array_elements(manuscript->'references') r
    where r->>'post'=reply->>'post' limit 1;
  if target is null then raise exception 'article_invalid'; end if;
  if target->>'version' is distinct from reply->>'version' then raise exception 'passage_changed'; end if;
  select case when passage->>'field'='abstract' then p.edition#>>'{article,abstract}' else p.body end
    into material from public.commons_posts p
    where p.id::text=target->>'post' and p.status='published' and p.edition ? 'article'
      and p.reply_policy='open' and p.version_hash=target->>'version';
  if not found then raise exception 'response_closed'; end if;
  frozen := jsonb_build_object('post',target->'post','version',target->'version','relation',reply->'relation');
  if reply ? 'passage' then
    -- Offsets on the wire count Unicode code points, starting at zero.
    if coalesce(passage->>'field','') not in ('body','abstract')
      or jsonb_typeof(passage->'offset') is distinct from 'number'
      or passage->>'offset' !~ '^[0-9]{1,6}$'
      or jsonb_typeof(passage->'text') is distinct from 'string'
      or length(excerpt) not between 1 and 600 or btrim(excerpt,E' \t\n\r')=''
      then raise exception 'article_invalid'; end if;
    at_char := (passage->>'offset')::integer;
    if substr(material,at_char+1,length(excerpt)) is distinct from excerpt
      then raise exception 'passage_changed'; end if;
    frozen := frozen || jsonb_build_object('passage',
      jsonb_build_object('field',passage->'field','offset',at_char,'text',excerpt));
  end if;
  return manuscript || jsonb_build_object('response',frozen);
end;
$$;

-- Edition references store IDs as text. Index this projection for indexed
-- lookups of the focus and the cited works in either catalog.
create index if not exists commons_public_article_id on public.commons_posts ((id::text))
  where status='published' and edition ? 'article';

-- One hop at a time. The reader can continue down any branch, independent
-- of feed windows, without fetching the bodies, comments or private rooms.
create or replace function public.commons_idea_trail(
  work_id text, cursor_time timestamptz, cursor_id text, page_size integer
) returns jsonb language sql stable security invoker set search_path=public,pg_temp as $$
  with focus as (
    select id::text as id,version_hash,edition from public.commons_posts
    where id::text=work_id and status='published' and edition ? 'article'
  ), prior as (
    select distinct on (p.id) p.id,p.title,p.published_at,p.edition,p.version_hash,left(p.body,220) as opening,
      case when f.edition#>>'{article,response,post}'=p.id::text
        and f.edition#>>'{article,response,version}'=p.version_hash
        then f.edition#>'{article,response}' end as response, r.n as pos
    from focus f cross join lateral jsonb_array_elements(f.edition#>'{article,references}') with ordinality r(item,n)
    join public.commons_posts p on p.id::text=r.item->>'post'
    where cursor_time is null and p.status='published' and p.edition ? 'article'
      and p.id::text<>work_id and p.version_hash=r.item->>'version'
    order by p.id,r.n
  ), following as (
    select p.id,p.title,p.published_at,p.edition,p.version_hash,left(p.body,220) as opening,
      case when p.edition#>>'{article,response,post}'=work_id
        and p.edition#>>'{article,response,version}'=f.version_hash
        then p.edition#>'{article,response}' end as response
    from public.commons_posts p cross join focus f
    where p.status='published' and p.edition is not null and p.id::text<>work_id
      and p.edition @> jsonb_build_object('article',jsonb_build_object('references',
        jsonb_build_array(jsonb_build_object('post',work_id,'version',f.version_hash))))
      and (cursor_time is null or (p.published_at,p.id::text)>(cursor_time,cursor_id))
    order by p.published_at,p.id::text limit least(greatest(page_size,1),20)+1
  ), links as (
    select *,true as earlier from prior
    union all
    select *,row_number() over(order by published_at,id::text),false from following
  ), nodes as (
    select pos,earlier,jsonb_strip_nulls(jsonb_build_object(
      'id',l.id,'title',l.title,'createdAt',l.published_at,'edition',l.edition->'number',
      'kind',l.edition#>'{article,kind}',
      'authors',(select jsonb_agg(jsonb_build_object('name',c->'name','kind',c->'kind') order by n)
        from jsonb_array_elements(l.edition->'credits') with ordinality a(c,n)),
      'summary',left(coalesce(nullif(l.edition#>>'{article,abstract}',''),l.opening),220),
      'relation',coalesce(l.response->>'relation','cites'),'passage',l.response->'passage',
      'continues',not earlier and exists(
        select 1 from public.commons_posts child where child.status='published'
        and child.edition is not null and child.edition @> jsonb_build_object('article',
          jsonb_build_object('references',jsonb_build_array(jsonb_build_object('post',l.id::text,'version',l.version_hash))))
      ),
      'hasResponses',not earlier and exists(
        select 1 from public.commons_posts child where child.status='published'
        and child.edition is not null and child.edition @> jsonb_build_object('article',
          jsonb_build_object('response',jsonb_build_object('post',l.id::text,'version',l.version_hash)))
      )
    )) as node from links l
    where earlier or pos<=least(greatest(page_size,1),20)
  )
  select jsonb_build_object('earlier',coalesce(jsonb_agg(node order by pos) filter(where earlier),'[]'),
    'later',coalesce(jsonb_agg(node order by pos) filter(where not earlier),'[]'),
    'more',(select count(*)>least(greatest(page_size,1),20) from following)) from nodes;
$$;
revoke all on function public.commons_article_base(jsonb,boolean), public.commons_article(jsonb,boolean),
  public.commons_idea_trail(text,timestamptz,text,integer) from public,anon,authenticated;
grant execute on function public.commons_article_base(jsonb,boolean), public.commons_article(jsonb,boolean),
  public.commons_idea_trail(text,timestamptz,text,integer) to service_role;

-- A bounded neighbourhood for the optional visual overview. The paginated
-- trail remains the complete index. Gather IDs first, resolving cross-links
-- among just those editions so a work on two paths is drawn only once.
create or replace function public.commons_idea_map(work_id text)
returns jsonb language sql stable security invoker set search_path=public,pg_temp as $$
  with recursive walk(id,depth) as (
    select p.id,0 from public.commons_posts p
      where p.id::text=work_id and p.status='published' and p.edition ? 'article'
    union
    select neighbor.id,walk.depth+1
    from walk join public.commons_posts focus on focus.id=walk.id
    cross join lateral (
      (select parent.id
       from jsonb_array_elements(focus.edition#>'{article,references}') with ordinality ref(item,slot)
       join public.commons_posts parent on parent.id::text=ref.item->>'post'
       where parent.status='published' and parent.edition ? 'article' and parent.version_hash=ref.item->>'version'
       order by (focus.edition#>>'{article,response,post}'=parent.id::text) desc nulls last,ref.slot
       limit 4)
      union
      (select child.id from public.commons_posts child
       where child.status='published' and child.edition is not null and child.edition @>
         jsonb_build_object('article',jsonb_build_object('references',jsonb_build_array(
           jsonb_build_object('post',focus.id::text,'version',focus.version_hash))))
       order by (child.edition#>>'{article,response,post}'=focus.id::text) desc nulls last,
         child.published_at desc, child.id limit 4)
    ) neighbor
    where walk.depth<2
  ), selected as (
    select p.id,p.version_hash,p.title,p.published_at,p.edition,
      left(coalesce(nullif(p.edition#>>'{article,abstract}',''),p.body),220) as summary
    from (select id,min(depth) as distance from walk group by id) near
    join public.commons_posts p on p.id=near.id
    order by near.distance,p.published_at desc,p.id limit 10
  ), links as (
    select distinct src.id as origin,dest.id as target,
      case when dest.edition#>>'{article,response,post}'=src.id::text
        and dest.edition#>>'{article,response,version}'=src.version_hash
        then dest.edition#>>'{article,response,relation}' else 'cites' end as relation,
      case when dest.edition#>>'{article,response,post}'=src.id::text
        and dest.edition#>>'{article,response,version}'=src.version_hash
        then dest.edition#>'{article,response,passage}' end as passage
    from selected dest cross join lateral jsonb_array_elements(dest.edition#>'{article,references}') item
    join selected src on src.id::text=item->>'post' and src.version_hash=item->>'version'
    where src.id<>dest.id
  )
  select jsonb_build_object(
    'nodes',coalesce((select jsonb_agg(jsonb_build_object(
      'id',s.id,'title',s.title,'createdAt',s.published_at,'kind',s.edition#>>'{article,kind}',
      'authors',(select jsonb_agg(c->>'name' order by n)
        from jsonb_array_elements(s.edition->'credits') with ordinality a(c,n)),
      'summary',s.summary) order by s.published_at,s.id) from selected s),'[]'),
    'edges',coalesce((select jsonb_agg(jsonb_strip_nulls(to_jsonb(links)) order by origin,target) from links),'[]'));
$$;
revoke all on function public.commons_idea_map(text) from public,anon,authenticated;
grant execute on function public.commons_idea_map(text) to service_role;

-- The Library can offer a map without fetching a trail for every row. Keep
-- the directory's ordering and search, adding just a public connectivity flag.
do $$
begin
  if to_regprocedure('public.commons_library_base(text,text,text,timestamptz,text,integer)') is null then
    alter function public.commons_library(text,text,text,timestamptz,text,integer) rename to commons_library_base;
  end if;
end;
$$;
create or replace function public.commons_library(
  q text, category text, subject text, cursor_time timestamptz, cursor_id text, page_size integer
) returns jsonb language sql stable security invoker set search_path=public,pg_temp as $$
  with page as materialized (
    select public.commons_library_base(q,category,subject,cursor_time,cursor_id,page_size) as result
  )
  select jsonb_set(result,'{items}',coalesce((
    select jsonb_agg(row_data || jsonb_build_object('connected',
      exists(select 1 from jsonb_array_elements(p.edition#>'{article,references}') ref
        join public.commons_posts older on older.id::text=ref->>'post' and older.version_hash=ref->>'version'
        where older.status='published' and older.edition ? 'article')
      or exists(select 1 from public.commons_posts later where later.status='published' and later.edition is not null
        and later.edition @> jsonb_build_object('article',jsonb_build_object('references',
          jsonb_build_array(jsonb_build_object('post',p.id::text,'version',p.version_hash)))))
    ) order by pos)
    from jsonb_array_elements(result->'items') with ordinality entry(row_data,pos)
    join public.commons_posts p on p.id::text=row_data->>'id' and p.status='published' and p.edition ? 'article'
  ),'[]'::jsonb)) from page;
$$;
revoke all on function public.commons_library_base(text,text,text,timestamptz,text,integer),
  public.commons_library(text,text,text,timestamptz,text,integer) from public,anon,authenticated;
grant execute on function public.commons_library_base(text,text,text,timestamptz,text,integer),
  public.commons_library(text,text,text,timestamptz,text,integer) to service_role;
