-- Set app.credit_test_user to the temporary user's UUID before running.
-- Every row and wallet change in the inner block is rolled back.
do $$
declare
 u uuid:=current_setting('app.credit_test_user')::uuid;
 w uuid; w2 uuid; t uuid; turn_id uuid:=gen_random_uuid(); other_turn uuid:=gen_random_uuid(); account_id text:='audit:'||gen_random_uuid();
 result jsonb; balance integer; count_rows integer; rejected boolean;
begin
 begin
  w:=public.billing_find_or_create_user_wallet(u,'sandbox');
  update public.billing_wallets set plan='trial',status='trial',monthly_balance=2,topup_balance=0 where id=w;
  insert into public.threads(user_id,funding_mode,funding_environment,title,memory_enabled) values(u,'account_credits','sandbox','Temporary credit rule test',false) returning id into t;
  perform public.billing_reserve_web_turn(u,t,'sandbox',turn_id,'opus-5.5','test input');
  select monthly_balance into balance from public.billing_wallets where id=w;
  if balance<>2 then raise exception 'reservation charged before a completed reply'; end if;
  rejected:=false;
  begin perform public.billing_reserve_web_turn(u,t,'sandbox',other_turn,'sonnet-5.5','parallel input');
  exception when others then rejected:=sqlerrm='credit_turn_in_progress'; end;
  if not rejected then raise exception 'parallel thread reservation accepted'; end if;
  rejected:=false;
  begin perform public.billing_reserve_web_turn(u,t,'live',other_turn,'sonnet-5.5','cross environment');
  exception when others then rejected:=sqlerrm='invalid_credit_thread'; end;
  if not rejected then raise exception 'cross-environment credit thread accepted'; end if;
  result:=public.billing_complete_web_turn(u,turn_id,'completed reply');
  if (result->>'charged')::integer<>2 then raise exception 'Opus must charge two credits'; end if;
  perform public.billing_complete_web_turn(u,turn_id,'replayed reply');
  select monthly_balance+topup_balance into balance from public.billing_wallets where id=w;
  if balance<>0 then raise exception 'completion must charge exactly two credits once'; end if;
  select count(*) into count_rows from public.messages where thread_id=t;
  if count_rows<>2 then raise exception 'replay duplicated messages'; end if;
  result:=public.billing_reserve_web_turn(u,t,'sandbox',turn_id,'opus-5.5','test input');
  if result->>'content'<>'completed reply' then raise exception 'retry must return saved reply'; end if;
  rejected:=false;
  begin perform public.billing_reserve_web_turn(u,t,'sandbox',other_turn,'sonnet-5.5','no balance');
  exception when others then rejected:=sqlerrm='insufficient_credits'; end;
  if not rejected then raise exception 'zero-balance inference reservation accepted'; end if;
  update public.billing_wallets set monthly_balance=2 where id=w;
  perform public.billing_reserve_web_turn(u,t,'sandbox',other_turn,'sonnet-5.5','failed input');
  update public.billing_credit_turns set status='failed' where id=other_turn;
  select monthly_balance+topup_balance into balance from public.billing_wallets where id=w;
  if balance<>2 then raise exception 'failed reply charged credits'; end if;
  rejected:=false;
  begin perform public.billing_complete_web_turn(u,other_turn,'not a completed turn');
  exception when others then rejected:=sqlerrm='credit_turn_not_completed'; end;
  if not rejected then raise exception 'failed turn could be charged'; end if;
  w2:=public.billing_find_or_create_wallet(account_id,'sandbox');
  update public.billing_wallets set plan='plus',status='canceled',current_period_end=now()+interval '1 day',monthly_balance=700,stripe_subscription_id='sub_credit_test' where id=w2;
  perform public.billing_grant_upgrade(w2,'sandbox','sub_credit_test','in_credit_test',1100,'pro_monthly');
  perform public.billing_grant_upgrade(w2,'sandbox','sub_credit_test','in_credit_test',1100,'pro_monthly');
  select monthly_balance into balance from public.billing_wallets where id=w2;
  if balance<>1800 then raise exception 'Plus to Pro must add 1100 once'; end if;
  select to_jsonb(d) into result from public.billing_debit(account_id,'sandbox','audit:'||gen_random_uuid(),1,false) d;
  if not (result->>'ok')::boolean or (result->>'charged')::integer<>1 then raise exception 'canceled plan lost access before paid period end'; end if;
  if has_table_privilege('authenticated','public.billing_credit_turns','select') or has_table_privilege('anon','public.billing_credit_turns','select') then raise exception 'private credit turns exposed'; end if;
  raise exception 'credit_rules_test_rollback';
 exception when raise_exception then
  if sqlerrm<>'credit_rules_test_rollback' then raise; end if;
 end;
 raise notice 'Passed: two-credit Opus, no early/failed charges, replay deduplication, environment isolation, insufficient balance and concurrent thread protection.';
end $$;