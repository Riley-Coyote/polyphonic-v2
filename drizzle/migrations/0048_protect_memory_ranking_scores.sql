CREATE OR REPLACE FUNCTION public.protect_memory_ranking_scores()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  -- Only direct browser sessions are restricted. Server-side work (service role,
  -- scheduled jobs, definer functions) keeps full control of ranking scores.
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;

  IF TG_TABLE_NAME = 'memories' THEN
    IF TG_OP = 'INSERT' THEN
      NEW.relevance_score := 0.5;
    ELSE
      NEW.relevance_score := OLD.relevance_score;
    END IF;
  ELSIF TG_TABLE_NAME = 'engrams' THEN
    IF TG_OP = 'INSERT' THEN
      NEW.surprise_score := 0.0;
    ELSE
      NEW.surprise_score := OLD.surprise_score;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS protect_memories_ranking_scores ON public.memories;
CREATE TRIGGER protect_memories_ranking_scores
  BEFORE INSERT OR UPDATE ON public.memories
  FOR EACH ROW EXECUTE FUNCTION public.protect_memory_ranking_scores();

DROP TRIGGER IF EXISTS protect_engrams_ranking_scores ON public.engrams;
CREATE TRIGGER protect_engrams_ranking_scores
  BEFORE INSERT OR UPDATE ON public.engrams
  FOR EACH ROW EXECUTE FUNCTION public.protect_memory_ranking_scores();