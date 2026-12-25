// openclaw-register-result
// Bridge POSTs progress and final results here. Authenticated by device token
// (NOT user JWT) since this runs on the bridge with a long-lived credential.
//
// Body: {
//   job_id, device_id, device_token,
//   status: 'running' | 'completed' | 'failed' | 'timeout',
//   chunk?:  { delta?: string, thinking?: string, raw?: any },
//   result?: any,
//   error?:  string
// }
//
// For chunks → broadcasts on job:{job_id} so chat-multi can stream.
// For terminal status → updates the job row + broadcasts job.complete.

import {
  authenticateDeviceToken,
  corsHeaders,
  getServiceClient,
  jsonResponse,
} from "../_shared/openclaw/auth.ts";
import { readRequestTextBounded } from "../_shared/url-guard.ts";

const TERMINAL = new Set(["completed", "failed", "timeout"]);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return jsonResponse({ error: "POST only" }, 405);

  try {
    const rawBody = await readRequestTextBounded(req, 1024 * 1024);
    if (!rawBody.ok) return jsonResponse({ error: rawBody.error }, rawBody.status);
    let body: any = null;
    try {
      body = JSON.parse(rawBody.text);
    } catch {
      body = null;
    }
    if (!body || typeof body.job_id !== "string" || typeof body.device_id !== "string") {
      return jsonResponse({ error: "job_id and device_id required" }, 400);
    }
    const deviceToken =
      (typeof body.device_token === "string" && body.device_token) ||
      req.headers.get("x-device-token") ||
      "";
    const auth = await authenticateDeviceToken(body.device_id, deviceToken);
    if (!auth) return jsonResponse({ error: "Invalid device credentials" }, 401);

    const admin = getServiceClient();

    // Confirm job belongs to this device.
    const { data: job } = await admin
      .from("openclaw_jobs")
      .select("id, device_id, status")
      .eq("id", body.job_id)
      .maybeSingle();
    if (!job || job.device_id !== auth.device_id) {
      return jsonResponse({ error: "Job not found" }, 404);
    }

    if (TERMINAL.has(job.status)) {
      return jsonResponse({ error: "Job is already finalized" }, 409);
    }

    const status: string = body.status ?? "running";

    // Chunks: broadcast immediately, no DB write per chunk.
    if (body.chunk) {
      const channel = admin.channel(`job:${body.job_id}`);
      await channel.send({
        type: "broadcast",
        event: "job.chunk",
        payload: { job_id: body.job_id, chunk: body.chunk },
      });
      await admin.removeChannel(channel);

      // First chunk transitions the job to running.
      if (job.status === "queued") {
        await admin
          .from("openclaw_jobs")
          .update({ status: "running", started_at: new Date().toISOString() })
          .eq("id", body.job_id)
          .eq("status", "queued");
      }
    }

    if (TERMINAL.has(status)) {
      const update: Record<string, unknown> = {
        status,
        completed_at: new Date().toISOString(),
      };
      if (body.result !== undefined) update.result = body.result;
      if (typeof body.error === "string") update.error = body.error;
      const { data: finalized, error: upErr } = await admin
        .from("openclaw_jobs")
        .update(update)
        .eq("id", body.job_id)
        .in("status", ["queued", "running"])
        .select("id")
        .maybeSingle();
      if (upErr) throw upErr;
      if (!finalized) {
        return jsonResponse({ error: "Job is already finalized" }, 409);
      }

      const channel = admin.channel(`job:${body.job_id}`);
      await channel.send({
        type: "broadcast",
        event: "job.complete",
        payload: {
          job_id: body.job_id,
          status,
          result: body.result ?? null,
          error: body.error ?? null,
        },
      });
      await admin.removeChannel(channel);
    } else if (status === "running" && job.status === "queued") {
      await admin
        .from("openclaw_jobs")
        .update({ status: "running", started_at: new Date().toISOString() })
        .eq("id", body.job_id)
        .eq("status", "queued");
    }

    return jsonResponse({ ok: true });
  } catch (err) {
    console.error("openclaw-register-result error", err);
    return jsonResponse(
      { error: "Internal server error" },
      500,
    );
  }
});
