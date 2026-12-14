import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const BUCKET = "memory-media";
const CODE_RE = /^SAWA-([A-HJ-NP-Z2-9]{6}|[0-9]{6,})$/;
const TOKEN_RE = /^sawa_mt_[A-Za-z0-9_-]{32}$/;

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

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return response({ error: "Method not allowed." }, 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) {
    return response({ error: "Server configuration is incomplete." }, 500);
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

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

    // Remove the current portrait.
    if (action === "remove") {
      const { data: existing, error: listError } = await supabase
        .from("media")
        .select("id, storage_path, size_bytes")
        .eq("participant_id", me.id)
        .in("purpose", ["portrait", "staff_portrait"]);
      if (listError) {
        console.error("Portrait lookup failed:", listError.message);
        return response({ error: "Couldn't look up your photo." }, 500);
      }
      const rows = existing || [];
      const paths = rows.map((r: { storage_path: string }) => r.storage_path);
      if (paths.length > 0) {
        const { error: removeError } = await supabase.storage.from(BUCKET).remove(paths);
        if (removeError) {
          console.error("Storage removal failed:", removeError.message);
          return response({ error: "Couldn't remove your photo. Please try again." }, 500);
        }
        const { error: deleteError } = await supabase.from("media").delete().eq("participant_id", me.id)
          .in("purpose", ["portrait", "staff_portrait"]);
        if (deleteError) {
          console.error("Portrait record delete failed:", deleteError.message);
          return response({ error: "Your photo file was removed, but its record couldn't be cleared. Please retry so we can finish the cleanup." }, 500);
        }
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
        .select("id, purpose, media_type, moderation_status, caption, created_at, size_bytes, rejection_reason, batch_id, removed_at")
        .eq("participant_id", me.id)
        .in("purpose", ["gallery_photo", "gallery_video"])
        .order("created_at", { ascending: false })
        .limit(200);
      if (error) {
        console.error("List mine failed:", error.message);
        return response({ error: "Couldn't load your uploads." }, 503);
      }
      // deno-lint-ignore no-explicit-any
      const rows = (data || []).filter((r: any) => !r.removed_at);
      const paths: string[] = [];
      const { data: pathRows } = await supabase
        .from("media")
        .select("id, storage_path")
        .eq("participant_id", me.id)
        .in("purpose", ["gallery_photo", "gallery_video"])
        .is("removed_at", null);
      const pathById = new Map<string, string>(
        // deno-lint-ignore no-explicit-any
        (pathRows || []).map((r: any) => [r.id, r.storage_path]),
      );
      for (const r of rows) {
        const p = pathById.get(r.id);
        if (p) paths.push(p);
      }
      const { data: signed } = await supabase.storage.from(BUCKET).createSignedUrls(paths, 900);
      const urlByPath = new Map<string, string>(
        // deno-lint-ignore no-explicit-any
        (signed || []).map((s: any) => [s.path, s.signedUrl]),
      );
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
          media_url: urlByPath.get(pathById.get(r.id) || "") || null,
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
        .select("id, storage_path, size_bytes, participant_id, purpose")
        .eq("id", mediaId)
        .maybeSingle();
      if (!row || row.participant_id !== me.id) {
        return response({ error: "That upload isn't yours." }, 403);
      }
      if (!["gallery_photo", "gallery_video"].includes(row.purpose)) {
        return response({ error: "Only personal gallery uploads can be removed here." }, 400);
      }
      const { error: storageError } = await supabase.storage.from(BUCKET).remove([row.storage_path]);
      if (storageError) {
        console.error("Storage removal failed:", storageError.message);
        return response({ error: "Couldn't remove that file from storage. Nothing was marked as deleted; please try again." }, 500);
      }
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
    const { data: existing, error: existingError } = await supabase
      .from("media")
      .select("id, storage_path, size_bytes")
      .eq("participant_id", me.id)
      .in("purpose", ["portrait", "staff_portrait"]);
    if (existingError) {
      console.error("Existing portrait lookup failed:", existingError.message);
      return response({ error: "Couldn't check your current photo. Please try again." }, 503);
    }

    const oldRows = existing || [];
    if (oldRows.length > 1) {
      console.error("Multiple current portrait rows found for participant:", me.id);
      return response({ error: "More than one portrait is linked to this record. Please contact the fest team before replacing it." }, 409);
    }
    const previous = oldRows[0] || null;
    const freedBytes = Number(previous?.size_bytes || 0);
    const bytesAfterReplacement = Math.max(0, usage.bytes_used - freedBytes);
    if (bytesAfterReplacement + photo.size > settings.participant_quota_bytes) {
      return response({ error: "You've reached your storage limit. Remove an older upload first." }, 413);
    }

    const mediaId = previous?.id || crypto.randomUUID();
    const purpose = me.participant_type === "Student" ? "portrait" : "staff_portrait";
    const storagePath = `portraits/${me.id}/${crypto.randomUUID()}.${photoExt[photo.type]}`;
    const bytes = new Uint8Array(await photo.arrayBuffer());

    // Store the new object first. The currently approved portrait remains in
    // place if this upload or the following database write fails.
    const { error: uploadError } = await supabase.storage
      .from(BUCKET)
      .upload(storagePath, bytes, { contentType: photo.type, upsert: false });
    if (uploadError) {
      console.error("Storage upload failed:", uploadError.message);
      return response({ error: "Couldn't store your photo. Your previous photo is still safe; please try again." }, 500);
    }

    const portraitRecord = {
      storage_path: storagePath,
      bucket: BUCKET,
      media_type: "photo",
      purpose,
      moderation_status: "pending",
      size_bytes: photo.size,
      mime_type: photo.type,
      caption,
      campus: me.campus,
      cohort: me.cohort,
      created_at: new Date().toISOString(),
      reviewed_by: null,
      reviewed_at: null,
      rejection_reason: null,
      removed_at: null,
      removed_by: null,
      removal_reason: null,
    };

    const saveResult = previous
      ? await supabase.from("media").update(portraitRecord)
        .eq("id", previous.id).eq("participant_id", me.id)
      : await supabase.from("media").insert({
        ...portraitRecord,
        participant_id: me.id,
      });

    if (saveResult.error) {
      console.error("Portrait record save failed:", saveResult.error.message);
      const { error: cleanupError } = await supabase.storage.from(BUCKET).remove([storagePath]);
      if (cleanupError) console.error("New portrait rollback failed:", cleanupError.message);
      return response({ error: "Couldn't save your photo. Your previous photo is still safe; please try again." }, 500);
    }

    // The database now points to the new object. If cleanup of the old object
    // fails, keep it counted against storage rather than silently undercounting.
    let previousObjectRemains = false;
    if (previous?.storage_path && previous.storage_path !== storagePath) {
      const { error: oldStorageError } = await supabase.storage.from(BUCKET).remove([previous.storage_path]);
      if (oldStorageError) {
        previousObjectRemains = true;
        console.error("Previous portrait cleanup failed after replacement:", oldStorageError.message);
      }
    }

    const storedBytes = bytesAfterReplacement + photo.size + (previousObjectRemains ? freedBytes : 0);
    const storedCount = previousObjectRemains
      ? usage.file_count + 1
      : Math.max(0, usage.file_count - (previous ? 1 : 0)) + 1;
    await writeUsage(supabase, me.id, storedBytes, storedCount);

    return response({
      success: true,
      media_id: mediaId,
      moderation_status: "pending",
      message: previous
        ? "Your new photo is saved and waiting for review."
        : "Photo received. It will appear publicly only after review.",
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
});
