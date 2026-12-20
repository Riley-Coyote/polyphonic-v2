/**
 * ACK-First background execution helper (`EdgeRuntime.waitUntil`).
 *
 * All messaging webhook adapters MUST return an HTTP 200 ACK in < 1 second
 * (e.g. Discord Type 5 Deferred Message, Slack 200 OK, Telegram 200 OK,
 * WhatsApp 200 OK) and execute continuity + LLM + outbound delivery inside
 * `EdgeRuntime.waitUntil(...)` so platforms never trigger retry storms.
 */

export type WaitUntilHook = (promise: Promise<unknown>) => void;

interface EdgeRuntimeGlobal {
  EdgeRuntime?: {
    waitUntil?: (promise: Promise<unknown>) => void;
  };
}

/**
 * Schedules background work onto Supabase `EdgeRuntime.waitUntil` when present,
 * catching all rejections cleanly so background failures never crash the isolate.
 */
export function scheduleBackgroundWork(
  work: () => Promise<unknown>,
  customWaitUntil?: WaitUntilHook,
): Promise<void> {
  const safePromise = Promise.resolve()
    .then(() => work())
    .then(() => undefined)
    .catch((err) => {
      console.error("[messaging-bridge] background task error:", err);
    });

  if (customWaitUntil) {
    customWaitUntil(safePromise);
    return safePromise;
  }

  const edgeRuntime = (globalThis as unknown as EdgeRuntimeGlobal).EdgeRuntime;
  if (edgeRuntime && typeof edgeRuntime.waitUntil === "function") {
    edgeRuntime.waitUntil(safePromise);
  }

  return safePromise;
}
