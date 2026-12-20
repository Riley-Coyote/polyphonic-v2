import { createStore } from 'zustand/vanilla';

// AuthInit supplies the active id before loading any account data. Keep
// Supabase and the exhibition catalog out of this small routing dependency.
export const commonsAccount = createStore<string | null>(() => null);

// The local workspace has its own document, storage and router. Direct links
// to its other places must also boot outside AuthInit. Never infer a session
// from a query parameter or put an example identity in the auth store.
export const isCommonsPreview =
  import.meta.env.DEV &&
  typeof window !== 'undefined' &&
  /^\/__dev\/(?:commons|chat|agents|memory|profile|settings|projects|groups|import|imessage|workspace|research)(?:\/|$)/.test(window.location.pathname);

export function commonsLink(path: string) {
  return window.location.origin + (isCommonsPreview ? '/__dev' : '') + path;
}
