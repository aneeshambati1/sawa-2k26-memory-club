import { createClient } from "./_lib/supabase-compat.js";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const BUCKET = process.env.NEON_STORAGE_BUCKET || "memory-media";

// Keep each file tied to the bucket saved with its upload intent/media row.
// Preview and production deployments may use different private buckets.
function storageBucket(value: unknown): string {
  // Older media rows may not have a bucket column value; keep them on the
  // deployment's configured default while newer rows stay explicitly scoped.
  const name = typeof value === "string" ? value.trim() : "";
  return /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,254}$/.test(name) ? name : BUCKET;
}

async function removeStoredRows(supabase: any, rows: any[]) {
  const grouped = new Map<string, string[]>();
  for (const row of rows || []) {
    const path = typeof row?.storage_path === "string" ? row.storage_path : "";
    if (!path) continue;
    const bucket = storageBucket(row.bucket);
    if (!grouped.has(bucket)) grouped.set(bucket, []);
    grouped.get(bucket)!.push(path);
  }
  for (const [bucket, paths] of grouped) {
    const { error } = await supabase.storage.from(bucket).remove(paths);
    if (error) return error;
  }
  return null;
}

async function signStoredRows(supabase: any, rows: any[], expiresIn = 900) {
  const grouped = new Map<string, string[]>();
  for (const row of rows || []) {
    const path = typeof row?.storage_path === "string" ? row.storage_path : "";
    if (!path) continue;
    const bucket = storageBucket(row.bucket);
    if (!grouped.has(bucket)) grouped.set(bucket, []);
    grouped.get(bucket)!.push(path);
  }
  const urls = new Map<string, string>();
  for (const [bucket, paths] of grouped) {
    const { data, error } = await supabase.storage.from(bucket).createSignedUrls(paths, expiresIn);
    if (error) {
      console.error("Signed URL creation failed:", bucket, error.message);
      continue;
    }
    for (const item of data || []) {
      const signedURL = item.signedURL || item.signedUrl;
      if (item.path && signedURL) urls.set(`${bucket}::${item.path}`, signedURL);
    }
  }
  return urls;
}
const CODE_RE = /^(?:UNVI|SAWA)-([A-HJ-NP-Z2-9]{6}|[0-9]{6,})$/;
const TOKEN_RE = /^(?:unvi|sawa)_mt_[A-Za-z0-9_-]{32}$/;

const photoExt: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

const videoExt: Record<string, string> = {
  "video/mp4": "mp4",
  "video/webm": "webm",
  "video/quicktime": "mov",
};

type Settings = {
  max_photo_bytes: number;
  max_video_bytes: number;
  max_files_per_batch: number;
  max_video_seconds: number;
  participant_quota_bytes: number;
  allowed_photo_types: string[];
  allowed_video_types: string[];
};

const defaultSettings: Settings = {
  max_photo_bytes: 52428800,
  max_video_bytes: 209715200,
  max_files_per_batch: 5,
  max_video_seconds: 180,
  participant_quota_bytes: 1073741824,
  allowed_photo_types: ["image/jpeg", "image/png", "image/webp"],
  allowed_video_types: ["video/mp4", "video/webm", "video/quicktime"],
};

function response(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function mb(bytes: number): string {
  return `${Math.round(bytes / (1024 * 1024))} MB`;
}

async function sha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0")).join("");
}

function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  const connecting = request.headers.get("cf-connecting-ip");
  return forwarded?.split(",")[0]?.trim() || connecting || "unknown";
}

// deno-lint-ignore no-explicit-any
async function findParticipant(supabase: any, code: unknown, token: unknown) {
  if (typeof code !== "string" || !CODE_RE.test(code)) return null;
  if (typeof token !== "string" || !TOKEN_RE.test(token)) return null;
  const hash = await sha256Hex(token);
  const { data } = await supabase
    .from("participants")
    .select("*")
    .eq("participant_code", code)
    .eq("manage_token_hash", hash)
    .maybeSingle();
  return data || null;
}

// deno-lint-ignore no-explicit-any
async function loadSettings(supabase: any): Promise<Settings> {
  const { data } = await supabase
    .from("upload_settings")
    .select("*")
    .eq("id", 1)
    .maybeSingle();
  if (!data) return defaultSettings;
  return {
    max_photo_bytes: Number(data.max_photo_bytes) || defaultSettings.max_photo_bytes,
    max_video_bytes: Number(data.max_video_bytes) || defaultSettings.max_video_bytes,
    max_files_per_batch: Number(data.max_files_per_batch) || defaultSettings.max_files_per_batch,
    max_video_seconds: Number(data.max_video_seconds) || defaultSettings.max_video_seconds,
    participant_quota_bytes: Number(data.participant_quota_bytes) || defaultSettings.participant_quota_bytes,
    allowed_photo_types: Array.isArray(data.allowed_photo_types) && data.allowed_photo_types.length
      ? data.allowed_photo_types : defaultSettings.allowed_photo_types,
    allowed_video_types: Array.isArray(data.allowed_video_types) && data.allowed_video_types.length
      ? data.allowed_video_types : defaultSettings.allowed_video_types,
  };
}

// deno-lint-ignore no-explicit-any
async function usageOf(supabase: any, participantId: string) {
  const { data } = await supabase
    .from("storage_usage")
    .select("bytes_used, file_count")
    .eq("participant_id", participantId)
    .maybeSingle();
  return {
    bytes_used: Number(data?.bytes_used || 0),
    file_count: Number(data?.file_count || 0),
  };
}

// deno-lint-ignore no-explicit-any
async function writeUsage(supabase: any, participantId: string, bytes: number, count: number) {
  const { error } = await supabase.from("storage_usage").upsert(
    {
      participant_id: participantId,
      bytes_used: bytes,
      file_count: count,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "participant_id" },
  );
  if (error) console.error("Storage usage update failed:", error.message);
}

async function handle(request: Request) {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return response({ error: "Method not allowed." }, 405);

  const supabase = createClient();

  const settings = await loadSettings(supabase);
  const contentType = request.headers.get("content-type") || "";

  /* ================= JSON ACTIONS ================= */
  if (!contentType.includes("multipart/form-data")) {
    let body: Record<string, unknown>;
    try {
      body = await request.json();
    } catch {
      return response({ error: "Invalid JSON request." }, 400);
    }

    const action = String(body.action || "");

    // Public upload limits so the browser can validate before sending.
    if (action === "settings") {
      return response({
        success: true,
        settings: {
          max_photo_bytes: settings.max_photo_bytes,
          max_video_bytes: settings.max_video_bytes,
          max_files_per_batch: settings.max_files_per_batch,
          max_video_seconds: settings.max_video_seconds,
          participant_quota_bytes: settings.participant_quota_bytes,
          allowed_photo_types: settings.allowed_photo_types,
          allowed_video_types: settings.allowed_video_types,
        },
      });
    }

    const rateKey = `upload:${await sha256Hex(clientIp(request))}`;
    const { data: allowed, error: rateError } = await supabase.rpc("allow_action_attempt", {
      p_rate_key: rateKey,
      p_max: 200,
    });
    if (rateError) {
      console.error("Rate-limit check failed:", rateError.message);
      return response({ error: "Uploads are temporarily unavailable." }, 503);
    }
    if (allowed !== true) {
      return response({ error: "Too many requests. Please try again later." }, 429);
    }

    const me = await findParticipant(supabase, body.participant_code, body.manage_token);
    if (!me) return response({ error: "We couldn't verify your participant code and token." }, 401);
    if (me.status === "deleted") return response({ error: "This registration has been deleted." }, 410);

    // Finalize direct-to-Neon uploads after the browser has PUT the bytes to private storage.
    if (action === "confirm_uploads") {
      if (me.status !== "active") return response({ error: "This registration can't upload right now." }, 409);
      const intentIds = Array.isArray(body.intent_ids) ? body.intent_ids.filter((x: unknown) => typeof x === "string").slice(0, settings.max_files_per_batch) : [];
      if (!intentIds.length) return response({ error: "No upload was ready to confirm." }, 400);
      const { data: intents, error: intentError } = await supabase
        .from("upload_intents").select("*")
        .eq("participant_id", me.id).in("id", intentIds);
      if (intentError || !intents || intents.length !== intentIds.length) {
        return response({ error: "One or more upload sessions expired. Please upload again." }, 409);
      }
      const now = Date.now();
      for (const intent of intents) {
        if (intent.consumed_at || new Date(intent.expires_at).getTime() <= now ||
            !["portrait", "staff_portrait", "gallery_photo", "gallery_video"].includes(intent.purpose)) {
          return response({ error: "An upload session expired or was already used. Please upload again." }, 409);
        }
        const intentBucket = storageBucket(intent.bucket);
        const { data: object, error: headError } = await supabase.storage.from(intentBucket).headObject(intent.storage_path);
        const sizeMismatch = Boolean(object && Number(object.sizeBytes) !== Number(intent.size_bytes));
        const typeMismatch = Boolean(object?.contentType &&
          object.contentType.toLowerCase() !== String(intent.mime_type).toLowerCase());
        if (headError || !object || sizeMismatch || typeMismatch) {
          console.error("Upload confirmation could not verify stored object:", {
            bucket: intentBucket,
            media_id: intent.media_id,
            reason: headError?.message || (!object ? "object_not_found" : sizeMismatch ? "size_mismatch" : "content_type_mismatch"),
            expected_bytes: Number(intent.size_bytes),
            actual_bytes: object ? Number(object.sizeBytes) : null,
            expected_mime: String(intent.mime_type),
            actual_mime: object?.contentType || null,
          });
          return response({ error: intent.file_name + ": the file did not finish uploading. Please try again." }, 409);
        }
      }

      const kind = intents[0].extra?.kind;
      if (intents.some((i: any) => i.extra?.kind !== kind)) return response({ error: "This upload batch is invalid." }, 400);
      if (kind === "portrait" && intents.length !== 1) return response({ error: "Upload one portrait at a time." }, 400);
      if (kind === "gallery" && (intents.length > settings.max_files_per_batch ||
          intents.some((i: any) => i.batch_id !== intents[0].batch_id))) {
        return response({ error: "This upload batch is invalid." }, 400);
      }
      if (!["portrait", "gallery"].includes(kind)) return response({ error: "Unknown upload mode." }, 400);

      const usage = await usageOf(supabase, me.id);
      if (kind === "portrait") {
        const { data: oldRows } = await supabase.from("media")
          .select("id, storage_path, size_bytes, bucket").eq("participant_id", me.id)
          .in("purpose", ["portrait", "staff_portrait"]);
        const old = oldRows || [];
        const freed = old.reduce((n: number, row: any) => n + Number(row.size_bytes || 0), 0);
        if (old.length) {
          const removeError = await removeStoredRows(supabase, old);
          if (removeError) return response({ error: "Could not replace the previous photo. Please try again." }, 500);
          await supabase.from("media").delete().eq("participant_id", me.id)
            .in("purpose", ["portrait", "staff_portrait"]);
        }
        const intent = intents[0];
        const { error: insertError } = await supabase.from("media").insert({
          id: intent.media_id, participant_id: me.id, storage_path: intent.storage_path,
          bucket: storageBucket(intent.bucket), media_type: "photo", purpose: intent.purpose,
          moderation_status: "pending", size_bytes: intent.size_bytes,
          mime_type: intent.mime_type, caption: intent.caption, campus: me.campus, cohort: me.cohort
        });
        if (insertError) {
          await supabase.storage.from(storageBucket(intent.bucket)).remove([intent.storage_path]);
          return response({ error: "Couldn't save your portrait. Please try again." }, 500);
        }
        await writeUsage(supabase, me.id, Math.max(0, usage.bytes_used - freed) + Number(intent.size_bytes),
          Math.max(0, usage.file_count - old.length) + 1);
      } else {
        const totalBytes = intents.reduce((n: number, i: any) => n + Number(i.size_bytes), 0);
        if (usage.bytes_used + totalBytes > settings.participant_quota_bytes) {
          return response({ error: "This batch would exceed your storage limit. Remove an older upload first." }, 413);
        }
        for (const intent of intents) {
          const { error: insertError } = await supabase.from("media").insert({
            id: intent.media_id, participant_id: me.id, storage_path: intent.storage_path,
            bucket: storageBucket(intent.bucket), media_type: intent.media_type, purpose: intent.purpose,
            moderation_status: "pending", size_bytes: intent.size_bytes, mime_type: intent.mime_type,
            caption: intent.caption, campus: me.campus, cohort: me.cohort, batch_id: intent.batch_id
          });
          if (insertError) {
            await supabase.from("media").delete().in("id", intents.map((i: any) => i.media_id));
            await removeStoredRows(supabase, intents.map((i: any) => ({ bucket: i.bucket, storage_path: i.storage_path })));
            return response({ error: "Couldn't save this upload batch. Please try again." }, 500);
          }
        }
        await writeUsage(supabase, me.id, usage.bytes_used + totalBytes, usage.file_count + intents.length);
      }
      await supabase.from("upload_intents").update({ consumed_at: new Date().toISOString() }).in("id", intentIds);
      return response({
        success: true, accepted: intents.length, batch_id: intents[0].batch_id || null,
        media_ids: intents.map((i: any) => i.media_id),
        message: "Received. Every file stays private until the team approves it."
      }, 201);
    }

    // Remove the current portrait.
    if (action === "remove") {
      const { data: existing, error: listError } = await supabase
        .from("media")
        .select("id, storage_path, size_bytes, bucket")
        .eq("participant_id", me.id)
        .in("purpose", ["portrait", "staff_portrait"]);
      if (listError) {
        console.error("Portrait lookup failed:", listError.message);
        return response({ error: "Couldn't look up your photo." }, 500);
      }
      const rows = existing || [];
      const paths = rows.map((r: { storage_path: string }) => r.storage_path);
      if (paths.length > 0) {
        const removeError = await removeStoredRows(supabase, rows);
        if (removeError) {
          console.error("Storage removal failed:", removeError.message);
          return response({ error: "Couldn't remove your photo. Please try again." }, 500);
        }
        await supabase.from("media").delete().eq("participant_id", me.id)
          .in("purpose", ["portrait", "staff_portrait"]);
      }
      const usage = await usageOf(supabase, me.id);
      const freed = rows.reduce((n: number, r: { size_bytes: number }) => n + Number(r.size_bytes || 0), 0);
      await writeUsage(supabase, me.id, Math.max(0, usage.bytes_used - freed), Math.max(0, usage.file_count - rows.length));
      return response({ success: true, removed: paths.length });
    }

    // List everything I have uploaded.
    if (action === "list_mine") {
      const { data, error } = await supabase
        .from("media")
        .select("id, purpose, media_type, moderation_status, caption, created_at, size_bytes, rejection_reason, batch_id, removed_at, storage_path, bucket")
        .eq("participant_id", me.id)
        .order("created_at", { ascending: false })
        .limit(200);
      if (error) {
        console.error("List mine failed:", error.message);
        return response({ error: "Couldn't load your uploads." }, 503);
      }
      // deno-lint-ignore no-explicit-any
      const rows = (data || []).filter((r: any) => !r.removed_at);
      const urlByBucketPath = await signStoredRows(supabase, rows, 900);
      const usage = await usageOf(supabase, me.id);
      return response({
        success: true,
        // deno-lint-ignore no-explicit-any
        items: rows.map((r: any) => ({
          media_id: r.id,
          purpose: r.purpose,
          media_type: r.media_type,
          moderation_status: r.moderation_status,
          caption: r.caption,
          created_at: r.created_at,
          size_bytes: Number(r.size_bytes || 0),
          rejection_reason: r.rejection_reason,
          batch_id: r.batch_id,
          media_url: urlByBucketPath.get(`${storageBucket(r.bucket)}::${r.storage_path || ""}`) || null,
        })),
        usage: {
          bytes_used: usage.bytes_used,
          file_count: usage.file_count,
          quota_bytes: settings.participant_quota_bytes,
        },
      });
    }

    // Remove one specific gallery upload of mine.
    if (action === "remove_media") {
      const mediaId = typeof body.media_id === "string" ? body.media_id : "";
      if (!mediaId) return response({ error: "Please choose an item to remove." }, 400);
      const { data: row } = await supabase
        .from("media")
        .select("id, storage_path, size_bytes, participant_id, bucket")
        .eq("id", mediaId)
        .maybeSingle();
      if (!row || row.participant_id !== me.id) {
        return response({ error: "That upload isn't yours." }, 403);
      }
      const { error: storageError } = await supabase.storage.from(storageBucket(row.bucket)).remove([row.storage_path]);
      if (storageError) console.error("Storage removal failed:", storageError.message);
      const { error: deleteError } = await supabase.from("media").delete().eq("id", mediaId);
      if (deleteError) {
        console.error("Media delete failed:", deleteError.message);
        return response({ error: "Couldn't remove that item." }, 500);
      }
      const usage = await usageOf(supabase, me.id);
      await writeUsage(
        supabase,
        me.id,
        Math.max(0, usage.bytes_used - Number(row.size_bytes || 0)),
        Math.max(0, usage.file_count - 1),
      );
      return response({ success: true });
    }

    return response({ error: "Unknown action." }, 400);
  }

  /* ================= MULTIPART UPLOAD ================= */
  const ipHash = await sha256Hex(clientIp(request));
  const { data: allowed, error: rateError } = await supabase.rpc("allow_action_attempt", {
    p_rate_key: `upload:${ipHash}`,
    p_max: 200,
  });
  if (rateError) {
    console.error("Rate-limit check failed:", rateError.message);
    return response({ error: "Uploads are temporarily unavailable." }, 503);
  }
  if (allowed !== true) {
    return response({ error: "Too many uploads. Please try again later." }, 429);
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return response({ error: "Invalid upload form." }, 400);
  }

  const me = await findParticipant(supabase, form.get("participant_code"), form.get("manage_token"));
  if (!me) return response({ error: "We couldn't verify your participant code and token." }, 401);
  if (me.status === "deleted") return response({ error: "This registration has been deleted." }, 410);
  if (me.status === "deletion_requested") {
    return response({ error: "A deletion request is in progress for this registration." }, 409);
  }

  const mode = String(form.get("action") || "portrait");
  const captionRaw = form.get("caption");
  const caption = typeof captionRaw === "string" && captionRaw.trim()
    ? captionRaw.trim().slice(0, 200)
    : null;

  /* ---------- Portrait: one current photo per person ---------- */
  if (mode === "portrait") {
    const photo = form.get("photo");
    if (!(photo instanceof File)) return response({ error: "Please attach a photo file." }, 400);
    if (!settings.allowed_photo_types.includes(photo.type) || !photoExt[photo.type]) {
      return response({ error: "Please choose a JPG, PNG, or WebP image." }, 400);
    }
    if (photo.size === 0 || photo.size > settings.max_photo_bytes) {
      return response({ error: `Please choose an image smaller than ${mb(settings.max_photo_bytes)}.` }, 400);
    }

    const usage = await usageOf(supabase, me.id);
    if (usage.bytes_used + photo.size > settings.participant_quota_bytes) {
      return response({ error: "You've reached your storage limit. Remove an older upload first." }, 413);
    }

    const { data: existing } = await supabase
      .from("media")
      .select("id, storage_path, size_bytes, bucket")
      .eq("participant_id", me.id)
      .in("purpose", ["portrait", "staff_portrait"]);
    const oldRows = existing || [];
    if (oldRows.length > 0) {
      const removeError = await removeStoredRows(supabase, oldRows);
      if (removeError) return response({ error: "Could not replace the previous photo. Please try again." }, 500);
      await supabase.from("media").delete().eq("participant_id", me.id)
        .in("purpose", ["portrait", "staff_portrait"]);
    }
    const freed = oldRows.reduce((n: number, r: { size_bytes: number }) => n + Number(r.size_bytes || 0), 0);

    const mediaId = crypto.randomUUID();
    const storagePath = `portraits/${me.id}/${mediaId}.${photoExt[photo.type]}`;
    const bytes = new Uint8Array(await photo.arrayBuffer());

    const { error: uploadError } = await supabase.storage
      .from(BUCKET)
      .upload(storagePath, bytes, { contentType: photo.type, upsert: false });
    if (uploadError) {
      console.error("Storage upload failed:", uploadError.message);
      return response({ error: "Couldn't store your photo. Please try again." }, 500);
    }

    const purpose = me.participant_type === "Student" ? "portrait" : "staff_portrait";
    const { error: insertError } = await supabase.from("media").insert({
      participant_id: me.id,
      storage_path: storagePath,
      bucket: BUCKET,
      media_type: "photo",
      purpose,
      moderation_status: "pending",
      size_bytes: photo.size,
      mime_type: photo.type,
      caption,
    });
    if (insertError) {
      console.error("Media insert failed:", insertError.message);
      await supabase.storage.from(BUCKET).remove([storagePath]);
      return response({ error: "Couldn't save your photo. Please try again." }, 500);
    }

    await writeUsage(
      supabase,
      me.id,
      Math.max(0, usage.bytes_used - freed) + photo.size,
      Math.max(0, usage.file_count - oldRows.length) + 1,
    );

    return response({
      success: true,
      media_id: mediaId,
      moderation_status: "pending",
      message: "Photo received. It will appear publicly only after review.",
    }, 201);
  }

  /* ---------- Gallery batch: up to N files, photos or videos ---------- */
  if (mode === "gallery") {
    const files = form.getAll("files").filter((f): f is File => f instanceof File);
    if (files.length === 0) return response({ error: "Please attach at least one file." }, 400);
    if (files.length > settings.max_files_per_batch) {
      return response({ error: `You can send up to ${settings.max_files_per_batch} files at a time.` }, 400);
    }

    const usage = await usageOf(supabase, me.id);
    const total = files.reduce((n, f) => n + f.size, 0);
    if (usage.bytes_used + total > settings.participant_quota_bytes) {
      return response({
        error: `This batch would pass your storage limit of ${mb(settings.participant_quota_bytes)}. Remove an older upload or send fewer files.`,
      }, 413);
    }

    for (const file of files) {
      const isVideo = settings.allowed_video_types.includes(file.type);
      const isPhoto = settings.allowed_photo_types.includes(file.type);
      if (!isVideo && !isPhoto) {
        return response({ error: `${file.name}: unsupported file type.` }, 400);
      }
      if (file.size === 0) {
        return response({ error: `${file.name}: that file is empty.` }, 400);
      }
      if (isPhoto && file.size > settings.max_photo_bytes) {
        return response({ error: `${file.name}: photos must be under ${mb(settings.max_photo_bytes)}.` }, 400);
      }
      if (isVideo && file.size > settings.max_video_bytes) {
        return response({ error: `${file.name}: videos must be under ${mb(settings.max_video_bytes)}.` }, 400);
      }
    }

    const batchId = crypto.randomUUID();
    const uploadedPaths: string[] = [];
    const results: Array<Record<string, unknown>> = [];
    let storedBytes = 0;
    let storedCount = 0;

    for (const file of files) {
      const isVideo = settings.allowed_video_types.includes(file.type);
      const ext = isVideo ? videoExt[file.type] : photoExt[file.type];
      if (!ext) {
        results.push({ name: file.name, ok: false, error: "Unsupported file type." });
        continue;
      }
      const mediaId = crypto.randomUUID();
      const folder = isVideo ? "gallery-videos" : "gallery-photos";
      const storagePath = `${folder}/${me.id}/${mediaId}.${ext}`;
      const bytes = new Uint8Array(await file.arrayBuffer());

      const { error: uploadError } = await supabase.storage
        .from(BUCKET)
        .upload(storagePath, bytes, { contentType: file.type, upsert: false });
      if (uploadError) {
        console.error("Batch storage upload failed:", uploadError.message);
        results.push({ name: file.name, ok: false, error: "Couldn't store this file." });
        continue;
      }
      uploadedPaths.push(storagePath);

      const { error: insertError } = await supabase.from("media").insert({
        participant_id: me.id,
        storage_path: storagePath,
        bucket: BUCKET,
        media_type: isVideo ? "video" : "photo",
        purpose: isVideo ? "gallery_video" : "gallery_photo",
        moderation_status: "pending",
        size_bytes: file.size,
        mime_type: file.type,
        batch_id: batchId,
        caption,
        campus: me.campus,
        cohort: me.cohort,
      });
      if (insertError) {
        console.error("Batch media insert failed:", insertError.message);
        await supabase.storage.from(BUCKET).remove([storagePath]);
        uploadedPaths.pop();
        results.push({ name: file.name, ok: false, error: "Couldn't save this file." });
        continue;
      }

      storedBytes += file.size;
      storedCount += 1;
      results.push({
        name: file.name,
        ok: true,
        media_id: mediaId,
        media_type: isVideo ? "video" : "photo",
        moderation_status: "pending",
      });
    }

    if (storedCount === 0) {
      if (uploadedPaths.length > 0) await supabase.storage.from(BUCKET).remove(uploadedPaths);
      return response({ error: "None of those files could be saved.", results }, 500);
    }

    await writeUsage(supabase, me.id, usage.bytes_used + storedBytes, usage.file_count + storedCount);

    return response({
      success: true,
      batch_id: batchId,
      accepted: storedCount,
      results,
      usage: {
        bytes_used: usage.bytes_used + storedBytes,
        file_count: usage.file_count + storedCount,
        quota_bytes: settings.participant_quota_bytes,
      },
      message: "Received. Every file stays private until the team approves it.",
    }, 201);
  }

  return response({ error: "Unknown upload mode." }, 400);
}

import { Readable } from "node:stream";

export const config = { api: { bodyParser: false } };

export default async function apiHandler(req: any, res: any) {
  try {
    const headers = new Headers();
    for (const [key, raw] of Object.entries(req.headers || {})) {
      if (raw === undefined) continue;
      headers.set(key, Array.isArray(raw) ? raw.join(", ") : String(raw));
    }
    const init: RequestInit & { duplex?: "half" } = { method: req.method || "POST", headers };
    if (req.method !== "GET" && req.method !== "HEAD") {
      init.body = Readable.toWeb(req) as unknown as BodyInit;
      init.duplex = "half";
    }
    const request = new Request(new URL(req.url || "/", "https://" + (req.headers.host || "localhost")), init);
    const responseValue = await handle(request);
    res.statusCode = responseValue.status;
    responseValue.headers.forEach((value, key) => res.setHeader(key, value));
    res.end(Buffer.from(await responseValue.arrayBuffer()));
  } catch (error) {
    console.error("[UNVI API] " + "upload-photo" + " failed:", error);
    res.statusCode = 500;
    res.setHeader("content-type", "application/json; charset=utf-8");
    res.end(JSON.stringify({ error: "The server is temporarily unavailable. Please try again." }));
  }
}
