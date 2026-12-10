alter table public.billing_checkout_intents add column quantity integer not null default 1 check (quantity between 1 and 100);

create or replace function public.billing_fulfill_checkout_topup(p_intent_id uuid, p_session_id text, p_environment text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
 v_intent public.billing_checkout_intents%rowtype;
 v_wallet_id uuid;
 v_credits integer;
 v_inserted integer;
begin
 select * into v_intent from public.billing_checkout_intents where id = p_intent_id for update;
 if not found or v_intent.environment <> p_environment or v_intent.kind <> 'topup' or v_intent.stripe_session_id is distinct from p_session_id then raise exception 'invalid_topup_checkout'; end if;
 v_credits := (case v_intent.price_id when 'topup_150' then 150 when 'topup_500' then 500 else null end) * v_intent.quantity;
 if v_credits is null then raise exception 'unknown_topup_price'; end if;
 select coalesce(merged_into, id) into v_wallet_id from public.billing_wallets where id = v_intent.wallet_id and environment = p_environment;
 if v_wallet_id is null then raise exception 'wallet_not_found'; end if;
 insert into public.billing_events(external_tx_id, environment, event_type) values ('checkout:' || p_session_id, p_environment, 'topup') on conflict do nothing;
 get diagnostics v_inserted = row_count;
 if v_inserted = 0 then return; end if;
 update public.billing_wallets set topup_balance = topup_balance + v_credits, updated_at = now() where id = v_wallet_id;
 insert into public.billing_ledger(wallet_id, entry_kind, payment_source, external_tx_id, topup_delta, credits, breakdown)
 values(v_wallet_id, 'topup', 'stripe', 'checkout:' || p_session_id, v_credits, v_credits, jsonb_build_object('price_id', v_intent.price_id, 'quantity', v_intent.quantity));
end; $$;
revoke execute on function public.billing_fulfill_checkout_topup(uuid,text,text) from public, anon, authenticated;
grant execute on function public.billing_fulfill_checkout_topup(uuid,text,text) to service_role;