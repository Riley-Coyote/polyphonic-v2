// Room files can be withdrawn from a member, so their links are short-lived; a
// person's own files keep the longer lifetime.
export const ROOM_ATTACHMENT_URL_TTL_SECONDS = 600;
export const OWN_ATTACHMENT_URL_TTL_SECONDS = 3600;

export function attachmentUrlTtlSeconds(row: { room_id?: unknown }): number {
  return typeof row.room_id === "string" && row.room_id ? ROOM_ATTACHMENT_URL_TTL_SECONDS : OWN_ATTACHMENT_URL_TTL_SECONDS;
}
