import { createClient } from "./_lib/supabase-compat.js";
import { randomUUID, createHash } from "node:crypto";

const BUCKET = process.env.NEON_STORAGE_BUCKET || "memory-media";
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const photoExt = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
const videoExt = { "video/mp4": "mp4", "video/webm": "webm", "video/quicktime": "mov" };

function response(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}
function ipOf(request) {
  return (request.headers.get("x-forwarded-for") || request.headers.get("cf-connecting-ip") || "unknown").split(",")[0].trim();
}
function hash(value) {
  return createHash("sha256").update(value).digest("hex");
}
function clean(value, max) {
  if (typeof value !== "string") return "";
  return value.trim().replace(/[<>]/g, "").slice(0, max);
}
async function allow(db, request, action) {
  const { data, error } = await db.rpc("allow_action_attempt", {
    p_rate_key: action + ":" + hash(ipOf(request)),
    p_max: 120,
  });
  return !error && data === true;
}
async function settings(db) {
  const { data } = await db.from("upload_settings").select("*").eq("id", 1).maybeSingle();
  return {
    maxPhoto: Number(data?.max_photo_bytes || 52428800),
    maxVideo: Number(data?.max_video_bytes || 209715200),
    maxFiles: Math.min(10, Math.max(1, Number(data?.max_files_per_batch || 10))),
    photos: Array.isArray(data?.allowed_photo_types) ? data.allowed_photo_types : Object.keys(photoExt),
    videos: Array.isArray(data?.allowed_video_types) ? data.allowed_video_types : Object.keys(videoExt),
  };
}

async function handle(request) {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return response({ error: "Method not allowed." }, 405);

  const db = createClient();
  let body;
  try { body = await request.json(); } catch { return response({ error: "Invalid upload request." }, 400); }
  const action = String(body.action || "");
  if (!["prepare", "confirm"].includes(action)) return response({ error: "Unknown upload action." }, 400);
  if (action === "prepare" && body.consent_to_publish !== true) {
    return response({ error: "Please confirm that you have permission to share these files in the public UNVI gallery." }, 400);
  }
  if (!(await allow(db, request, "community-upload-" + action))) {
    return response({ error: "Too many upload requests from this connection. Please try again shortly." }, 429);
  }

  const limits = await settings(db);
  if (action === "prepare") {
    const files = Array.isArray(body.files) ? body.files : [];
    if (!files.length || files.length > limits.maxFiles) {
      return response({ error: "Choose between 1 and " + limits.maxFiles + " files per batch. You can send as many batches as you need." }, 400);
    }
    const caption = clean(body.caption, 200);
    const uploaderName = clean(body.name, 60);
    const batchId = randomUUID();
    const uploads = [];

    for (const file of files) {
      const type = String(file?.type || "");
      const size = Number(file?.size || 0);
      const name = clean(String(file?.name || "upload"), 180) || "upload";
      const isVideo = Boolean(videoExt[type]);
      const ext = photoExt[type] || videoExt[type];
      if (!ext || size <= 0 || !(limits.photos.includes(type) || limits.videos.includes(type))) {
        return response({ error: name + ": choose a JPG, PNG, WebP, MP4, WebM or MOV file." }, 400);
      }
      const max = isVideo ? limits.maxVideo : limits.maxPhoto;
      if (size > max) {
        return response({ error: name + ": maximum size is " + Math.round(max / 1048576) + " MB." }, 413);
      }

      const mediaId = randomUUID();
      const path = "community/" + batchId + "/" + mediaId + "." + ext;
      const intent = {
        id: randomUUID(),
        media_id: mediaId,
        participant_id: null,
        purpose: isVideo ? "gallery_video" : "gallery_photo",
        media_type: isVideo ? "video" : "photo",
        storage_path: path,
        bucket: BUCKET,
        file_name: name,
        size_bytes: size,
        mime_type: type,
        caption: caption || null,
        batch_id: batchId,
        extra: { kind: "community_guest", uploader_name: uploaderName, consent_to_publish: true },
      };
      const saved = await db.from("upload_intents").insert(intent).select("id").single();
      if (saved.error || !saved.data) {
        console.error("Community upload intent failed:", saved.error?.message);
        return response({ error: "Couldn't prepare your upload. Please try again." }, 500);
      }
      const signed = await db.storage.from(BUCKET).createSignedUploadUrl(path, type, 600);
      if (signed.error || !signed.data?.signedURL) {
        console.error("Community signed upload URL failed:", signed.error?.message);
        return response({ error: "Couldn't create a secure upload link." }, 503);
      }
      uploads.push({
        intent_id: intent.id,
        media_id: mediaId,
        upload_url: signed.data.signedURL,
        method: "PUT",
        headers: { "Content-Type": type },
        file_name: name,
      });
    }
    return response({ success: true, batch_id: batchId, uploads, expires_in_seconds: 600 }, 201);
  }

  const ids = Array.isArray(body.intent_ids)
    ? body.intent_ids.filter((value) => typeof value === "string").slice(0, limits.maxFiles)
    : [];
  if (!ids.length) return response({ error: "No uploads were ready to confirm." }, 400);
  const { data: intents, error } = await db.from("upload_intents").select("*")
    .is("participant_id", null).in("id", ids);
  if (error || !intents || intents.length !== ids.length) {
    return response({ error: "An upload session expired. Please select the files again." }, 409);
  }

  const now = Date.now();
  for (const intent of intents) {
    if (intent.consumed_at || new Date(intent.expires_at).getTime() <= now ||
        intent.extra?.kind !== "community_guest" || intent.extra?.consent_to_publish !== true ||
        !["gallery_photo", "gallery_video"].includes(intent.purpose)) {
      return response({ error: "An upload session expired or was already used. Please select the files again." }, 409);
    }
    const { data: object, error: headError } = await db.storage.from(intent.bucket || BUCKET).headObject(intent.storage_path);
    if (headError || !object || Number(object.sizeBytes) !== Number(intent.size_bytes) ||
        (object.contentType && object.contentType.toLowerCase() !== String(intent.mime_type).toLowerCase())) {
      return response({ error: (intent.file_name || "A file") + " did not finish uploading. Please try again." }, 409);
    }
  }

  const rows = intents.map((intent) => ({
    id: intent.media_id,
    participant_id: null,
    storage_path: intent.storage_path,
    bucket: intent.bucket || BUCKET,
    media_type: intent.media_type,
    purpose: intent.purpose,
    moderation_status: "pending",
    size_bytes: intent.size_bytes,
    mime_type: intent.mime_type,
    caption: intent.caption,
    batch_id: intent.batch_id,
    photo_credits: [{
      name: intent.extra?.uploader_name || null,
      source: "community_guest",
      consent_to_publish: intent.extra?.consent_to_publish === true,
    }],
  }));
  const inserted = await db.from("media").insert(rows);
  if (inserted.error) {
    console.error("Community media insert failed:", inserted.error.message);
    await Promise.all(intents.map((intent) => db.storage.from(intent.bucket || BUCKET).remove([intent.storage_path])));
    return response({ error: "Couldn't save these memories. Please try again." }, 500);
  }
  await db.from("upload_intents").update({ consumed_at: new Date().toISOString() }).in("id", ids);
  return response({
    success: true,
    accepted: rows.length,
    message: rows.length + " " + (rows.length === 1 ? "memory" : "memories") + " received! They'll appear in the gallery after the team approves them.",
  }, 201);
}

import { Readable } from "node:stream";
export const config = { api: { bodyParser: false } };
export default async function apiHandler(req, res) {
  try {
    const headers = new Headers();
    for (const [key, raw] of Object.entries(req.headers || {})) {
      if (raw !== undefined) headers.set(key, Array.isArray(raw) ? raw.join(", ") : String(raw));
    }
    const init: RequestInit & { duplex?: "half" } = { method: req.method || "POST", headers };
    if (req.method !== "GET" && req.method !== "HEAD") {
      init.body = Readable.toWeb(req) as unknown as BodyInit;
      init.duplex = "half";
    }
    const request = new Request(new URL(req.url || "/", "https://" + (req.headers.host || "localhost")), init);
    const value = await handle(request);
    res.statusCode = value.status;
    value.headers.forEach((entry, key) => res.setHeader(key, entry));
    res.end(Buffer.from(await value.arrayBuffer()));
  } catch (error) {
    console.error("[UNVI API] community-upload failed:", error);
    res.statusCode = 500;
    res.setHeader("content-type", "application/json; charset=utf-8");
    res.end(JSON.stringify({ error: "The community upload service is temporarily unavailable." }));
  }
}
