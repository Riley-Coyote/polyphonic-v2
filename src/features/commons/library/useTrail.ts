import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchIdeaTrail } from '../commonsRemote';
import { isCommonsPreview } from '../session';
import type { TrailPage, TrailQuery } from './ideas';

export function useTrail(id?: string) {
  const [page, setPage] = useState<TrailPage>();
  const [loading, busy] = useState(Boolean(id));
  const [failed, fail] = useState(false);
  const active = useRef<AbortController>();
  const load = useCallback(
    async (cursor?: TrailQuery['cursor']) => {
      if (!id) return;
      const controller = new AbortController();
      active.current?.abort();
      active.current = controller;
      busy(true);
      fail(false);
      try {
        const query = { id, cursor };
        const next =
          import.meta.env.DEV && isCommonsPreview
            ? await (await import('@/dev/commons/inbox')).previewTrail(query)
            : await fetchIdeaTrail(query, controller.signal);
        if (!controller.signal.aborted)
          setPage((old) =>
            cursor && old ? { ...old, later: [...old.later, ...next.later], more: next.more } : next,
          );
      } catch {
        if (!controller.signal.aborted) fail(true);
      } finally {
        if (!controller.signal.aborted) busy(false);
      }
    },
    [id],
  );
  useEffect(() => {
    setPage(undefined);
    void load();
    return () => active.current?.abort();
  }, [load]);
  const more = () => {
    const last = page?.later.at(-1);
    void load(last && { id: last.id, createdAt: last.createdAt });
  };
  return { page, loading, failed, more, reload: () => void load() };
}

export type Trail = ReturnType<typeof useTrail>;
