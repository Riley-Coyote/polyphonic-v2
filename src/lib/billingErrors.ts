export async function billingErrorReason(error: unknown, data: unknown): Promise<string | undefined> {
  if (data && typeof data === "object" && "reason" in data && typeof data.reason === "string") return data.reason;
  if (error && typeof error === "object" && "context" in error && error.context instanceof Response) {
    const body = await error.context.clone().json().catch(() => null);
    return typeof body?.reason === "string" ? body.reason : undefined;
  }
  return undefined;
}