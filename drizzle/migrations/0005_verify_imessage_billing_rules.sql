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
  v_previous_monthly integer;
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
  v_previous_monthly := v_wallet.monthly_balance;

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
      (case when p_status in ('active', 'trialing', 'past_due') then v_credits else 0 end) - v_previous_monthly,
      case when p_status in ('active', 'trialing', 'past_due') then v_credits else 0 end,
      jsonb_build_object('subscription_id', p_subscription_id, 'price_id', p_price_id, 'period_start', v_period_start)
    );
  end if;
end;
$$;

revoke execute on function public.billing_apply_subscription(uuid, text, text, text, text, text, text, timestamptz, timestamptz, boolean) from public, anon, authenticated;
grant execute on function public.billing_apply_subscription(uuid, text, text, text, text, text, text, timestamptz, timestamptz, boolean) to service_role;

comment on table public.billing_wallets is 'Server-only shared credit wallets keyed through opaque iMessage identities and optionally merged into a web account.';
comment on table public.billing_identities is 'Opaque iMessage account IDs only; never stores raw phone numbers or individual agent IDs as billing identities.';
comment on table public.billing_ledger is 'Provider-agnostic credit ledger. external_tx_id is unique across Stripe, promo and future Solana MNEMOS sources.';
comment on column public.billing_wallets.byok_source is 'founding_50, line_pass, paid_plan, mnemos_holder or none. MNEMOS verification is reserved for a later pass.';
comment on column public.billing_wallets.next_credit_grant_at is 'Next monthly credit reset. Annual subscriptions still grant only one month of credits at a time.';

do $$
declare
  v_annual uuid;
  v_debit uuid;
  v_source uuid;
  v_target uuid;
  v_user uuid := gen_random_uuid();
  v_wallet public.billing_wallets%rowtype;
  v_result record;
  v_delta integer;
begin
  insert into public.billing_wallets (
    environment, founding_position, plan, status, monthly_balance,
    stripe_subscription_id, current_period_start, current_period_end, next_credit_grant_at
  ) values (
    'sandbox', -1001, 'trial', 'trial', 100,
    null, null, null, null
  ) returning id into v_annual;
  insert into public.billing_identities (wallet_id, environment, imessage_account_id)
  values (v_annual, 'sandbox', 'selftest-annual-20261210');

  perform public.billing_apply_subscription(
    v_annual, 'evt_selftest_annual', 'sandbox', 'sub_selftest_annual',
    'cus_selftest', 'plus_yearly', 'active', now(), now() + interval '1 year', false
  );
  select * into v_wallet from public.billing_wallets where id = v_annual;
  assert v_wallet.monthly_balance = 300, 'annual Plus must grant 300 credits initially';
  assert v_wallet.next_credit_grant_at < now() + interval '32 days', 'annual Plus must refill monthly';
  select monthly_delta into v_delta from public.billing_ledger where external_tx_id = 'evt_selftest_annual';
  assert v_delta = 200, 'ledger must record the net monthly-balance change';

  update public.billing_wallets
  set monthly_balance = 17, next_credit_grant_at = now() - interval '1 day'
  where id = v_annual;
  perform public.billing_refresh_wallet(v_annual);
  select * into v_wallet from public.billing_wallets where id = v_annual;
  assert v_wallet.monthly_balance = 300, 'annual refill must reset to 300, not grant a year upfront';

  perform public.billing_fulfill_topup(v_annual, 'evt_selftest_topup', 'sandbox', 'topup_150');
  perform public.billing_fulfill_topup(v_annual, 'evt_selftest_topup', 'sandbox', 'topup_150');
  select * into v_wallet from public.billing_wallets where id = v_annual;
  assert v_wallet.topup_balance = 150, 'a repeated Stripe event must not duplicate a top-up';

  select * into v_result from public.billing_entitlement('selftest-annual-20261210', 'sandbox', null);
  assert v_result.default_model = 'sonnet-5.5', 'Plus must default to Sonnet';
  assert v_result.byok_allowed and v_result.byok_source = 'paid_plan', 'paid plans must include Line Pass BYOK';

  insert into public.billing_wallets (
    environment, founding_position, plan, status, monthly_balance, topup_balance
  ) values ('sandbox', -1002, 'trial', 'trial', 2, 3) returning id into v_debit;
  insert into public.billing_identities (wallet_id, environment, imessage_account_id)
  values (v_debit, 'sandbox', 'selftest-debit-20261210');

  select * into v_result from public.billing_debit(
    'selftest-debit-20261210', 'sandbox', 'turn_selftest_1', 4, false, '{}'::jsonb
  );
  assert v_result.ok and not v_result.already_charged and v_result.charged = 4 and v_result.remaining_balance = 1,
    'debit must spend monthly credits before top-up credits';
  select * into v_wallet from public.billing_wallets where id = v_debit;
  assert v_wallet.monthly_balance = 0 and v_wallet.topup_balance = 1, 'monthly-first deduction order failed';

  select * into v_result from public.billing_debit(
    'selftest-debit-20261210', 'sandbox', 'turn_selftest_1', 4, false, '{}'::jsonb
  );
  assert v_result.ok and v_result.already_charged and v_result.charged = 4 and v_result.remaining_balance = 1,
    'a repeated turn ID must return the original charge without charging again';

  select * into v_result from public.billing_debit(
    'selftest-debit-20261210', 'sandbox', 'turn_selftest_2', 2, false, '{}'::jsonb
  );
  assert not v_result.ok and v_result.charged = 0 and v_result.remaining_balance = 1,
    'insufficient balance must refuse a new turn without floor-zero';

  select * into v_result from public.billing_debit(
    'selftest-debit-20261210', 'sandbox', 'turn_selftest_3', 2, true, '{}'::jsonb
  );
  assert v_result.ok and v_result.charged = 1 and v_result.remaining_balance = 0 and v_result.low_balance,
    'floor-zero must clamp an in-flight overage to zero';

  insert into public.billing_wallets (
    environment, founding_position, founding_byok_free, byok_source, monthly_balance, topup_balance
  ) values ('sandbox', -1003, true, 'founding_50', 10, 20) returning id into v_source;
  insert into public.billing_wallets (
    environment, founding_position, user_id, monthly_balance, topup_balance
  ) values ('sandbox', -1004, v_user, 1, 2) returning id into v_target;

  assert public.billing_merge_wallet(v_source, v_user) = v_target, 'merge must select the existing user wallet';
  select * into v_wallet from public.billing_wallets where id = v_target;
  assert v_wallet.monthly_balance = 11 and v_wallet.topup_balance = 22 and v_wallet.founding_byok_free,
    'merge must combine balances and preserve lifetime founding BYOK';
  assert public.billing_merge_wallet(v_source, v_user) = v_target, 'merge must be idempotent';
  select * into v_wallet from public.billing_wallets where id = v_target;
  assert v_wallet.monthly_balance = 11 and v_wallet.topup_balance = 22, 'repeated merge must not duplicate credits';

  delete from public.billing_wallets where id = v_source;
  delete from public.billing_wallets where id in (v_annual, v_debit, v_target);
  delete from public.billing_events where external_tx_id in ('evt_selftest_annual', 'evt_selftest_topup');
end;
$$;
