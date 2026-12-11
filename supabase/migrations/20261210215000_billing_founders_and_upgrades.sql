-- Live Messages accounts alone consume founding positions; preserve existing benefits.
create sequence if not exists public.billing_live_imessage_position_seq;
revoke all on sequence public.billing_live_imessage_position_seq from anon,authenticated;
grant all on sequence public.billing_live_imessage_position_seq to service_role;
alter table public.billing_wallets add column if not exists founding_imessage_position bigint;
create unique index if not exists billing_founder_imessage_position_idx on public.billing_wallets(founding_imessage_position) where founding_imessage_position is not null;
-- Existing live Messages identities keep their earned order; test and web positions are excluded.
with ranked as (
 select w.id,row_number() over(order by w.created_at,w.id) as position from public.billing_wallets w
 where w.environment='live' and exists(select 1 from public.billing_identities i where i.wallet_id=w.id and i.environment='live')
) update public.billing_wallets w set founding_imessage_position=r.position from ranked r where w.id=r.id and w.founding_imessage_position is null;
select setval('public.billing_live_imessage_position_seq',greatest(1,coalesce((select max(founding_imessage_position) from public.billing_wallets),0)),exists(select 1 from public.billing_wallets where founding_imessage_position is not null));

CREATE OR REPLACE FUNCTION public.billing_find_or_create_user_wallet(p_user_id uuid, p_environment text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_wallet_id uuid;
  v_position bigint;
  v_credits integer;
begin
  if p_environment not in ('sandbox', 'live') then
    raise exception 'invalid_environment';
  end if;
  if p_user_id is null then
    raise exception 'invalid_user_id';
  end if;

  perform pg_advisory_xact_lock(hashtext('user:' || p_environment || ':' || p_user_id::text));

  select id into v_wallet_id
  from public.billing_wallets
  where user_id = p_user_id
    and environment = p_environment
    and merged_into is null
  limit 1;

  if v_wallet_id is not null then
    return v_wallet_id;
  end if;

  v_position := nextval('public.billing_wallet_position_seq');
  v_credits := 40;

  insert into public.billing_wallets (
    environment,
    user_id,
    founding_position,
    founding_byok_free,
    byok_source,
    plan,
    status,
    monthly_balance
  ) values (
    p_environment,
    p_user_id,
    v_position,
    false,
    'none',
    'trial',
    'trial',
    v_credits
  ) returning id into v_wallet_id;

  insert into public.billing_ledger (
    wallet_id,
    entry_kind,
    payment_source,
    monthly_delta,
    credits,
    breakdown
  ) values (
    v_wallet_id,
    'trial_grant',
    'promo',
    v_credits,
    v_credits,
    jsonb_build_object('founding_position', v_position)
  );

  return v_wallet_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.billing_find_or_create_wallet(p_imessage_account_id text, p_environment text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_wallet_id uuid;
  v_merged_into uuid;
  v_position bigint;
  v_founder_position bigint;
begin
  if p_environment not in ('sandbox', 'live') then
    raise exception 'invalid_environment';
  end if;
  if p_imessage_account_id is null
    or char_length(p_imessage_account_id) < 1
    or char_length(p_imessage_account_id) > 128
    or p_imessage_account_id !~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'
    or p_imessage_account_id ~ '^\+?[0-9][0-9 .()\-]{5,}$' then
    raise exception 'invalid_imessage_account_id';
  end if;

  perform pg_advisory_xact_lock(hashtext(p_environment || ':' || p_imessage_account_id));

  select w.id, w.merged_into into v_wallet_id, v_merged_into
  from public.billing_identities i
  join public.billing_wallets w on w.id = i.wallet_id
  where i.environment = p_environment
    and i.imessage_account_id = p_imessage_account_id;

  if v_wallet_id is not null then
    return coalesce(v_merged_into, v_wallet_id);
  end if;

  v_position := nextval('public.billing_wallet_position_seq');
  if p_environment='live' then v_founder_position:=nextval('public.billing_live_imessage_position_seq'); end if;
  insert into public.billing_wallets (
    environment, founding_position, founding_imessage_position, founding_byok_free, byok_source,
    plan, status, monthly_balance
  ) values (
    p_environment,
    v_position,
    v_founder_position,
    coalesce(v_founder_position <= 50,false),
    case when v_founder_position <= 50 then 'founding_50' else 'none' end,
    'trial',
    'trial',
    case when v_founder_position <= 150 then 100 else 40 end
  ) returning id into v_wallet_id;

  insert into public.billing_ledger (
    wallet_id, entry_kind, payment_source, external_tx_id,
    monthly_delta, credits, breakdown
  ) values (
    v_wallet_id, 'trial_grant', 'promo', 'founding:' || v_wallet_id::text,
    case when v_founder_position <= 150 then 100 else 40 end,
    case when v_founder_position <= 150 then 100 else 40 end,
    jsonb_build_object('founding_position', v_position)
  );

  insert into public.billing_identities (wallet_id, environment, imessage_account_id)
  values (v_wallet_id, p_environment, p_imessage_account_id);

  return v_wallet_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.billing_entitlement(p_imessage_account_id text, p_environment text, p_user_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(ok boolean, plan text, status text, founding_byok_free boolean, monthly_balance integer, topup_balance integer, total_balance integer, byok_allowed boolean, drops_allowed boolean, default_model text, byok_source text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_wallet_id uuid;
  v_wallet public.billing_wallets%rowtype;
  v_paid_active boolean;
  v_byok boolean;
  v_source text;
begin
  v_wallet_id := public.billing_find_or_create_wallet(p_imessage_account_id, p_environment);
  if p_user_id is not null then
    v_wallet_id := public.billing_merge_wallet(v_wallet_id, p_user_id);
  end if;
  perform public.billing_refresh_wallet(v_wallet_id);
  select * into v_wallet from public.billing_wallets where id = v_wallet_id;

  v_paid_active := (v_wallet.status in ('active','trialing','past_due') and (v_wallet.current_period_end is null or v_wallet.current_period_end > now()))
    or (v_wallet.status='canceled' and v_wallet.current_period_end > now());
  v_byok := v_wallet.founding_byok_free
    or v_wallet.byok_source = 'mnemos_holder'
    or (v_paid_active and v_wallet.plan in ('line_pass', 'starter', 'plus', 'pro'));
  v_source := case
    when v_wallet.founding_byok_free then 'founding_50'
    when v_wallet.byok_source = 'mnemos_holder' then 'mnemos_holder'
    when v_paid_active and v_wallet.plan = 'line_pass' then 'line_pass'
    when v_paid_active and v_wallet.plan in ('starter', 'plus', 'pro') then 'paid_plan'
    else 'none' end;

  return query select
    true,
    v_wallet.plan,
    v_wallet.status,
    v_wallet.founding_byok_free,
    v_wallet.monthly_balance,
    v_wallet.topup_balance,
    v_wallet.monthly_balance + v_wallet.topup_balance,
    v_byok,
    v_byok or (v_wallet.plan = 'trial' and v_wallet.monthly_balance + v_wallet.topup_balance > 0),
    case when v_wallet.plan in ('trial', 'pro', 'line_pass') then 'opus-5.5' else 'sonnet-5.5' end,
    v_source;
end;
$function$;

create or replace function public.billing_grant_upgrade(p_wallet_id uuid,p_environment text,p_subscription_id text,p_invoice_id text,p_credits integer,p_price_id text)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare v_wallet public.billing_wallets%rowtype; v_inserted integer;
begin
 if p_credits <= 0 or p_credits > 850 then raise exception 'invalid_upgrade_credits'; end if;
 select * into v_wallet from public.billing_wallets where id=p_wallet_id and environment=p_environment for update;
 if not found then raise exception 'wallet_environment_mismatch'; end if;
 if v_wallet.merged_into is not null then perform public.billing_grant_upgrade(v_wallet.merged_into,p_environment,p_subscription_id,p_invoice_id,p_credits,p_price_id); return; end if;
 if v_wallet.stripe_subscription_id <> p_subscription_id then raise exception 'subscription_mismatch'; end if;
 insert into public.billing_ledger(wallet_id,entry_kind,payment_source,external_tx_id,credits,monthly_delta,breakdown)
 values(v_wallet.id,'monthly_grant','stripe','upgrade:'||p_environment||':'||p_invoice_id,p_credits,p_credits,jsonb_build_object('upgrade',true,'price_id',p_price_id,'invoice_id',p_invoice_id)) on conflict(external_tx_id) do nothing;
 get diagnostics v_inserted=row_count;
 if v_inserted>0 then update public.billing_wallets set monthly_balance=monthly_balance+p_credits,updated_at=now() where id=v_wallet.id; end if;
end; $$;
revoke execute on function public.billing_grant_upgrade(uuid,text,text,text,integer,text) from public,anon,authenticated;
grant execute on function public.billing_grant_upgrade(uuid,text,text,text,integer,text) to service_role;
revoke execute on function public.billing_find_or_create_user_wallet(uuid,text) from public,anon,authenticated;
grant execute on function public.billing_find_or_create_user_wallet(uuid,text) to service_role;
revoke execute on function public.billing_find_or_create_wallet(text,text) from public,anon,authenticated;
grant execute on function public.billing_find_or_create_wallet(text,text) to service_role;
revoke execute on function public.billing_entitlement(text,text,uuid) from public,anon,authenticated;
grant execute on function public.billing_entitlement(text,text,uuid) to service_role;
