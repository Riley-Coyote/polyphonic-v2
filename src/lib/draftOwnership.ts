/** Resolve project ownership for an unsaved chat draft from its current URL. */
export function resolvePendingProjectId(
  params: Pick<URLSearchParams, 'get'>,
  hasThread: boolean,
): string | null {
  if (hasThread) return null;
  return params.get('project')?.trim() || null;
}
