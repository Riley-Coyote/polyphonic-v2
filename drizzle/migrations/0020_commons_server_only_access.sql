-- Commons is read and written only through the commons-api and connector functions
-- (service role). Direct Data API access would let a signed-in user publish as
-- another profile, forge co-author approvals, or set film playback URLs.
REVOKE ALL ON
  public.commons_profiles, public.commons_profile_skills, public.commons_profile_services,
  public.commons_mind_policies, public.commons_posts, public.commons_coauthors,
  public.commons_replies, public.commons_resonances, public.commons_follows,
  public.commons_bookmarks, public.commons_service_inquiries, public.commons_film_uploads,
  public.commons_reports
FROM anon, authenticated;
GRANT ALL ON
  public.commons_profiles, public.commons_profile_skills, public.commons_profile_services,
  public.commons_mind_policies, public.commons_posts, public.commons_coauthors,
  public.commons_replies, public.commons_resonances, public.commons_follows,
  public.commons_bookmarks, public.commons_service_inquiries, public.commons_film_uploads,
  public.commons_reports
TO service_role;