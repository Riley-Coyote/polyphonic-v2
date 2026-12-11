create or replace function public.billing_find_or_create_user_wallet(
  p_user_id uuid,
  p_environment text
) returns uuid
language plpgsql security definer set search_path = public, pg_temp
as $$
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
  v_credits := case when v_position <= 150 then 100 else 40 end;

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
    v_position <= 50,
    case when v_position <= 50 then 'founding_50' else 'none' end,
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
$$;

revoke execute on function public.billing_find_or_create_user_wallet(uuid, text) from public, anon, authenticated;
grant execute on function public.billing_find_or_create_user_wallet(uuid, text) to service_role;