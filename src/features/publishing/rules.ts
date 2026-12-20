// Browser-safe re-exports of Team G pure formatting & validation rules so
// frontend studios and backend Edge Functions share a single source of truth.

export {
  MAX_X_THREAD_TWEETS,
  X_POST_LIMIT,
  splitTextIntoXThread,
  validateXThread,
  xPostLength,
  xThreadTweetLength,
} from '../../../supabase/functions/_shared/integrations/x-threads';

export {
  buildSubstackDraftKit,
  escapeHtml,
  markdownToSemanticHtml,
  normalizeSubstackPublicationUrl,
  slugifyFilename,
  type SubstackDraftKit,
} from '../../../supabase/functions/_shared/integrations/substack';

export {
  buildGithubBlogMarkdown,
  validateWordPressSiteUrl,
  type GithubBlogDraftBundle,
} from '../../../supabase/functions/_shared/integrations/wordpress';

export {
  buildGhostDraftPayload,
  validateGhostSiteUrl,
} from '../../../supabase/functions/_shared/integrations/ghost';
