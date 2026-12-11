CREATE OR REPLACE FUNCTION public.billing_fulfill_checkout_topup(p_intent_id uuid, p_session_id text, p_environment text)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
declare
 v_intent public.billing_checkout_intents%rowtype;
 v_wallet_id uuid;
 v_credits integer;
 v_inserted integer;
begin
 select * into v_intent from public.billing_checkout_intents where id = p_intent_id for update;
 if not found or v_intent.environment <> p_environment or v_intent.kind <> 'topup' or v_intent.stripe_session_id is distinct from p_session_id then raise exception 'invalid_topup_checkout'; end if;
 v_credits := (case v_intent.price_id when 'topup_150' then 150 when 'topup_500' then 500 when 'topup_1000' then 1000 else null end) * v_intent.quantity;
 if v_credits is null then raise exception 'unknown_topup_price'; end if;
 select coalesce(merged_into, id) into v_wallet_id from public.billing_wallets where id = v_intent.wallet_id and environment = p_environment;
 if v_wallet_id is null then raise exception 'wallet_not_found'; end if;
 insert into public.billing_events(external_tx_id, environment, event_type) values ('checkout:' || p_session_id, p_environment, 'topup') on conflict do nothing;
 get diagnostics v_inserted = row_count;
 if v_inserted = 0 then return; end if;
 update public.billing_wallets set topup_balance = topup_balance + v_credits, updated_at = now() where id = v_wallet_id;
 insert into public.billing_ledger(wallet_id, entry_kind, payment_source, external_tx_id, topup_delta, credits, breakdown)
 values(v_wallet_id, 'topup', 'stripe', 'checkout:' || p_session_id, v_credits, v_credits, jsonb_build_object('price_id', v_intent.price_id, 'quantity', v_intent.quantity));
end; $function$;

CREATE OR REPLACE FUNCTION public.billing_fulfill_topup(p_wallet_id uuid, p_event_id text, p_environment text, p_price_id text)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_wallet_id uuid;
  v_credits integer;
  v_event_inserted integer;
begin
  insert into public.billing_events (external_tx_id, environment, event_type)
  values (p_event_id, p_environment, 'topup') on conflict do nothing;
  get diagnostics v_event_inserted = row_count;
  if v_event_inserted = 0 then return; end if;
  select merged_into into v_wallet_id from public.billing_wallets where id = p_wallet_id;
  v_wallet_id := coalesce(v_wallet_id, p_wallet_id);
  v_credits := case p_price_id when 'topup_150' then 150 when 'topup_500' then 500 when 'topup_1000' then 1000 else null end;
  if v_credits is null then raise exception 'unknown_topup_price'; end if;
  update public.billing_wallets set topup_balance = topup_balance + v_credits, updated_at = now() where id = v_wallet_id;
  insert into public.billing_ledger (wallet_id, entry_kind, payment_source, external_tx_id, topup_delta, credits, breakdown)
  values (v_wallet_id, 'topup', 'stripe', p_event_id, v_credits, v_credits, jsonb_build_object('price_id', p_price_id));
end;
$function$;

REVOKE EXECUTE ON FUNCTION public.billing_fulfill_checkout_topup(uuid, text, text) FROM public, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.billing_fulfill_topup(uuid, text, text, text) FROM public, anon, authenticated;