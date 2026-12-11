create sequence public.billing_wallet_position_seq start with 1;

create table public.billing_wallets (
  id uuid primary key default gen_random_uuid(),
  environment text not null default 'sandbox' check (environment in ('sandbox', 'live')),
  user_id uuid,
  merged_into uuid references public.billing_wallets(id),
  founding_position bigint not null unique,
  founding_byok_free boolean not null default false,
  byok_source text not null default 'none' check (byok_source in ('founding_50', 'line_pass', 'paid_plan', 'mnemos_holder', 'none')),
  plan text not null default 'trial' check (plan in ('trial', 'line_pass', 'starter', 'plus', 'pro')),
  status text not null default 'trial',
  monthly_balance integer not null default 0 check (monthly_balance >= 0),
  topup_balance integer not null default 0 check (topup_balance >= 0),
  stripe_customer_id text,
  stripe_subscription_id text,
  current_period_start timestamptz,
  current_period_end timestamptz,
  next_credit_grant_at timestamptz,
  cancel_at_period_end boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index billing_wallets_user_environment_unique
  on public.billing_wallets (user_id, environment)
  where user_id is not null and merged_into is null;
create index billing_wallets_subscription_idx on public.billing_wallets (stripe_subscription_id);
create index billing_wallets_merged_into_idx on public.billing_wallets (merged_into);

create table public.billing_identities (
  id uuid primary key default gen_random_uuid(),
  wallet_id uuid not null references public.billing_wallets(id) on delete cascade,
  environment text not null check (environment in ('sandbox', 'live')),
  imessage_account_id text not null,
  created_at timestamptz not null default now(),
  unique (environment, imessage_account_id)
);
create index billing_identities_wallet_idx on public.billing_identities (wallet_id);

create table public.billing_ledger (
  id uuid primary key default gen_random_uuid(),
  wallet_id uuid not null references public.billing_wallets(id) on delete cascade,
  entry_kind text not null check (entry_kind in ('trial_grant', 'monthly_grant', 'topup', 'debit', 'merge')),
  payment_source text not null default 'promo' check (payment_source in ('stripe', 'solana_mnemos', 'promo')),
  external_tx_id text unique,
  turn_id text unique,
  monthly_delta integer not null default 0,
  topup_delta integer not null default 0,
  credits integer not null,
  breakdown jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index billing_ledger_wallet_created_idx on public.billing_ledger (wallet_id, created_at desc);

create table public.billing_checkout_intents (
  id uuid primary key default gen_random_uuid(),
  wallet_id uuid not null references public.billing_wallets(id) on delete cascade,
  environment text not null check (environment in ('sandbox', 'live')),
  token_hash text not null unique,
  price_id text not null,
  kind text not null check (kind in ('plan', 'topup')),
  status text not null default 'open' check (status in ('open', 'complete', 'expired')),
  stripe_session_id text unique,
  account_link_required boolean not null default false,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);
create index billing_checkout_intents_wallet_idx on public.billing_checkout_intents (wallet_id);

create table public.billing_events (
  external_tx_id text primary key,
  environment text not null check (environment in ('sandbox', 'live')),
  event_type text not null,
  processed_at timestamptz not null default now()
);

grant all on public.billing_wallets to service_role;
grant all on public.billing_identities to service_role;
grant all on public.billing_ledger to service_role;
grant all on public.billing_checkout_intents to service_role;
grant all on public.billing_events to service_role;
grant usage, select on sequence public.billing_wallet_position_seq to service_role;

alter table public.billing_wallets enable row level security;
alter table public.billing_identities enable row level security;
alter table public.billing_ledger enable row level security;
alter table public.billing_checkout_intents enable row level security;
alter table public.billing_events enable row level security;

create or replace function public.billing_find_or_create_wallet(
  p_imessage_account_id text,
  p_environment text
) returns uuid
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_wallet_id uuid;
  v_merged_into uuid;
  v_position bigint;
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
  insert into public.billing_wallets (
    environment, founding_position, founding_byok_free, byok_source,
    plan, status, monthly_balance
  ) values (
    p_environment,
    v_position,
    v_position <= 50,
    case when v_position <= 50 then 'founding_50' else 'none' end,
    'trial',
    'trial',
    case when v_position <= 150 then 100 else 40 end
  ) returning id into v_wallet_id;

  insert into public.billing_ledger (
    wallet_id, entry_kind, payment_source, external_tx_id,
    monthly_delta, credits, breakdown
  ) values (
    v_wallet_id, 'trial_grant', 'promo', 'founding:' || v_wallet_id::text,
    case when v_position <= 150 then 100 else 40 end,
    case when v_position <= 150 then 100 else 40 end,
    jsonb_build_object('founding_position', v_position)
  );

  insert into public.billing_identities (wallet_id, environment, imessage_account_id)
  values (v_wallet_id, p_environment, p_imessage_account_id);

  return v_wallet_id;
end;
$$;

create or replace function public.billing_merge_wallet(
  p_source_wallet_id uuid,
  p_user_id uuid
) returns uuid
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_source public.billing_wallets%rowtype;
  v_target public.billing_wallets%rowtype;
  v_target_id uuid;
begin
  select * into v_source from public.billing_wallets where id = p_source_wallet_id for update;
  if not found then raise exception 'wallet_not_found'; end if;
  if v_source.merged_into is not null then return v_source.merged_into; end if;
  if v_source.user_id = p_user_id then return v_source.id; end if;

  perform pg_advisory_xact_lock(hashtext(v_source.environment || ':user:' || p_user_id::text));
  select * into v_target
  from public.billing_wallets
  where environment = v_source.environment and user_id = p_user_id and merged_into is null
  for update;

  if not found then
    update public.billing_wallets
    set user_id = p_user_id,
        byok_source = case when founding_byok_free then 'founding_50' else byok_source end,
        updated_at = now()
    where id = v_source.id;
    return v_source.id;
  end if;

  v_target_id := v_target.id;
  insert into public.billing_ledger (
    wallet_id, entry_kind, payment_source, external_tx_id,
    monthly_delta, topup_delta, credits, breakdown
  ) values (
    v_target_id, 'merge', 'promo', 'merge:' || v_source.id::text || ':' || v_target_id::text,
    v_source.monthly_balance, v_source.topup_balance,
    v_source.monthly_balance + v_source.topup_balance,
    jsonb_build_object('source_wallet_id', v_source.id)
  ) on conflict (external_tx_id) do nothing;

  update public.billing_wallets
  set monthly_balance = v_target.monthly_balance + v_source.monthly_balance,
      topup_balance = v_target.topup_balance + v_source.topup_balance,
      founding_byok_free = v_target.founding_byok_free or v_source.founding_byok_free,
      byok_source = case
        when v_target.founding_byok_free or v_source.founding_byok_free then 'founding_50'
        else v_target.byok_source
      end,
      stripe_customer_id = coalesce(v_target.stripe_customer_id, v_source.stripe_customer_id),
      stripe_subscription_id = coalesce(v_target.stripe_subscription_id, v_source.stripe_subscription_id),
      plan = case when v_target.stripe_subscription_id is null and v_source.stripe_subscription_id is not null then v_source.plan else v_target.plan end,
      status = case when v_target.stripe_subscription_id is null and v_source.stripe_subscription_id is not null then v_source.status else v_target.status end,
      current_period_start = case when v_target.stripe_subscription_id is null and v_source.stripe_subscription_id is not null then v_source.current_period_start else v_target.current_period_start end,
      current_period_end = case when v_target.stripe_subscription_id is null and v_source.stripe_subscription_id is not null then v_source.current_period_end else v_target.current_period_end end,
      next_credit_grant_at = case when v_target.stripe_subscription_id is null and v_source.stripe_subscription_id is not null then v_source.next_credit_grant_at else v_target.next_credit_grant_at end,
      updated_at = now()
  where id = v_target_id;

  update public.billing_wallets
  set merged_into = v_target_id,
      user_id = null,
      monthly_balance = 0,
      topup_balance = 0,
      updated_at = now()
  where id = v_source.id;

  return v_target_id;
end;
$$;

create or replace function public.billing_refresh_wallet(p_wallet_id uuid)
returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_wallet public.billing_wallets%rowtype;
  v_credits integer;
  v_grant_at timestamptz;
  v_external_id text;
begin
  select * into v_wallet from public.billing_wallets where id = p_wallet_id;
  if v_wallet.merged_into is not null then
    perform public.billing_refresh_wallet(v_wallet.merged_into);
    return;
  end if;

  select * into v_wallet from public.billing_wallets where id = p_wallet_id for update;
  while v_wallet.next_credit_grant_at is not null
    and v_wallet.next_credit_grant_at <= now()
    and v_wallet.status in ('active', 'trialing', 'past_due')
    and v_wallet.plan in ('starter', 'plus', 'pro')
  loop
    v_credits := case v_wallet.plan when 'starter' then 120 when 'plus' then 300 when 'pro' then 850 else 0 end;
    v_grant_at := v_wallet.next_credit_grant_at;
    v_external_id := 'monthly:' || coalesce(v_wallet.stripe_subscription_id, v_wallet.id::text) || ':' || to_char(v_grant_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"');

    insert into public.billing_ledger (
      wallet_id, entry_kind, payment_source, external_tx_id,
      monthly_delta, credits, breakdown
    ) values (
      v_wallet.id, 'monthly_grant', 'stripe', v_external_id,
      v_credits - v_wallet.monthly_balance, v_credits,
      jsonb_build_object('grant_at', v_grant_at, 'plan', v_wallet.plan)
    ) on conflict (external_tx_id) do nothing;

    update public.billing_wallets
    set monthly_balance = v_credits,
        next_credit_grant_at = v_grant_at + interval '1 month',
        byok_source = case when founding_byok_free then 'founding_50' else 'paid_plan' end,
        updated_at = now()
    where id = v_wallet.id
    returning * into v_wallet;
  end loop;
end;
$$;

create or replace function public.billing_apply_subscription(
  p_wallet_id uuid,
  p_event_id text,
  p_environment text,
  p_subscription_id text,
  p_customer_id text,
  p_price_id text,
  p_status text,
  p_period_start timestamptz,
  p_period_end timestamptz,
  p_cancel_at_period_end boolean
) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_wallet public.billing_wallets%rowtype;
  v_plan text;
  v_credits integer;
  v_period_start timestamptz := coalesce(p_period_start, now());
  v_new_cycle boolean;
  v_event_inserted integer;
begin
  insert into public.billing_events (external_tx_id, environment, event_type)
  values (p_event_id, p_environment, 'subscription') on conflict do nothing;
  get diagnostics v_event_inserted = row_count;
  if v_event_inserted = 0 then return; end if;

  select * into v_wallet from public.billing_wallets where id = p_wallet_id;
  if v_wallet.merged_into is not null then
    perform public.billing_apply_subscription(v_wallet.merged_into, p_event_id || ':merged', p_environment, p_subscription_id, p_customer_id, p_price_id, p_status, p_period_start, p_period_end, p_cancel_at_period_end);
    return;
  end if;
  select * into v_wallet from public.billing_wallets where id = p_wallet_id for update;

  v_plan := case
    when p_price_id like 'line_pass_%' then 'line_pass'
    when p_price_id like 'starter_%' then 'starter'
    when p_price_id like 'plus_%' then 'plus'
    when p_price_id like 'pro_%' then 'pro'
    else null end;
  if v_plan is null then raise exception 'unknown_price_id'; end if;
  v_credits := case v_plan when 'starter' then 120 when 'plus' then 300 when 'pro' then 850 else 0 end;
  v_new_cycle := v_wallet.stripe_subscription_id is distinct from p_subscription_id
    or v_wallet.current_period_start is distinct from v_period_start;

  update public.billing_wallets
  set plan = v_plan,
      status = p_status,
      stripe_customer_id = p_customer_id,
      stripe_subscription_id = p_subscription_id,
      current_period_start = v_period_start,
      current_period_end = p_period_end,
      next_credit_grant_at = case
        when v_new_cycle and p_status in ('active', 'trialing', 'past_due') then v_period_start + interval '1 month'
        when p_status in ('active', 'trialing', 'past_due') then next_credit_grant_at
        else null end,
      monthly_balance = case
        when v_new_cycle and p_status in ('active', 'trialing', 'past_due') then v_credits
        when v_new_cycle then 0
        else monthly_balance end,
      byok_source = case
        when founding_byok_free then 'founding_50'
        when p_status in ('active', 'trialing', 'past_due') and v_plan = 'line_pass' then 'line_pass'
        when p_status in ('active', 'trialing', 'past_due') then 'paid_plan'
        when byok_source = 'mnemos_holder' then 'mnemos_holder'
        else 'none' end,
      cancel_at_period_end = coalesce(p_cancel_at_period_end, false),
      updated_at = now()
  where id = v_wallet.id
  returning * into v_wallet;

  if v_new_cycle then
    insert into public.billing_ledger (
      wallet_id, entry_kind, payment_source, external_tx_id,
      monthly_delta, credits, breakdown
    ) values (
      v_wallet.id, 'monthly_grant', 'stripe', p_event_id,
      case when p_status in ('active', 'trialing', 'past_due') then v_credits else 0 end,
      case when p_status in ('active', 'trialing', 'past_due') then v_credits else 0 end,
      jsonb_build_object('subscription_id', p_subscription_id, 'price_id', p_price_id, 'period_start', v_period_start)
    );
  end if;
end;
$$;

create or replace function public.billing_fulfill_topup(
  p_wallet_id uuid,
  p_event_id text,
  p_environment text,
  p_price_id text
) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_wallet_id uuid;
  v_credits integer;
  v_event_inserted integer;
begin
  insert into public.billing_events (external_tx_id, environment, event_type)
  values (p_event_id, p_environment, 'topup') on conflict do nothing;
  get diagnostics v_event_inserted = row_count;
  if v_event_inserted = 0 then return; end if;

  select merged_into into v_wallet_id from public.billing_wallets where id = p_wallet_id;
  v_wallet_id := coalesce(v_wallet_id, p_wallet_id);
  v_credits := case p_price_id when 'topup_150' then 150 when 'topup_500' then 500 else null end;
  if v_credits is null then raise exception 'unknown_topup_price'; end if;

  update public.billing_wallets
  set topup_balance = topup_balance + v_credits, updated_at = now()
  where id = v_wallet_id;
  insert into public.billing_ledger (
    wallet_id, entry_kind, payment_source, external_tx_id,
    topup_delta, credits, breakdown
  ) values (
    v_wallet_id, 'topup', 'stripe', p_event_id,
    v_credits, v_credits, jsonb_build_object('price_id', p_price_id)
  );
end;
$$;

create or replace function public.billing_entitlement(
  p_imessage_account_id text,
  p_environment text,
  p_user_id uuid default null
) returns table (
  ok boolean,
  plan text,
  status text,
  founding_byok_free boolean,
  monthly_balance integer,
  topup_balance integer,
  total_balance integer,
  byok_allowed boolean,
  drops_allowed boolean,
  default_model text,
  byok_source text
)
language plpgsql security definer set search_path = public, pg_temp
as $$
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

  v_paid_active := v_wallet.status in ('active', 'trialing', 'past_due')
    and (v_wallet.current_period_end is null or v_wallet.current_period_end > now());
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
$$;

create or replace function public.billing_debit(
  p_imessage_account_id text,
  p_environment text,
  p_turn_id text,
  p_cost integer,
  p_allow_floor_zero boolean,
  p_breakdown jsonb default '{}'::jsonb
) returns table (
  ok boolean,
  already_charged boolean,
  charged integer,
  remaining_balance integer,
  low_balance boolean
)
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_wallet_id uuid;
  v_wallet public.billing_wallets%rowtype;
  v_existing public.billing_ledger%rowtype;
  v_total integer;
  v_monthly_used integer;
  v_topup_used integer;
  v_actual integer;
  v_paid_active boolean;
  v_has_access boolean;
begin
  if p_turn_id is null or char_length(p_turn_id) < 1 or char_length(p_turn_id) > 128 then
    raise exception 'invalid_turn_id';
  end if;
  if p_cost is null or p_cost < 1 or p_cost > 100 then
    raise exception 'invalid_cost';
  end if;

  v_wallet_id := public.billing_find_or_create_wallet(p_imessage_account_id, p_environment);
  perform public.billing_refresh_wallet(v_wallet_id);
  select * into v_wallet from public.billing_wallets where id = v_wallet_id for update;

  select * into v_existing from public.billing_ledger where turn_id = p_turn_id;
  if found then
    if v_existing.wallet_id <> v_wallet.id then raise exception 'turn_id_already_used'; end if;
    return query select true, true, -v_existing.credits,
      v_wallet.monthly_balance + v_wallet.topup_balance,
      v_wallet.monthly_balance + v_wallet.topup_balance <= 10;
    return;
  end if;

  v_paid_active := v_wallet.status in ('active', 'trialing', 'past_due')
    and (v_wallet.current_period_end is null or v_wallet.current_period_end > now());
  v_has_access := v_wallet.plan = 'trial'
    or v_paid_active
    or v_wallet.founding_byok_free
    or v_wallet.byok_source = 'mnemos_holder';
  v_total := v_wallet.monthly_balance + v_wallet.topup_balance;
  if not v_has_access or v_total = 0 or (v_total < p_cost and not p_allow_floor_zero) then
    return query select false, false, 0, v_total, v_total <= 10;
    return;
  end if;

  v_actual := least(p_cost, v_total);
  v_monthly_used := least(v_wallet.monthly_balance, v_actual);
  v_topup_used := v_actual - v_monthly_used;

  update public.billing_wallets
  set monthly_balance = monthly_balance - v_monthly_used,
      topup_balance = topup_balance - v_topup_used,
      updated_at = now()
  where id = v_wallet.id
  returning * into v_wallet;

  insert into public.billing_ledger (
    wallet_id, entry_kind, payment_source, turn_id,
    monthly_delta, topup_delta, credits, breakdown
  ) values (
    v_wallet.id, 'debit',
    case when v_wallet.plan = 'trial' then 'promo' else 'stripe' end,
    p_turn_id, -v_monthly_used, -v_topup_used, -v_actual, coalesce(p_breakdown, '{}'::jsonb)
  );

  return query select true, false, v_actual,
    v_wallet.monthly_balance + v_wallet.topup_balance,
    v_wallet.monthly_balance + v_wallet.topup_balance <= 10;
end;
$$;

create or replace function public.billing_user_id_by_email(p_email text)
returns uuid
language sql stable security definer set search_path = public, auth, pg_temp
as $$
  select id from auth.users where lower(email) = lower(p_email) limit 1;
$$;

revoke execute on function public.billing_find_or_create_wallet(text, text) from public, anon, authenticated;
revoke execute on function public.billing_merge_wallet(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.billing_refresh_wallet(uuid) from public, anon, authenticated;
revoke execute on function public.billing_apply_subscription(uuid, text, text, text, text, text, text, timestamptz, timestamptz, boolean) from public, anon, authenticated;
revoke execute on function public.billing_fulfill_topup(uuid, text, text, text) from public, anon, authenticated;
revoke execute on function public.billing_entitlement(text, text, uuid) from public, anon, authenticated;
revoke execute on function public.billing_debit(text, text, text, integer, boolean, jsonb) from public, anon, authenticated;
revoke execute on function public.billing_user_id_by_email(text) from public, anon, authenticated;

grant execute on function public.billing_find_or_create_wallet(text, text) to service_role;
grant execute on function public.billing_merge_wallet(uuid, uuid) to service_role;
grant execute on function public.billing_refresh_wallet(uuid) to service_role;
grant execute on function public.billing_apply_subscription(uuid, text, text, text, text, text, text, timestamptz, timestamptz, boolean) to service_role;
grant execute on function public.billing_fulfill_topup(uuid, text, text, text) to service_role;
grant execute on function public.billing_entitlement(text, text, uuid) to service_role;
grant execute on function public.billing_debit(text, text, text, integer, boolean, jsonb) to service_role;
grant execute on function public.billing_user_id_by_email(text) to service_role;
