import { useCallback, useRef, useState, useEffect } from 'react';
import { fetchLibrary, LibraryNotPublished } from '../commonsRemote';
import { isCommonsPreview } from '../session';
import type { LibraryPage, LibraryQuery, Reading } from './model';
const requestPage = (query: LibraryQuery, signal: AbortSignal) =>
  import.meta.env.DEV && isCommonsPreview
    ? import('@/dev/commons/inbox').then((mod) => mod.previewLibrary(query))
    : fetchLibrary(query, signal);

export function useCatalog(
  q: string,
  kind: LibraryQuery['kind'],
  topic: string,
  restore = 0,
  allowSamples = false,
  showSamples = false,
) {
  const active = useRef<AbortController>();
  const initialCount = useRef(restore);
  initialCount.current = restore;
  const failedCursor = useRef<Reading | undefined>();
  const [page, setPage] = useState<LibraryPage & { samples?: boolean }>();
  const [loading, busy] = useState(true);
  const [error, fail] = useState(false);
  const load = useCallback(
    async (last?: Reading) => {
      active.current?.abort();
      const controller = new AbortController();
      active.current = controller;
      busy(true);
      fail(false);
      try {
        if (import.meta.env.DEV && showSamples) {
          const samples = await import('@/dev/commons/library');
          if (!controller.signal.aborted) {
            failedCursor.current = undefined;
            setPage(samples.readingSamples({ q, kind, topic }));
          }
          return;
        }
        const result: LibraryPage = { items: [], more: false };
        let after = last;
        const count = last ? 0 : initialCount.current;
        do {
          const batch = await requestPage(
            { q, kind, topic, cursor: after && { createdAt: after.createdAt, id: after.id } },
            controller.signal,
          );
          if (controller.signal.aborted) return;
          result.items.push(...batch.items);
          result.more = batch.more;
          if (typeof batch.total === 'number' && Number.isFinite(batch.total)) {
            result.total = batch.total;
          }
          after = batch.items.at(-1);
        } while (after && result.more && result.items.length < count);
        failedCursor.current = undefined;
        setPage((old) =>
          last && old
            ? {
                items: [...old.items, ...result.items],
                more: result.more,
                total: result.total ?? old.total,
              }
            : result,
        );
      } catch (error) {
        // Only the development Library index. Never offer example IDs in
        // citations, the manuscript editor, or a public catalog.
        if (
          import.meta.env.DEV &&
          allowSamples &&
          error instanceof LibraryNotPublished &&
          !controller.signal.aborted
        ) {
          const samples = await import('@/dev/commons/library').catch(() => null);
          if (samples && !controller.signal.aborted) {
            failedCursor.current = undefined;
            setPage(samples.readingSamples({ q, kind, topic }));
            return;
          }
        }
        if (!controller.signal.aborted) {
          failedCursor.current = last;
          fail(true);
        }
      } finally {
        if (!controller.signal.aborted) busy(false);
      }
    },
    [q, kind, topic, allowSamples, showSamples],
  );
  useEffect(() => {
    busy(true);
    const timer = window.setTimeout(() => void load(), q ? 230 : 0);
    return () => {
      clearTimeout(timer);
      active.current?.abort();
    };
  }, [load, q]);
  return {
    page,
    loading,
    error,
    more: () => void load(error ? failedCursor.current : page?.items.at(-1)),
  };
}
