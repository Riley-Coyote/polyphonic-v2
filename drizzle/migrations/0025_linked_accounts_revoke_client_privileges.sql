REVOKE ALL ON public.app_user_connections, public.linked_accounts FROM anon, authenticated;
GRANT ALL ON public.app_user_connections, public.linked_accounts TO service_role;