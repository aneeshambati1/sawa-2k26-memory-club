// Remove objects created for uploads that failed before their media rows
// were committed. Group by bucket so one cleanup pass handles mixed buckets.
export async function cleanupUploadedIntents(db, intents, defaultBucket) {
  const rows = Array.isArray(intents) ? intents.filter((item) => item && !item.consumed_at) : [];
  const grouped = new Map();
  for (const item of rows) {
    const bucket = String(item.bucket || defaultBucket || "").trim();
    const path = String(item.storage_path || "").trim();
    if (!bucket || !path) continue;
    if (!grouped.has(bucket)) grouped.set(bucket, []);
    grouped.get(bucket).push(path);
  }

  const errors = [];
  for (const [bucket, paths] of grouped) {
    const { error } = await db.storage.from(bucket).remove(paths);
    if (error) errors.push({ stage: "storage", bucket, message: error.message });
  }

  const ids = [...new Set(rows.map((item) => item.id).filter(Boolean))];
  if (ids.length) {
    const { error } = await db.from("upload_intents").delete().in("id", ids);
    if (error) errors.push({ stage: "intents", message: error.message });
  }
  return errors;
}
