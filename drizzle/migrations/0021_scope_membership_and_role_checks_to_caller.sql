-- These helpers bypass row security to answer a yes/no question. Signed-in and
-- guest callers may now only ask about themselves; server-side callers
-- (service role, triggers, scheduled jobs) are unaffected.
CREATE OR REPLACE FUNCTION public.can_manage_group_room(p_room_id uuid, p_user_id uuid DEFAULT auth.uid())
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select (p_user_id = auth.uid() or coalesce(auth.role(), 'service_role') not in ('anon', 'authenticated'))
    and exists (select 1 from public.group_room_members where room_id = p_room_id and user_id = p_user_id and state = 'active' and role in ('owner','admin'));
$function$;

CREATE OR REPLACE FUNCTION public.can_read_group_message(p_room_id uuid, p_created_at timestamp with time zone, p_user_id uuid DEFAULT auth.uid())
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select (p_user_id = auth.uid() or coalesce(auth.role(), 'service_role') not in ('anon', 'authenticated'))
    and exists (select 1 from public.group_room_members m where m.room_id = p_room_id and m.user_id = p_user_id and m.state = 'active' and (m.can_see_history_before_join or m.joined_at <= p_created_at));
$function$;

CREATE OR REPLACE FUNCTION public.is_group_room_member(p_room_id uuid, p_user_id uuid DEFAULT auth.uid())
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select (p_user_id = auth.uid() or coalesce(auth.role(), 'service_role') not in ('anon', 'authenticated'))
    and exists (select 1 from public.group_room_members where room_id = p_room_id and user_id = p_user_id and state = 'active');
$function$;

CREATE OR REPLACE FUNCTION public.has_active_subscription(user_uuid uuid, check_env text DEFAULT 'live'::text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select (user_uuid = auth.uid() or coalesce(auth.role(), 'service_role') not in ('anon', 'authenticated'))
    and exists (select 1 from public.subscriptions where user_id = user_uuid and environment = check_env and (
    (status in ('active','trialing','past_due') and (current_period_end is null or current_period_end > now()))
    or (status = 'canceled' and current_period_end > now())));
$function$;

CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role app_role)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT (_user_id = auth.uid() or coalesce(auth.role(), 'service_role') not in ('anon', 'authenticated'))
    AND EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role)
$function$;