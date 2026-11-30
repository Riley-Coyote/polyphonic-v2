DROP POLICY IF EXISTS "handles public read" ON public.handles;
CREATE POLICY "Owners can read their handles" ON public.handles FOR SELECT TO authenticated
USING (owner_user_id = (select auth.uid()));
CREATE OR REPLACE FUNCTION public.is_handle_available(p_handle text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT NOT EXISTS (SELECT 1 FROM public.handles WHERE handle = lower(p_handle));
$$;
REVOKE EXECUTE ON FUNCTION public.is_handle_available(text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.is_handle_available(text) TO authenticated, service_role;