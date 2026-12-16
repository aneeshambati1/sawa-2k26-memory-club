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
  if (ids.length && !errors.some((error) => error.stage === "storage")) {
    const { error } = await db.from("upload_intents").delete().in("id", ids);
    if (error) errors.push({ stage: "intents", message: error.message });
  }
  return errors;
}

export async function cleanupExpiredUploadIntents(db, defaultBucket, limit = 50) {
  const safeLimit = Math.max(1, Math.min(100, Number(limit) || 50));
  const { data: expired, error: intentError } = await db
    .from("upload_intents")
    .select("*")
    .is("consumed_at", null)
    .lte("expires_at", new Date().toISOString())
    .limit(safeLimit);
  if (intentError) return [{ stage: "lookup", message: intentError.message }];
  if (!Array.isArray(expired) || expired.length === 0) return [];

  const mediaIds = [...new Set(expired.map((item) => item.media_id).filter(Boolean))];
  if (!mediaIds.length) return await cleanupUploadedIntents(db, expired, defaultBucket);

  const { data: linkedMedia, error: mediaError } = await db
    .from("media")
    .select("id")
    .in("id", mediaIds);
  if (mediaError) return [{ stage: "media_lookup", message: mediaError.message }];

  const committedIds = new Set((linkedMedia || []).map((row) => row.id));
  const abandoned = expired.filter((item) => !committedIds.has(item.media_id));
  return await cleanupUploadedIntents(db, abandoned, defaultBucket);
}
