-- Run with a privileged database connection. The inner block rolls back every test row.
do $$
declare
 w uuid; i1 uuid; i2 uuid; balance integer; grants integer; rejected boolean;
 start_at timestamptz := now() - interval '2 months';
begin
 begin
  insert into public.billing_wallets(environment,founding_position,plan,status,monthly_balance)
  values('sandbox',-1000000000001,'trial','trial',40) returning id into w;
  perform public.billing_apply_subscription(w,'test:sub','sandbox','sub_audit_test','cus_audit_test','plus_yearly','active',start_at,start_at+interval '1 year',false);
  select monthly_balance into balance from public.billing_wallets where id=w;
  if balance <> 0 then raise exception 'subscription state alone granted unpaid credits'; end if;

  perform public.billing_record_paid_period(w,'sandbox','sub_audit_test','plus_yearly',start_at,start_at+interval '1 year','in_audit_test');
  select monthly_balance into balance from public.billing_wallets where id=w;
  if balance <> 700 then raise exception 'annual Plus must initially grant 700, not 8400'; end if;
  update public.billing_wallets set monthly_balance=17 where id=w;
  perform public.billing_refresh_wallet(w);
  select monthly_balance into balance from public.billing_wallets where id=w;
  if balance <> 700 then raise exception 'annual Plus must refill monthly to 700'; end if;
  select count(*) into grants from public.billing_ledger where wallet_id=w and entry_kind='monthly_grant';
  if grants <> 3 then raise exception 'expected three calendar-month allocations, got %',grants; end if;
  update public.billing_wallets set monthly_balance=17 where id=w;
  perform public.billing_refresh_wallet(w);
  perform public.billing_record_paid_period(w,'sandbox','sub_audit_test','plus_yearly',start_at,start_at+interval '1 year','in_audit_retry');
  select monthly_balance into balance from public.billing_wallets where id=w;
  if balance <> 17 then raise exception 'retry or refresh granted the same period twice'; end if;

  update public.billing_wallets set paid_through=now()-interval '1 day',next_credit_grant_at=now()-interval '2 days' where id=w;
  perform public.billing_refresh_wallet(w);
  select monthly_balance into balance from public.billing_wallets where id=w;
  if balance <> 17 then raise exception 'expired paid coverage granted new credits'; end if;

  rejected:=false;
  begin
   perform public.billing_apply_subscription(w,'test:wrongenv','live','sub_audit_test','cus_audit_test','plus_yearly','active',start_at,start_at+interval '1 year',false);
  exception when others then rejected:=sqlerrm='wallet_environment_mismatch'; end;
  if not rejected then raise exception 'cross-environment subscription update accepted'; end if;

  insert into public.billing_wallets(environment,founding_position,plan,status) values('sandbox',-1000000000002,'trial','trial') returning id into w;
  insert into public.billing_checkout_intents(wallet_id,environment,token_hash,price_id,kind,expires_at)
  values(w,'sandbox','audit:'||gen_random_uuid(),'plus_monthly','plan',now()+interval '30 minutes') returning id into i1;
  insert into public.billing_checkout_intents(wallet_id,environment,token_hash,price_id,kind,expires_at)
  values(w,'sandbox','audit:'||gen_random_uuid(),'pro_monthly','plan',now()+interval '30 minutes') returning id into i2;
  perform public.billing_reserve_subscription_checkout(i1,'sandbox');
  perform public.billing_reserve_subscription_checkout(i1,'sandbox');
  rejected:=false;
  begin perform public.billing_reserve_subscription_checkout(i2,'sandbox');
  exception when others then rejected:=sqlerrm='subscription_checkout_in_progress'; end;
  if not rejected then raise exception 'second subscription checkout was not refused'; end if;

  raise exception 'billing_audit_tests_rollback';
 exception when raise_exception then
  if sqlerrm <> 'billing_audit_tests_rollback' then raise; end if;
 end;
 raise notice 'Passed: paid-only grants, annual monthly allowance, period deduplication, expiry, environment isolation, checkout reservation.';
end $$;