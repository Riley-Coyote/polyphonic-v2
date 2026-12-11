alter table public.threads add column if not exists funding_environment text;
update public.threads set funding_environment='sandbox' where funding_mode='account_credits' and funding_environment is null;
do $$ declare definition text; before text; begin
 select pg_get_functiondef(p.oid) into definition from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='billing_reserve_web_turn';
 before:=definition;
 definition:=replace(definition,'funding_mode=''account_credits'' and provider_connection_id is null','funding_mode=''account_credits'' and funding_environment=p_environment and provider_connection_id is null');
 if definition=before then raise exception 'credit_reservation_definition_mismatch'; end if;
 execute definition;
 select pg_get_functiondef(p.oid) into definition from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='billing_debit';
 before:=definition;
 definition:=replace(definition,'v_paid_active := v_wallet.status in (''active'', ''trialing'', ''past_due'')','v_paid_active := v_wallet.status in (''active'', ''trialing'', ''past_due'', ''canceled'')');
 definition:=replace(definition,'v_total := v_wallet.monthly_balance + v_wallet.topup_balance;','select greatest(0,v_wallet.monthly_balance+v_wallet.topup_balance-coalesce(sum(cost),0)) into v_total from public.billing_credit_turns where wallet_id=v_wallet.id and status=''pending'' and reserved_until>now();');
 if definition=before then raise exception 'messages_debit_definition_mismatch'; end if;
 execute definition;
end $$;