// Keep link material out of server paths, the auth provider's redirect,
// and saved Commons state. Only bridge the current tab through sign-in.
const storageKey = 'polyphonic:commons:pending-invitation';
const valid = (value: string) => /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value);
export function invitationKey(hash: string): string | undefined {
  if (hash.startsWith('#invite=')) {
    const token = hash.slice(8);
    return valid(token) ? token : undefined;
  }
  try {
    const saved = JSON.parse(sessionStorage.getItem(storageKey) || 'null');
    if (saved?.until > Date.now() && valid(saved.token)) return saved.token;
  } catch {
    /* A signed-in visitor can reopen the original link. */
  }
}
export function rememberKey(token?: string) {
  try {
    if (!token) sessionStorage.removeItem(storageKey);
    else sessionStorage.setItem(storageKey, JSON.stringify({ token, until: Date.now() + 30 * 60_000 }));
  } catch {
    /* No local storage fallback for a private link. */
  }
}
