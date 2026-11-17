import { handleCorsPreflightIfNeeded } from "../_shared/cors.ts";
import {
  deleteExportJobChunks,
  handleError,
  jsonResponse,
  readJsonBody,
  requireAuth,
  requiredString,
  recoverStalledExport,
} from "../_shared/account-portability/server.ts";
import { EXPORT_STALE_MS } from "../_shared/account-portability/exportRecovery.ts";

// A running export heartbeats at least once per table; if nothing has been
// written for this long the worker died (usually OOM) and the job is stale.
const STALE_JOB_MS = 10 * 60 * 1000;

Deno.serve(async (req) => {
  const preflight = handleCorsPreflightIfNeeded(req);
  if (preflight) return preflight;
  if (req.method !== "POST") return jsonResponse(req, { error: "Method not allowed" }, 405);

  try {
    const { admin, user } = await requireAuth(req);
    const body = await readJsonBody(req);
    const jobId = requiredString(body, "job_id");
    const { data: job, error } = await admin
      .from("account_portability_jobs")
      .select("*")
      .eq("id", jobId)
      .eq("user_id", user.id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!job) return jsonResponse(req, { error: "Job not found" }, 404);

    const stale = job as { status?: unknown; updated_at?: unknown; direction?: unknown };
    const updatedAt = typeof stale.updated_at === "string" ? Date.parse(stale.updated_at) : NaN;
    if (
      stale.status === "processing"
      && Number.isFinite(updatedAt)
      && Date.now() - updatedAt > (stale.direction === "export" ? EXPORT_STALE_MS : STALE_JOB_MS)
    ) {
      const recovering = stale.direction === "export" && await recoverStalledExport(admin, user.id, jobId);
      if (!recovering) {
      const message = "Export stopped responding and was marked failed. Please try again.";
      await admin
        .from("account_portability_jobs")
        .update({
          status: "failed",
          errors: [message],
          updated_at: new Date().toISOString(),
        })
        .eq("id", jobId)
        .eq("user_id", user.id);
      if (stale.direction === "export") {
        await deleteExportJobChunks(admin, user.id, jobId).catch(() => {});
      }
      (job as Record<string, unknown>).status = "failed";
      (job as Record<string, unknown>).errors = [message];
      }
    }

    const { count } = await admin
      .from("account_portability_row_map")
      .select("id", { count: "exact", head: true })
      .eq("job_id", jobId)
      .eq("user_id", user.id);


    const jobRow = job as {
      direction?: unknown;
      status?: unknown;
      storage_bucket?: unknown;
      storage_path?: unknown;
    };
    let signed_url: string | null = null;
    if (
      jobRow.direction === "export"
      && jobRow.status === "completed"
      && typeof jobRow.storage_bucket === "string"
      && typeof jobRow.storage_path === "string"
    ) {
      const { data } = await admin.storage
        .from(jobRow.storage_bucket)
        .createSignedUrl(jobRow.storage_path, 60 * 60 * 24 * 7);
      signed_url = data?.signedUrl ?? null;
    }

    return jsonResponse(req, { ok: true, job, row_maps: count || 0, signed_url });
  } catch (error) {
    return handleError(req, error);
  }
});
