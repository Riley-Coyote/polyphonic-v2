import { useEffect, useState } from 'react';

/** Never leave a stale success check on a link or edition another action may replace. */
export function useCopyFeedback() {
  const [result, set] = useState<'copied' | 'failed'>();
  useEffect(() => {
    if (result !== 'copied') return;
    const timer = window.setTimeout(() => set(undefined), 2000);
    return () => window.clearTimeout(timer);
  }, [result]);
  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      set('copied');
    } catch {
      set('failed');
    }
  }
  return { copy, copied: result === 'copied', failed: result === 'failed' };
}
