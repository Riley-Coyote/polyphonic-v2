// Keep a cancelled tombstone: deleting the row invokes a legacy SQL trigger
// that directly deletes storage.objects, which Storage correctly refuses.
export async function cancelDraftAttachment(admin: any, row: any, userId: string) {
  const { data: cancelled, error } = await admin.from("chat_attachments")
    .update({ status: "cancelled" })
    .eq("id", row.id).eq("user_id", userId)
    .is("message_id", null).is("group_message_id", null)
    .select("id");
  if (error) throw error;
  if (!cancelled?.length) throw new Error("The attachment is no longer an unsent draft");

  const paths = new Set<string>();
  if (row.storage_path) paths.add(row.storage_path);
  for (const derivative of Array.isArray(row.derivatives) ? row.derivatives : []) {
    const path = derivative.storage_path || derivative.storagePath;
    if (typeof path === "string" && path) paths.add(path);
  }
  if (paths.size) {
    const { error: storageError } = await admin.storage.from(row.bucket).remove([...paths]);
    if (storageError) throw storageError;
  }
}