CREATE OR REPLACE FUNCTION public.billing_grant_upgrade(p_wallet_id uuid, p_environment text, p_subscription_id text, p_invoice_id text, p_credits integer, p_price_id text)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_wallet public.billing_wallets%rowtype; v_inserted integer;
begin
 if p_credits <= 0 or p_credits > 1800 then raise exception 'invalid_upgrade_credits'; end if;
 select * into v_wallet from public.billing_wallets where id=p_wallet_id and environment=p_environment for update;
 if not found then raise exception 'wallet_environment_mismatch'; end if;
 if v_wallet.merged_into is not null then perform public.billing_grant_upgrade(v_wallet.merged_into,p_environment,p_subscription_id,p_invoice_id,p_credits,p_price_id); return; end if;
 if v_wallet.stripe_subscription_id <> p_subscription_id then raise exception 'subscription_mismatch'; end if;
 insert into public.billing_ledger(wallet_id,entry_kind,payment_source,external_tx_id,credits,monthly_delta,breakdown)
 values(v_wallet.id,'monthly_grant','stripe','upgrade:'||p_environment||':'||p_invoice_id,p_credits,p_credits,jsonb_build_object('upgrade',true,'price_id',p_price_id,'invoice_id',p_invoice_id)) on conflict(external_tx_id) do nothing;
 get diagnostics v_inserted=row_count;
 if v_inserted>0 then update public.billing_wallets set monthly_balance=monthly_balance+p_credits,updated_at=now() where id=v_wallet.id; end if;
end; $function$;

CREATE OR REPLACE FUNCTION public.billing_record_paid_period(p_wallet_id uuid, p_environment text, p_subscription_id text, p_price_id text, p_period_start timestamp with time zone, p_period_end timestamp with time zone, p_invoice_id text)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_wallet public.billing_wallets%rowtype; v_credits integer; v_key text; v_inserted integer;
begin
 if p_period_start is null or p_period_end is null or p_period_end <= p_period_start then raise exception 'invalid_paid_period'; end if;
 select * into v_wallet from public.billing_wallets where id=p_wallet_id and environment=p_environment for update;
 if not found then raise exception 'wallet_environment_mismatch'; end if;
 if v_wallet.merged_into is not null then perform public.billing_record_paid_period(v_wallet.merged_into,p_environment,p_subscription_id,p_price_id,p_period_start,p_period_end,p_invoice_id); return; end if;
 if v_wallet.stripe_subscription_id is distinct from p_subscription_id then raise exception 'subscription_mismatch'; end if;
 v_credits:=case p_price_id when 'starter_monthly' then 300 when 'starter_yearly' then 300 when 'plus_monthly' then 700 when 'plus_yearly' then 700 when 'pro_monthly' then 1800 when 'pro_yearly' then 1800 when 'line_pass_monthly' then 0 when 'line_pass_yearly' then 0 end;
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
end; $function$;

CREATE OR REPLACE FUNCTION public.billing_refresh_wallet(p_wallet_id uuid)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_wallet public.billing_wallets%rowtype; v_credits integer; v_at timestamptz; v_key text; v_inserted integer; v_months integer;
begin
 select * into v_wallet from public.billing_wallets where id=p_wallet_id for update;
 if not found then raise exception 'wallet_not_found'; end if;
 if v_wallet.merged_into is not null then perform public.billing_refresh_wallet(v_wallet.merged_into); return; end if;
 while v_wallet.next_credit_grant_at <= now() and v_wallet.next_credit_grant_at < v_wallet.paid_through and v_wallet.paid_through > now()
 and v_wallet.status in ('active','trialing','past_due') and v_wallet.plan in ('starter','plus','pro') loop
  v_credits:=case v_wallet.plan when 'starter' then 300 when 'plus' then 700 when 'pro' then 1800 end;
  v_at:=v_wallet.next_credit_grant_at;
  v_key:='monthly:'||v_wallet.environment||':'||v_wallet.stripe_subscription_id||':'||extract(epoch from v_at)::text;
  insert into public.billing_ledger(wallet_id,entry_kind,payment_source,external_tx_id,monthly_delta,credits,breakdown)
  values(v_wallet.id,'monthly_grant','stripe',v_key,v_credits-v_wallet.monthly_balance,v_credits,jsonb_build_object('grant_at',v_at,'plan',v_wallet.plan)) on conflict(external_tx_id) do nothing;
  get diagnostics v_inserted=row_count;
  v_months:=(extract(year from age(v_at,v_wallet.credit_cycle_anchor))::int*12)+extract(month from age(v_at,v_wallet.credit_cycle_anchor))::int+1;
  while v_wallet.credit_cycle_anchor + make_interval(months=>v_months) <= v_at loop v_months:=v_months+1; end loop;
  update public.billing_wallets set monthly_balance=case when v_inserted>0 then v_credits else monthly_balance end,
  next_credit_grant_at=v_wallet.credit_cycle_anchor+make_interval(months=>v_months),updated_at=now() where id=v_wallet.id returning * into v_wallet;
 end loop;
end; $function$;