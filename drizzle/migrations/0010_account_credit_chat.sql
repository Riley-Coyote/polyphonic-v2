alter table public.threads add column if not exists funding_mode text not null default 'api_key';
create table public.billing_credit_turns (
 id uuid primary key, user_id uuid not null, thread_id uuid not null references public.threads(id) on delete cascade,
 wallet_id uuid not null references public.billing_wallets(id), environment text not null, model text not null, cost integer not null, input text not null,
 status text not null default 'pending', response text, reserved_until timestamptz not null default now()+interval '2 minutes', created_at timestamptz not null default now()
);
revoke all on public.billing_credit_turns from anon,authenticated;
grant all on public.billing_credit_turns to service_role;
alter table public.billing_credit_turns enable row level security;
create index billing_credit_turns_wallet_idx on public.billing_credit_turns(wallet_id,status,reserved_until);
create index billing_credit_turns_thread_idx on public.billing_credit_turns(thread_id,created_at);
create or replace function public.billing_reserve_web_turn(p_user_id uuid,p_thread_id uuid,p_environment text,p_turn_id uuid,p_model text,p_input text)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_wallet public.billing_wallets%rowtype; v_turn public.billing_credit_turns%rowtype; v_cost integer; v_reserved integer;
begin
 if p_environment not in ('sandbox','live') or p_input is null or char_length(p_input)<1 or char_length(p_input)>8000 then raise exception 'invalid_credit_turn'; end if;
 v_cost:=case p_model when 'sonnet-5.5' then 1 when 'opus-5.5' then 2 end;
 if v_cost is null then raise exception 'unsupported_credit_model'; end if;
 perform 1 from public.threads where id=p_thread_id and user_id=p_user_id and funding_mode='account_credits' and provider_connection_id is null for update;
 if not found then raise exception 'invalid_credit_thread'; end if;
 select * into v_turn from public.billing_credit_turns where id=p_turn_id;
 if found then
  if v_turn.user_id<>p_user_id or v_turn.thread_id<>p_thread_id or v_turn.environment<>p_environment or v_turn.model<>p_model or v_turn.input<>p_input then raise exception 'turn_identity_mismatch'; end if;
  if v_turn.status='completed' then return jsonb_build_object('completed',true,'content',v_turn.response,'cost',v_turn.cost); end if;
  if v_turn.status='pending' and v_turn.reserved_until>now() then raise exception 'credit_turn_in_progress'; end if;
  raise exception 'credit_turn_retry_requires_new_id';
 end if;
 if exists(select 1 from public.billing_credit_turns where thread_id=p_thread_id and status='pending' and reserved_until>now()) then raise exception 'credit_turn_in_progress'; end if;
 select * into v_wallet from public.billing_wallets where user_id=p_user_id and environment=p_environment and merged_into is null for update;
 if not found then raise exception 'no_credit_wallet'; end if;
 perform public.billing_refresh_wallet(v_wallet.id);
 select * into v_wallet from public.billing_wallets where id=v_wallet.id;
 if not (v_wallet.plan='trial' or v_wallet.founding_byok_free or v_wallet.byok_source='mnemos_holder' or
 ((v_wallet.status in ('active','trialing','past_due') and (v_wallet.current_period_end is null or v_wallet.current_period_end>now())) or (v_wallet.status='canceled' and v_wallet.current_period_end>now()))) then raise exception 'active_plan_required'; end if;
 select coalesce(sum(cost),0) into v_reserved from public.billing_credit_turns where wallet_id=v_wallet.id and status='pending' and reserved_until>now();
 if v_wallet.monthly_balance+v_wallet.topup_balance-v_reserved<v_cost then raise exception 'insufficient_credits'; end if;
 insert into public.billing_credit_turns(id,user_id,thread_id,wallet_id,environment,model,cost,input)
 values(p_turn_id,p_user_id,p_thread_id,v_wallet.id,p_environment,p_model,v_cost,p_input);
 return jsonb_build_object('completed',false,'cost',v_cost);
end; $$;
create or replace function public.billing_complete_web_turn(p_user_id uuid,p_turn_id uuid,p_response text)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_turn public.billing_credit_turns%rowtype; v_wallet public.billing_wallets%rowtype; v_monthly integer;
begin
 select * into v_turn from public.billing_credit_turns where id=p_turn_id and user_id=p_user_id for update;
 if not found then raise exception 'credit_turn_not_found'; end if;
 if v_turn.status='completed' then return jsonb_build_object('content',v_turn.response,'charged',v_turn.cost); end if;
 if v_turn.status<>'pending' or v_turn.reserved_until<=now() or p_response is null or char_length(trim(p_response))=0 then raise exception 'credit_turn_not_completed'; end if;
 select * into v_wallet from public.billing_wallets where id=v_turn.wallet_id for update;
 if v_wallet.monthly_balance+v_wallet.topup_balance<v_turn.cost then raise exception 'insufficient_credits'; end if;
 v_monthly:=least(v_wallet.monthly_balance,v_turn.cost);
 update public.billing_wallets set monthly_balance=monthly_balance-v_monthly,topup_balance=topup_balance-(v_turn.cost-v_monthly),updated_at=now() where id=v_wallet.id;
 insert into public.billing_ledger(wallet_id,entry_kind,payment_source,turn_id,monthly_delta,topup_delta,credits,breakdown)
 values(v_wallet.id,'debit',case when v_wallet.plan='trial' then 'promo' else 'stripe' end,'web:'||p_turn_id,-v_monthly,-(v_turn.cost-v_monthly),-v_turn.cost,jsonb_build_object('model',v_turn.model,'thread_id',v_turn.thread_id));
 insert into public.messages(thread_id,user_id,role,content) values(v_turn.thread_id,p_user_id,'user',v_turn.input);
 insert into public.messages(thread_id,user_id,role,content,agent,model) values(v_turn.thread_id,p_user_id,'assistant',p_response,'luca',v_turn.model);
 update public.billing_credit_turns set status='completed',response=p_response where id=p_turn_id;
 update public.threads set updated_at=now() where id=v_turn.thread_id;
 return jsonb_build_object('content',p_response,'charged',v_turn.cost,'balance',v_wallet.monthly_balance+v_wallet.topup_balance-v_turn.cost);
end; $$;
revoke execute on function public.billing_reserve_web_turn(uuid,uuid,text,uuid,text,text),public.billing_complete_web_turn(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.billing_reserve_web_turn(uuid,uuid,text,uuid,text,text),public.billing_complete_web_turn(uuid,uuid,text) to service_role;