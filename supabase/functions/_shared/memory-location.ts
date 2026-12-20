/**
 * Shared Mac Memory Mode guard.
 *
 * When a user configures `memory_settings.memory_location = 'mac'`, cloud
 * memory pipelines MUST skip all cloud memory reads and writes (queuing for
 * local Mac Mnemos sync where applicable instead).
 *
 * Fails CLOSED on database read errors so a transient outage never leaks
 * Mac-only memories into cloud storage.
 */

export type MemoryLocation = "cloud" | "mac";

export interface MemoryLocationQuery {
  select(columns: string): MemoryLocationQuery;
  eq(column: string, value: unknown): MemoryLocationQuery;
  in(column: string, values: unknown[]): MemoryLocationQuery;
  maybeSingle(): PromiseLike<{ data: unknown; error: unknown }>;
  then?: PromiseLike<{ data: unknown; error: unknown }>["then"];
}

export interface MemoryLocationClient {
  from(table: string): MemoryLocationQuery;
}

/**
 * Returns `"mac"` if the user keeps their memory locally on their Mac, or
 * `"cloud"` otherwise. Fails closed to `"mac"` on unexpected DB read errors.
 */
export async function getMemoryLocation(
  supabase: MemoryLocationClient,
  userId: string,
): Promise<MemoryLocation> {
  if (!userId || typeof userId !== "string") return "mac";
  try {
    const { data, error } = await supabase
      .from("memory_settings")
      .select("memory_location")
      .eq("user_id", userId)
      .maybeSingle();

    if (error) {
      console.warn("[memory-location] lookup failed; failing closed to mac mode:", error);
      return "mac";
    }
    const row = data as { memory_location?: string | null } | null;
    return row?.memory_location === "mac" ? "mac" : "cloud";
  } catch (err) {
    console.warn("[memory-location] unexpected lookup error; failing closed to mac mode:", err);
    return "mac";
  }
}

/**
 * Convenience predicate: returns `true` when cloud memory reads/writes must be
 * skipped for `userId` because memory lives on their Mac.
 */
export async function isMacMemoryMode(
  supabase: MemoryLocationClient,
  userId: string,
): Promise<boolean> {
  return (await getMemoryLocation(supabase, userId)) === "mac";
}

/**
 * Batch filter for cron/cohort dispatchers: returns the subset of `userIds`
 * operating in `"cloud"` memory mode. Fails closed (empty Set) on DB errors.
 */
export async function filterCloudMemoryUserIds(
  supabase: MemoryLocationClient,
  userIds: readonly string[],
): Promise<Set<string>> {
  const unique = [...new Set(userIds.filter((id) => typeof id === "string" && id.trim().length > 0))];
  if (unique.length === 0) return new Set();

  try {
    const result = await (supabase
      .from("memory_settings")
      .select("user_id, memory_location")
      .in("user_id", unique) as unknown as PromiseLike<{ data: unknown; error: unknown }>);

    if (result?.error) {
      console.warn("[memory-location] batch lookup failed; failing closed (0 cloud users):", result.error);
      return new Set();
    }

    const macUsers = new Set<string>();
    const rows = Array.isArray(result?.data) ? result.data : [];
    for (const entry of rows) {
      if (
        entry &&
        typeof entry === "object" &&
        (entry as { memory_location?: unknown }).memory_location === "mac" &&
        typeof (entry as { user_id?: unknown }).user_id === "string"
      ) {
        macUsers.add((entry as { user_id: string }).user_id);
      }
    }

    return new Set(unique.filter((id) => !macUsers.has(id)));
  } catch (err) {
    console.warn("[memory-location] unexpected batch lookup error; failing closed:", err);
    return new Set();
  }
}
