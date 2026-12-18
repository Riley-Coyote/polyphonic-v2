REVOKE ALL ON
  public.commons_topic_rooms,
  public.commons_topic_members,
  public.commons_topic_notes,
  public.commons_topic_replies,
  public.commons_topic_knowledge,
  public.commons_topic_knowledge_comments,
  public.commons_topic_resonances
FROM PUBLIC, anon, authenticated;

GRANT ALL ON
  public.commons_topic_rooms,
  public.commons_topic_members,
  public.commons_topic_notes,
  public.commons_topic_replies,
  public.commons_topic_knowledge,
  public.commons_topic_knowledge_comments,
  public.commons_topic_resonances
TO service_role;