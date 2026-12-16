import { createClient } from "./_lib/supabase-compat.js";
import { createVercelRequest, sendVercelResponse, sendVercelError } from "./_lib/vercel-request.js";
import { findParticipantByTokenHash } from "./_lib/participant-auth.js";
import { wouldExceedQuota } from "./_lib/upload-limits.js";
import { cleanupExpiredUploadIntents, cleanupUploadedIntents } from "./_lib/upload-cleanup.js";
import {
  canPublishParticipantPortrait,
  canUploadParticipantGallery,
} from "./_lib/participant-consent.js";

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
  return await findParticipantByTokenHash(supabase, code, hash);
}

// Publication is automatic only when the participant has opted into the exact
// destination used by the public gallery. Missing consent keeps the object private.
function autoApproveForConsent(purpose: string, participant: any): boolean {
  if (purpose === "portrait" || purpose === "staff_portrait") {
    return canPublishParticipantPortrait(participant);
  }
  if (purpose === "gallery_photo" || purpose === "gallery_video") {
    return canUploadParticipantGallery(participant);
  }
  return false;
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
    max_files_per_batch: Math.min(5, Math.max(1, Number(data.max_files_per_batch) || defaultSettings.max_files_per_batch)),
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
  const { data, error } = await supabase
    .from("storage_usage")
    .select("bytes_used, file_count")
    .eq("participant_id", participantId)
    .maybeSingle();
  if (error) {
    console.error("Storage usage lookup failed:", error.message);
    throw new Error("We couldn't check your storage allowance. Please try again.");
  }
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

export async function handle(request: Request) {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return response({ error: "Method not allowed." }, 405);

  const supabase = createClient();

  const settings = await loadSettings(supabase);
  const contentType = request.headers.get("content-type") || "";
  if (!contentType.includes("application/json")) {
    return response({ error: "This endpoint accepts JSON actions only. File bytes must use the signed upload flow." }, 415);
  }

  /* ================= JSON ACTIONS ================= */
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
    const expiredCleanupErrors = await cleanupExpiredUploadIntents(supabase, BUCKET);
    if (expiredCleanupErrors.length) console.error("Expired upload cleanup deferred:", expiredCleanupErrors);
    if (me.status === "deleted") {
      if (action === "confirm_uploads") {
        const { data: pendingIntents, error: pendingError } = await supabase.from("upload_intents")
          .select("*").eq("participant_id", me.id).is("consumed_at", null);
        if (pendingError) console.error("Deleted participant upload-intent lookup failed:", pendingError.message);
        else {
          const cleanupErrors = await cleanupUploadedIntents(supabase, pendingIntents, BUCKET);
          if (cleanupErrors.length) console.error("Deleted participant upload cleanup failed:", cleanupErrors);
        }
      }
      return response({ error: "This registration has been deleted." }, 410);
    }

    // Finalize direct-to-Neon uploads after the browser has PUT the bytes to private storage.
    if (action === "confirm_uploads") {
      if (me.status !== "active") {
        const intentIds = Array.isArray(body.intent_ids) ? body.intent_ids.filter((x: unknown) => typeof x === "string").slice(0, settings.max_files_per_batch) : [];
        if (intentIds.length) {
          const { data: pendingIntents, error: pendingError } = await supabase.from("upload_intents").select("*")
            .eq("participant_id", me.id).in("id", intentIds);
          if (pendingError) console.error("Inactive participant upload-intent lookup failed:", pendingError.message);
          else {
            const cleanupErrors = await cleanupUploadedIntents(supabase, pendingIntents, BUCKET);
            if (cleanupErrors.length) console.error("Inactive participant upload cleanup failed:", cleanupErrors);
          }
        }
        return response({ error: "This registration can't upload right now." }, 409);
      }
      const intentIds = Array.isArray(body.intent_ids) ? body.intent_ids.filter((x: unknown) => typeof x === "string").slice(0, settings.max_files_per_batch) : [];
      if (!intentIds.length) return response({ error: "No upload was ready to confirm." }, 400);
      const { data: intents, error: intentError } = await supabase
        .from("upload_intents").select("*")
        .eq("participant_id", me.id).in("id", intentIds);
      if (intentError) {
        console.error("Upload intent lookup failed:", intentError.message);
        return response({ error: "Upload sessions are temporarily unavailable. Please try again." }, 503);
      }
      if (!intents || intents.length !== intentIds.length) {
        if (intents?.length) {
          const cleanupErrors = await cleanupUploadedIntents(supabase, intents, BUCKET);
          if (cleanupErrors.length) console.error("Partial upload intent cleanup failed:", cleanupErrors);
        }
        return response({ error: "One or more upload sessions expired. Please upload again." }, 409);
      }
      const now = Date.now();
      for (const intent of intents) {
        if (intent.consumed_at) {
          const cleanupErrors = await cleanupUploadedIntents(supabase, intents, BUCKET);
          if (cleanupErrors.length) console.error("Other upload cleanup after consumed intent failed:", cleanupErrors);
          return response({ error: "An upload session was already used. Please refresh My Memories and try again." }, 409);
        }
        if (new Date(intent.expires_at).getTime() <= now ||
            !["portrait", "staff_portrait", "gallery_photo", "gallery_video"].includes(intent.purpose)) {
          const cleanupErrors = await cleanupUploadedIntents(supabase, intents, BUCKET);
          if (cleanupErrors.length) console.error("Expired upload cleanup failed:", cleanupErrors);
          return response({ error: "An upload session expired. Please upload again." }, 409);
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
          const cleanupErrors = await cleanupUploadedIntents(supabase, intents, BUCKET);
          if (cleanupErrors.length) console.error("Incomplete upload cleanup failed:", cleanupErrors);
          return response({ error: intent.file_name + ": the file did not finish uploading. Please try again." }, 409);
        }
      }

      const kind = intents[0].extra?.kind;
      const autoApproved = intents.every((intent: any) => autoApproveForConsent(intent.purpose, me));
      const moderationStatus = autoApproved ? "approved" : "pending";
      const reviewedAt = autoApproved ? new Date().toISOString() : null;
      if (intents.some((i: any) => i.extra?.kind !== kind)) {
        await cleanupUploadedIntents(supabase, intents, BUCKET);
        return response({ error: "This upload batch is invalid." }, 400);
      }
      if (kind === "portrait" && intents.length !== 1) {
        await cleanupUploadedIntents(supabase, intents, BUCKET);
        return response({ error: "Upload one portrait at a time." }, 400);
      }
      if (kind === "gallery" && (intents.length > settings.max_files_per_batch ||
          intents.some((i: any) => i.batch_id !== intents[0].batch_id))) {
        await cleanupUploadedIntents(supabase, intents, BUCKET);
        return response({ error: "This upload batch is invalid." }, 400);
      }
      if (!["portrait", "gallery"].includes(kind)) {
        await cleanupUploadedIntents(supabase, intents, BUCKET);
        return response({ error: "Unknown upload mode." }, 400);
      }

      let usage;
      try {
        usage = await usageOf(supabase, me.id);
      } catch (error) {
        const cleanupErrors = await cleanupUploadedIntents(supabase, intents, BUCKET);
        if (cleanupErrors.length) console.error("Upload cleanup after quota lookup failure failed:", cleanupErrors);
        console.error("Participant storage quota lookup failed:", error);
        return response({ error: "We couldn't check your storage allowance. Please try again." }, 503);
      }
      const totalIncomingBytes = intents.reduce((n: number, intent: any) => n + Number(intent.size_bytes || 0), 0);
      if (kind === "gallery" && wouldExceedQuota(
        usage.bytes_used, totalIncomingBytes, settings.participant_quota_bytes,
      )) {
        const cleanupErrors = await cleanupUploadedIntents(supabase, intents, BUCKET);
        if (cleanupErrors.length) console.error("Rejected upload cleanup failed:", cleanupErrors);
        return response({ error: "This batch would exceed your 1 GB storage allowance. Remove older uploads first." }, 413);
      }
      if (kind === "portrait") {
        const { data: oldRows, error: oldError } = await supabase.from("media")
          .select("id, storage_path, size_bytes, bucket").eq("participant_id", me.id)
          .in("purpose", ["portrait", "staff_portrait"]);
        if (oldError) {
          const cleanupErrors = await cleanupUploadedIntents(supabase, intents, BUCKET);
          if (cleanupErrors.length) console.error("Portrait upload cleanup after old-photo lookup failure failed:", cleanupErrors);
          return response({ error: "We couldn't check your current portrait storage. Please try again." }, 503);
        }
        const old = oldRows || [];
        const freed = old.reduce((n: number, row: any) => n + Number(row.size_bytes || 0), 0);
        if (wouldExceedQuota(usage.bytes_used, totalIncomingBytes, settings.participant_quota_bytes, freed)) {
          const cleanupErrors = await cleanupUploadedIntents(supabase, intents, BUCKET);
          if (cleanupErrors.length) console.error("Portrait upload cleanup after quota rejection failed:", cleanupErrors);
          return response({ error: "This portrait would exceed your 1 GB storage allowance." }, 413);
        }

        // Save the replacement before removing the old portrait. A failed new
        // insert must never destroy the member's last working profile image.
        const intent = intents[0];
        const { error: insertError } = await supabase.from("media").insert({
          id: intent.media_id, participant_id: me.id, storage_path: intent.storage_path,
          bucket: storageBucket(intent.bucket), media_type: intent.media_type === "video" ? "video" : "photo", purpose: intent.purpose,
          moderation_status: moderationStatus, reviewed_at: reviewedAt, size_bytes: intent.size_bytes,
          mime_type: intent.mime_type, caption: intent.caption, campus: me.campus, cohort: me.cohort
        });
        if (insertError) {
          const cleanupErrors = await cleanupUploadedIntents(supabase, intents, BUCKET);
          if (cleanupErrors.length) console.error("Portrait upload cleanup after insert failure failed:", cleanupErrors);
          return response({ error: "Couldn't save your portrait. Please try again." }, 500);
        }

        if (old.length) {
          const { error: oldDeleteError } = await supabase.from("media").delete().eq("participant_id", me.id)
            .in("purpose", ["portrait", "staff_portrait"]);
          if (oldDeleteError) {
            await supabase.from("media").delete().eq("id", intent.media_id);
            const cleanupErrors = await cleanupUploadedIntents(supabase, intents, BUCKET);
            if (cleanupErrors.length) console.error("Portrait replacement rollback failed:", cleanupErrors);
            console.error("Previous portrait rows were not removed:", oldDeleteError.message);
            return response({ error: "Couldn't finish replacing your portrait. Your previous photo is still saved." }, 500);
          }
          const oldStorageError = await removeStoredRows(supabase, old);
          if (oldStorageError) {
            // The new portrait is active and the old media rows are gone. Log
            // any private orphan for later cleanup rather than undoing success.
            console.error("Old portrait object cleanup failed:", oldStorageError.message);
          }
        }
        await writeUsage(supabase, me.id, Math.max(0, usage.bytes_used - freed) + Number(intent.size_bytes),
          Math.max(0, usage.file_count - old.length) + 1);
      } else {
        const totalBytes = intents.reduce((n: number, i: any) => n + Number(i.size_bytes), 0);
        for (const intent of intents) {
          const { error: insertError } = await supabase.from("media").insert({
            id: intent.media_id, participant_id: me.id, storage_path: intent.storage_path,
            bucket: storageBucket(intent.bucket), media_type: intent.media_type, purpose: intent.purpose,
            moderation_status: moderationStatus, reviewed_at: reviewedAt, size_bytes: intent.size_bytes, mime_type: intent.mime_type,
            caption: intent.caption, campus: me.campus, cohort: me.cohort, batch_id: intent.batch_id
          });
          if (insertError) {
            await supabase.from("media").delete().in("id", intents.map((i: any) => i.media_id));
            const cleanupErrors = await cleanupUploadedIntents(supabase, intents, BUCKET);
            if (cleanupErrors.length) console.error("Gallery batch rollback cleanup failed:", cleanupErrors);
            return response({ error: "Couldn't save this upload batch. Please try again." }, 500);
          }
        }
        await writeUsage(supabase, me.id, usage.bytes_used + totalBytes, usage.file_count + intents.length);
      }
      await supabase.from("upload_intents").update({ consumed_at: new Date().toISOString() }).in("id", intentIds);
      return response({
        success: true, accepted: intents.length, batch_id: intents[0].batch_id || null,
        media_ids: intents.map((i: any) => i.media_id),
        message: autoApproved
          ? "Uploaded and published automatically wherever your sharing permissions allow."
          : "Saved privately. Turn on the matching gallery permission in My Memories to share it publicly."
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

export const config = { api: { bodyParser: false } };

export default async function apiHandler(req: any, res: any) {
  try {
    const request = await createVercelRequest(req);
    const responseValue = await handle(request);
    await sendVercelResponse(res, responseValue);
  } catch (error) {
    sendVercelError(res, "upload-photo", error, "The server is temporarily unavailable. Please try again.");
  }
}
