-- Billing audit: paid coverage, checkout reservations and private server-only state.
alter table public.billing_wallets
  add column if not exists paid_through timestamptz,
  add column if not exists credit_cycle_anchor timestamptz,
  add column if not exists subscription_checkout_intent_id uuid,
  add column if not exists subscription_checkout_reserved_until timestamptz;
alter table public.billing_checkout_intents
  add column if not exists checkout_origin text not null default 'imessage',
  add column if not exists return_origin text not null default 'https://polyphonic.chat';

revoke all on public.billing_wallets, public.billing_identities, public.billing_ledger, public.billing_checkout_intents, public.billing_events from anon, authenticated;
grant all on public.billing_wallets, public.billing_identities, public.billing_ledger, public.billing_checkout_intents, public.billing_events to service_role;

create or replace function public.billing_reserve_subscription_checkout(p_intent_id uuid, p_environment text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v_intent public.billing_checkout_intents%rowtype; v_wallet public.billing_wallets%rowtype;
begin
 select * into v_intent from public.billing_checkout_intents where id=p_intent_id and environment=p_environment and kind='plan';
 if not found or v_intent.status <> 'open' or v_intent.expires_at <= now() then raise exception 'checkout_expired'; end if;
 select * into v_wallet from public.billing_wallets where id=v_intent.wallet_id and environment=p_environment for update;
 if not found or v_wallet.merged_into is not null then raise exception 'wallet_not_found'; end if;
 if v_wallet.stripe_subscription_id is not null and v_wallet.status not in ('canceled','incomplete_expired') then raise exception 'use_portal_to_change_plan'; end if;
 if v_wallet.subscription_checkout_intent_id is distinct from p_intent_id and v_wallet.subscription_checkout_reserved_until > now() then raise exception 'subscription_checkout_in_progress'; end if;
 update public.billing_wallets set subscription_checkout_intent_id=p_intent_id,
 subscription_checkout_reserved_until=case when subscription_checkout_intent_id=p_intent_id then subscription_checkout_reserved_until else now()+interval '30 minutes' end where id=v_wallet.id;
end; $$;

create or replace function public.billing_apply_subscription(p_wallet_id uuid, p_event_id text, p_environment text, p_subscription_id text, p_customer_id text, p_price_id text, p_status text, p_period_start timestamptz, p_period_end timestamptz, p_cancel_at_period_end boolean)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare v_wallet public.billing_wallets%rowtype; v_plan text;
begin
 select * into v_wallet from public.billing_wallets where id=p_wallet_id and environment=p_environment for update;
 if not found then raise exception 'wallet_environment_mismatch'; end if;
 if v_wallet.merged_into is not null then
  perform public.billing_apply_subscription(v_wallet.merged_into,p_event_id,p_environment,p_subscription_id,p_customer_id,p_price_id,p_status,p_period_start,p_period_end,p_cancel_at_period_end); return;
 end if;
 v_plan:=case p_price_id when 'line_pass_monthly' then 'line_pass' when 'line_pass_yearly' then 'line_pass' when 'starter_monthly' then 'starter' when 'starter_yearly' then 'starter' when 'plus_monthly' then 'plus' when 'plus_yearly' then 'plus' when 'pro_monthly' then 'pro' when 'pro_yearly' then 'pro' end;
 if v_plan is null then raise exception 'unknown_price_id'; end if;
 if v_wallet.stripe_subscription_id is distinct from p_subscription_id and v_wallet.stripe_subscription_id is not null and v_wallet.status not in ('canceled','incomplete_expired') then
  raise exception 'multiple_subscriptions_require_review';
 end if;
 if v_wallet.stripe_subscription_id=p_subscription_id and p_period_start < v_wallet.current_period_start then return; end if;
 update public.billing_wallets set plan=v_plan,status=p_status,stripe_customer_id=p_customer_id,stripe_subscription_id=p_subscription_id,
 current_period_start=coalesce(p_period_start,current_period_start),current_period_end=p_period_end,
 paid_through=case when stripe_subscription_id is distinct from p_subscription_id then null else paid_through end,
 credit_cycle_anchor=case when stripe_subscription_id is distinct from p_subscription_id then null else credit_cycle_anchor end,
 next_credit_grant_at=case when stripe_subscription_id is distinct from p_subscription_id then null else next_credit_grant_at end,
 monthly_balance=case when stripe_subscription_id is distinct from p_subscription_id then 0 else monthly_balance end,
 byok_source=case when founding_byok_free then 'founding_50' when byok_source='mnemos_holder' then 'mnemos_holder' when p_status in ('active','trialing','past_due') and v_plan='line_pass' then 'line_pass' when p_status in ('active','trialing','past_due') then 'paid_plan' else 'none' end,
 cancel_at_period_end=coalesce(p_cancel_at_period_end,false), updated_at=now() where id=v_wallet.id;
end; $$;

create or replace function public.billing_record_paid_period(p_wallet_id uuid,p_environment text,p_subscription_id text,p_price_id text,p_period_start timestamptz,p_period_end timestamptz,p_invoice_id text)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare v_wallet public.billing_wallets%rowtype; v_credits integer; v_key text; v_inserted integer;
begin
 if p_period_start is null or p_period_end is null or p_period_end <= p_period_start then raise exception 'invalid_paid_period'; end if;
 select * into v_wallet from public.billing_wallets where id=p_wallet_id and environment=p_environment for update;
 if not found then raise exception 'wallet_environment_mismatch'; end if;
 if v_wallet.merged_into is not null then perform public.billing_record_paid_period(v_wallet.merged_into,p_environment,p_subscription_id,p_price_id,p_period_start,p_period_end,p_invoice_id); return; end if;
 if v_wallet.stripe_subscription_id is distinct from p_subscription_id then raise exception 'subscription_mismatch'; end if;
 v_credits:=case p_price_id when 'starter_monthly' then 120 when 'starter_yearly' then 120 when 'plus_monthly' then 300 when 'plus_yearly' then 300 when 'pro_monthly' then 850 when 'pro_yearly' then 850 when 'line_pass_monthly' then 0 when 'line_pass_yearly' then 0 end;
 if v_credits is null then raise exception 'unknown_price_id'; end if;
 update public.billing_wallets set paid_through=greatest(paid_through,p_period_end),updated_at=now() where id=v_wallet.id;
 if p_period_end <= now() or p_period_start < v_wallet.credit_cycle_anchor or v_wallet.status not in ('active','trialing','past_due') then return; end if;
 v_key:='monthly:'||p_environment||':'||p_subscription_id||':'||extract(epoch from p_period_start)::text;
 insert into public.billing_ledger(wallet_id,entry_kind,payment_source,external_tx_id,monthly_delta,credits,breakdown)
 values(v_wallet.id,'monthly_grant','stripe',v_key,v_credits-v_wallet.monthly_balance,v_credits,jsonb_build_object('invoice_id',p_invoice_id,'price_id',p_price_id,'grant_at',p_period_start)) on conflict(external_tx_id) do nothing;
 get diagnostics v_inserted=row_count;
 if v_inserted > 0 then
  update public.billing_wallets set monthly_balance=v_credits,credit_cycle_anchor=p_period_start,next_credit_grant_at=p_period_start+interval '1 month',updated_at=now() where id=v_wallet.id;
 end if;
end; $$;

create or replace function public.billing_refresh_wallet(p_wallet_id uuid)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare v_wallet public.billing_wallets%rowtype; v_credits integer; v_at timestamptz; v_key text; v_inserted integer; v_months integer;
begin
 select * into v_wallet from public.billing_wallets where id=p_wallet_id for update;
 if not found then raise exception 'wallet_not_found'; end if;
 if v_wallet.merged_into is not null then perform public.billing_refresh_wallet(v_wallet.merged_into); return; end if;
 while v_wallet.next_credit_grant_at <= now() and v_wallet.next_credit_grant_at < v_wallet.paid_through and v_wallet.paid_through > now()
 and v_wallet.status in ('active','trialing','past_due') and v_wallet.plan in ('starter','plus','pro') loop
  v_credits:=case v_wallet.plan when 'starter' then 120 when 'plus' then 300 when 'pro' then 850 end;
  v_at:=v_wallet.next_credit_grant_at;
  v_key:='monthly:'||v_wallet.environment||':'||v_wallet.stripe_subscription_id||':'||extract(epoch from v_at)::text;
  insert into public.billing_ledger(wallet_id,entry_kind,payment_source,external_tx_id,monthly_delta,credits,breakdown)
  values(v_wallet.id,'monthly_grant','stripe',v_key,v_credits-v_wallet.monthly_balance,v_credits,jsonb_build_object('grant_at',v_at,'plan',v_wallet.plan)) on conflict(external_tx_id) do nothing;
  get diagnostics v_inserted=row_count;
  -- Calendar months are always measured from the original anchor (Jan 31 -> Feb 28 -> Mar 31).
  v_months:=(extract(year from age(v_at,v_wallet.credit_cycle_anchor))::int*12)+extract(month from age(v_at,v_wallet.credit_cycle_anchor))::int+1;
  while v_wallet.credit_cycle_anchor + make_interval(months=>v_months) <= v_at loop v_months:=v_months+1; end loop;
  update public.billing_wallets set monthly_balance=case when v_inserted>0 then v_credits else monthly_balance end,
  next_credit_grant_at=v_wallet.credit_cycle_anchor+make_interval(months=>v_months),updated_at=now() where id=v_wallet.id returning * into v_wallet;
 end loop;
end; $$;

CREATE OR REPLACE FUNCTION public.billing_merge_wallet(p_source_wallet_id uuid, p_user_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_source public.billing_wallets%rowtype;
  v_target public.billing_wallets%rowtype;
  v_target_id uuid;
begin
  select * into v_source from public.billing_wallets where id = p_source_wallet_id for update;
  if not found then raise exception 'wallet_not_found'; end if;
  if p_user_id is null then raise exception 'invalid_user_id'; end if;
  if v_source.user_id is not null and v_source.user_id <> p_user_id then raise exception 'wallet_owned_by_another_user'; end if;
  if v_source.merged_into is not null then
    if not exists(select 1 from public.billing_wallets where id=v_source.merged_into and user_id=p_user_id) then raise exception 'wallet_owned_by_another_user'; end if;
    return v_source.merged_into;
  end if;
  if v_source.user_id = p_user_id then return v_source.id; end if;

  perform pg_advisory_xact_lock(hashtext('user:' || v_source.environment || ':' || p_user_id::text));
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

  if v_source.stripe_subscription_id is not null and v_target.stripe_subscription_id is not null and v_source.stripe_subscription_id <> v_target.stripe_subscription_id then raise exception 'multiple_subscriptions_require_review'; end if;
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
      stripe_customer_id = case when v_target.stripe_subscription_id is null and v_source.stripe_subscription_id is not null then v_source.stripe_customer_id else coalesce(v_target.stripe_customer_id,v_source.stripe_customer_id) end,
      stripe_subscription_id = coalesce(v_target.stripe_subscription_id, v_source.stripe_subscription_id),
      plan = case when v_target.stripe_subscription_id is null and v_source.stripe_subscription_id is not null then v_source.plan else v_target.plan end,
      status = case when v_target.stripe_subscription_id is null and v_source.stripe_subscription_id is not null then v_source.status else v_target.status end,
      current_period_start = case when v_target.stripe_subscription_id is null and v_source.stripe_subscription_id is not null then v_source.current_period_start else v_target.current_period_start end,
      current_period_end = case when v_target.stripe_subscription_id is null and v_source.stripe_subscription_id is not null then v_source.current_period_end else v_target.current_period_end end,
      paid_through = case when v_target.stripe_subscription_id is null and v_source.stripe_subscription_id is not null then v_source.paid_through else v_target.paid_through end,
      credit_cycle_anchor = case when v_target.stripe_subscription_id is null and v_source.stripe_subscription_id is not null then v_source.credit_cycle_anchor else v_target.credit_cycle_anchor end,
      cancel_at_period_end = case when v_target.stripe_subscription_id is null and v_source.stripe_subscription_id is not null then v_source.cancel_at_period_end else v_target.cancel_at_period_end end,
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
$function$;

CREATE OR REPLACE FUNCTION public.billing_debit(p_imessage_account_id text, p_environment text, p_turn_id text, p_cost integer, p_allow_floor_zero boolean, p_breakdown jsonb DEFAULT '{}'::jsonb)
 RETURNS TABLE(ok boolean, already_charged boolean, charged integer, remaining_balance integer, low_balance boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
    if not exists(select 1 from public.billing_wallets where id=v_existing.wallet_id and environment=p_environment and coalesce(merged_into,id)=v_wallet.id) then raise exception 'turn_id_already_used'; end if;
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
$function$;

revoke execute on function public.billing_reserve_subscription_checkout(uuid,text) from public,anon,authenticated;
grant execute on function public.billing_reserve_subscription_checkout(uuid,text) to service_role;
revoke execute on function public.billing_apply_subscription(uuid,text,text,text,text,text,text,timestamptz,timestamptz,boolean) from public,anon,authenticated;
grant execute on function public.billing_apply_subscription(uuid,text,text,text,text,text,text,timestamptz,timestamptz,boolean) to service_role;
revoke execute on function public.billing_record_paid_period(uuid,text,text,text,timestamptz,timestamptz,text) from public,anon,authenticated;
grant execute on function public.billing_record_paid_period(uuid,text,text,text,timestamptz,timestamptz,text) to service_role;
revoke execute on function public.billing_refresh_wallet(uuid) from public,anon,authenticated;
grant execute on function public.billing_refresh_wallet(uuid) to service_role;
revoke execute on function public.billing_merge_wallet(uuid,uuid) from public,anon,authenticated;
grant execute on function public.billing_merge_wallet(uuid,uuid) to service_role;
revoke execute on function public.billing_debit(text,text,text,integer,boolean,jsonb) from public,anon,authenticated;
grant execute on function public.billing_debit(text,text,text,integer,boolean,jsonb) to service_role;
