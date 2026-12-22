-- Group Rooms reliability, reply modes, live room sync, and account-credit parity.
-- Purely additive & backward compatible (no destructive drops).

-- 1. Persistent room reply mode:
--    'auto'       -> solo room defaults to natural replies; multi-human room defaults to mentions-only
--    'natural'    -> seated minds reply naturally to normal messages; explicit @mentions target only tagged minds
--    'roundtable' -> seated minds open and trade bounded turns with each other
--    'mentions'   -> seated minds only reply when explicitly @mentioned or @everyone
alter table public.group_rooms
  add column if not exists reply_mode text not null default 'auto';

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'group_rooms_reply_mode_check'
      and conrelid = 'public.group_rooms'::regclass
  ) then
    alter table public.group_rooms
      add constraint group_rooms_reply_mode_check
      check (reply_mode in ('auto', 'natural', 'roundtable', 'mentions'));
  end if;
end $$;

-- 2. Publish public.group_rooms to supabase_realtime so renames and reply-mode changes sync live.
do $$
begin
  alter publication supabase_realtime add table public.group_rooms;
exception
  when duplicate_object then null;
  when undefined_object then null;
end $$;

-- 3. Keep group_rooms.updated_at fresh whenever visible human or assistant messages arrive
--    so active rooms automatically sort to the top of the sidebar across refreshes.
create or replace function public.bump_group_room_updated_at_on_message()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.state = 'visible' and new.role in ('user', 'assistant') then
    update public.group_rooms
       set updated_at = greatest(updated_at, coalesce(new.created_at, now()))
     where id = new.room_id;
  end if;
  return new;
end;
$$;

drop trigger if exists group_messages_bump_room_updated_at on public.group_messages;
create trigger group_messages_bump_room_updated_at
  after insert on public.group_messages
  for each row
  execute function public.bump_group_room_updated_at_on_message();

revoke execute on function public.bump_group_room_updated_at_on_message() from public, anon, authenticated;

-- 4. Service-role-only account-credit check and idempotent user-scoped credit debit RPCs.
--    Mirrors public.billing_debit and public.billing_find_or_create_user_wallet so every
--    paid/credit feature (Group Rooms, Circles, Commons collaborations, etc.) uses the
--    exact same atomic wallet & ledger invariants as credit chat and iMessage.
create or replace function public.billing_check_user_credits(
  p_user_id uuid,
  p_environment text,
  p_min_cost integer default 1
)
returns table(
  ok boolean,
  total_balance integer,
  monthly_balance integer,
  topup_balance integer,
  plan text,
  status text,
  has_access boolean
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_wallet_id uuid;
  v_wallet public.billing_wallets%rowtype;
  v_paid_active boolean;
  v_has_access boolean;
  v_total integer;
begin
  if p_user_id is null then
    raise exception 'invalid_user_id';
  end if;
  if p_environment not in ('sandbox', 'live') then
    raise exception 'invalid_environment';
  end if;
  if p_min_cost is null or p_min_cost < 1 or p_min_cost > 100 then
    raise exception 'invalid_cost';
  end if;

  v_wallet_id := public.billing_find_or_create_user_wallet(p_user_id, p_environment);
  perform public.billing_refresh_wallet(v_wallet_id);

  select * into v_wallet
  from public.billing_wallets
  where id = v_wallet_id;

  v_paid_active := (
    v_wallet.status in ('active', 'trialing', 'past_due')
    and (v_wallet.current_period_end is null or v_wallet.current_period_end > now())
  ) or (
    v_wallet.status = 'canceled'
    and v_wallet.current_period_end is not null
    and v_wallet.current_period_end > now()
  );

  v_has_access := v_wallet.plan = 'trial'
    or v_paid_active
    or v_wallet.founding_byok_free
    or v_wallet.byok_source = 'mnemos_holder';

  v_total := v_wallet.monthly_balance + v_wallet.topup_balance;

  return query select
    (v_has_access and v_total >= p_min_cost),
    v_total,
    v_wallet.monthly_balance,
    v_wallet.topup_balance,
    v_wallet.plan,
    v_wallet.status,
    v_has_access;
end;
$$;

create or replace function public.billing_debit_user_credits(
  p_user_id uuid,
  p_environment text,
  p_turn_id text,
  p_cost integer,
  p_breakdown jsonb default '{}'::jsonb
)
returns table(
  ok boolean,
  already_charged boolean,
  charged integer,
  remaining_balance integer,
  low_balance boolean
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_wallet_id uuid;
  v_wallet public.billing_wallets%rowtype;
  v_existing public.billing_ledger%rowtype;
  v_total integer;
  v_monthly_used integer;
  v_topup_used integer;
  v_paid_active boolean;
  v_has_access boolean;
begin
  if p_user_id is null then
    raise exception 'invalid_user_id';
  end if;
  if p_environment not in ('sandbox', 'live') then
    raise exception 'invalid_environment';
  end if;
  if p_turn_id is null or char_length(p_turn_id) < 1 or char_length(p_turn_id) > 128 then
    raise exception 'invalid_turn_id';
  end if;
  if p_cost is null or p_cost < 1 or p_cost > 100 then
    raise exception 'invalid_cost';
  end if;

  v_wallet_id := public.billing_find_or_create_user_wallet(p_user_id, p_environment);
  perform public.billing_refresh_wallet(v_wallet_id);

  select * into v_wallet
  from public.billing_wallets
  where id = v_wallet_id
  for update;

  select * into v_existing
  from public.billing_ledger
  where turn_id = p_turn_id;

  if found then
    if not exists (
      select 1
      from public.billing_wallets
      where id = v_existing.wallet_id
        and environment = p_environment
        and coalesce(merged_into, id) = v_wallet.id
    ) then
      raise exception 'turn_id_already_used';
    end if;
    return query select
      true,
      true,
      -v_existing.credits,
      v_wallet.monthly_balance + v_wallet.topup_balance,
      (v_wallet.monthly_balance + v_wallet.topup_balance) <= 10;
    return;
  end if;

  v_paid_active := (
    v_wallet.status in ('active', 'trialing', 'past_due')
    and (v_wallet.current_period_end is null or v_wallet.current_period_end > now())
  ) or (
    v_wallet.status = 'canceled'
    and v_wallet.current_period_end is not null
    and v_wallet.current_period_end > now()
  );

  v_has_access := v_wallet.plan = 'trial'
    or v_paid_active
    or v_wallet.founding_byok_free
    or v_wallet.byok_source = 'mnemos_holder';

  v_total := v_wallet.monthly_balance + v_wallet.topup_balance;
  if not v_has_access or v_total < p_cost then
    return query select false, false, 0, v_total, v_total <= 10;
    return;
  end if;

  v_monthly_used := least(v_wallet.monthly_balance, p_cost);
  v_topup_used := p_cost - v_monthly_used;

  update public.billing_wallets
     set monthly_balance = monthly_balance - v_monthly_used,
         topup_balance = topup_balance - v_topup_used,
         updated_at = now()
   where id = v_wallet.id
   returning * into v_wallet;

  insert into public.billing_ledger (
    wallet_id,
    entry_kind,
    payment_source,
    turn_id,
    monthly_delta,
    topup_delta,
    credits,
    breakdown
  ) values (
    v_wallet.id,
    'debit',
    case when v_wallet.plan = 'trial' then 'promo' else 'stripe' end,
    p_turn_id,
    -v_monthly_used,
    -v_topup_used,
    -p_cost,
    coalesce(p_breakdown, '{}'::jsonb)
  );

  return query select
    true,
    false,
    p_cost,
    v_wallet.monthly_balance + v_wallet.topup_balance,
    (v_wallet.monthly_balance + v_wallet.topup_balance) <= 10;
end;
$$;

revoke execute on function public.billing_check_user_credits(uuid, text, integer) from public, anon, authenticated;
grant execute on function public.billing_check_user_credits(uuid, text, integer) to service_role;

revoke execute on function public.billing_debit_user_credits(uuid, text, text, integer, jsonb) from public, anon, authenticated;
grant execute on function public.billing_debit_user_credits(uuid, text, text, integer, jsonb) to service_role;
