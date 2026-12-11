import { AGENT_ID_PATTERN, isSidecar } from "./logic.ts";

// Inject Zod so this pure schema is usable by both Deno's npm imports and the browser test runner.
export function bridgeSchema(z: any) {
  const user = { supabase_user_id: z.string().uuid() };
  const agent = { ...user, agent_id: z.string().regex(AGENT_ID_PATTERN).refine((id: string) => !isSidecar(id), "sidecar_not_allowed") };
  const text = z.string().trim().min(1).max(2000);
  return z.discriminatedUnion("action", [
    z.object({ action: z.literal("list_agents"), ...user }),
    z.object({ action: z.literal("load_context"), ...agent, query: z.string().trim().max(2000).optional() }),
    z.object({ action: z.literal("recall"), ...agent, query: text, limit: z.number().int().min(1).max(20).default(10), include_archived: z.boolean().default(false) }),
    z.object({ action: z.literal("capture"), ...agent, content: text, context: z.string().max(4000).optional(),
      importance: z.enum(["low", "medium", "high", "auto"]).default("auto"), standing: z.boolean().default(false), model: z.string().max(255).optional() }),
    z.object({ action: z.literal("correct"), ...agent, query: text.optional(), target_id: z.string().uuid().optional(),
      correction: text.optional(), action_type: z.enum(["update", "forget", "archive"]).default("update") }),
  ]).superRefine((body: Record<string, any>, ctx: { addIssue: (issue: { code: string; message: string }) => void }) => {
    if (body.action !== "correct") return;
    if (!body.target_id && !body.query && !body.correction) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "correction_target_required" });
    if (body.action_type === "update" && !body.correction) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "correction_required" });
    if (body.action_type !== "update" && !body.target_id && !body.query) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "correction_target_required" });
  });
}