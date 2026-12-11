create table public.imessage_link_attempts(user_id uuid not null,code_hash text not null,payload jsonb not null,expires_at timestamptz not null default now()+interval '24 hours',primary key(user_id,code_hash));
revoke all on public.imessage_link_attempts from anon,authenticated;
grant all on public.imessage_link_attempts to service_role;
alter table public.imessage_link_attempts enable row level security;
do $$ declare definition text; before text; begin
 select pg_get_functiondef(p.oid) into definition from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='billing_debit';
 before:=definition;
 definition:=replace(definition,'v_paid_active := v_wallet.status in (''active'', ''trialing'', ''past_due'', ''canceled'')'||chr(10)||'    and (v_wallet.current_period_end is null or v_wallet.current_period_end > now());','v_paid_active := (v_wallet.status in (''active'', ''trialing'', ''past_due'') and (v_wallet.current_period_end is null or v_wallet.current_period_end > now())) or (v_wallet.status=''canceled'' and v_wallet.current_period_end>now());');
 if definition=before then raise exception 'messages_access_definition_mismatch'; end if;
 execute definition;
end $$;