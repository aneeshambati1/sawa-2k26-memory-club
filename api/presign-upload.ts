import { createClient } from "./_lib/supabase-compat.js";
import { randomUUID, createHash } from "node:crypto";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const photoExt = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
const videoExt = { "video/mp4": "mp4", "video/webm": "webm", "video/quicktime": "mov" };
const campuses = ["Benz Circle", "HT Line", "Novotel", "Edupugallu"];
const knownCohorts = new Set(["NRG", "Mains", "Advanced", "MPC Long Term", "Bio Long Term", "Bio First Year Mains", "Bio Second Year Mains"]);
const staffPurposes = ["staff_team"];
const BUCKET = process.env.NEON_STORAGE_BUCKET || "memory-media";

function response(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}
function cleanText(value, max) {
  if (typeof value !== "string") return null;
  const text = value.trim();
  return text && text.length <= max ? text : null;
}
function sha256(text) {
  return createHash("sha256").update(text).digest("hex");
}
function extFor(type) { return photoExt[type] || videoExt[type] || null; }
function ipOf(request) {
  return (request.headers.get("x-forwarded-for") || request.headers.get("cf-connecting-ip") || "unknown").split(",")[0].trim();
}
async function loadSettings(db) {
  const { data } = await db.from("upload_settings").select("*").eq("id", 1).maybeSingle();
  return {
    max_photo_bytes: Number(data?.max_photo_bytes || 52428800),
    max_video_bytes: Number(data?.max_video_bytes || 209715200),
    max_files_per_batch: Number(data?.max_files_per_batch || 5),
    max_video_seconds: Number(data?.max_video_seconds || 180),
    participant_quota_bytes: Number(data?.participant_quota_bytes || 1073741824),
    allowed_photo_types: Array.isArray(data?.allowed_photo_types) ? data.allowed_photo_types : Object.keys(photoExt),
    allowed_video_types: Array.isArray(data?.allowed_video_types) ? data.allowed_video_types : Object.keys(videoExt),
  };
}
async function handle(request) {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return response({ error: "Method not allowed." }, 405);
  let body;
  try { body = await request.json(); } catch { return response({ error: "Invalid upload request." }, 400); }

  const kind = String(body.upload_kind || "");
  if (!["portrait", "gallery", "group", "admin"].includes(kind)) return response({ error: "Unknown upload type." }, 400);
  const db = createClient();
  const { data: rateOk, error: rateError } = await db.rpc("allow_action_attempt", {
    p_rate_key: "presign:" + sha256(ipOf(request)), p_max: 120,
  });
  if (rateError || rateOk !== true) return response({ error: "Uploads are temporarily unavailable. Please try again later." }, 429);

  const settings = await loadSettings(db);
  const files = Array.isArray(body.files) ? body.files : [];
  const expectedCount = kind === "gallery" ? settings.max_files_per_batch : 1;
  if (!files.length || files.length > expectedCount) return response({ error: "Choose a valid number of files to upload." }, 400);

  let participant = null;
  let adminUser = null;
  let adminRole = null;
  let authUser = null;
  if (kind === "admin") {
    const token = (request.headers.get("authorization") || "").replace(/^Bearer\\s+/i, "");
    if (!token) return response({ error: "Sign in required." }, 401);
    const auth = await db.auth.getUser(token);
    if (auth.error || !auth.data?.user) return response({ error: "Your session has expired. Please sign in again." }, 401);
    authUser = auth.data.user;
    const roleResult = await db.from("admin_roles").select("role").eq("user_id", authUser.id).maybeSingle();
    adminRole = roleResult.data?.role || null;
    if (!adminRole || !["super_admin", "gallery_manager", "staff_coordinator"].includes(adminRole)) {
      return response({ error: "Your admin role cannot upload gallery media." }, 403);
    }
    adminUser = authUser.id;
  } else {
    const code = typeof body.participant_code === "string" ? body.participant_code.trim().toUpperCase() : "";
    const token = typeof body.manage_token === "string" ? body.manage_token.trim() : "";
    if (!/^(?:UNVI|SAWA)-([A-HJ-NP-Z2-9]{6}|[0-9]{6,})$/.test(code) || !/^(?:unvi|sawa)_mt_[A-Za-z0-9_-]{32}$/.test(token)) {
      return response({ error: "We couldn't verify your participant code and token." }, 401);
    }
    const found = await db.from("participants").select("*").eq("participant_code", code).eq("manage_token_hash", sha256(token)).maybeSingle();
    participant = found.data;
    if (!participant || participant.status !== "active") return response({ error: "This registration can't upload right now." }, 409);
    if (kind === "group" && participant.consent_group !== true) {
      return response({ error: "Turn on group-photo participation in My Memories before uploading a group photo." }, 403);
    }
    if (kind === "gallery" && participant.consent_common_gallery !== true) {
      return response({ error: "Turn on Common Gallery sharing in My Memories before uploading community photos or videos." }, 403);
    }
  }

  let purpose = "";
  let mediaType = "";
  if (kind === "portrait") {
    purpose = participant.participant_type === "Student" ? "portrait" : "staff_portrait";
    mediaType = "photo";
  } else if (kind === "group") {
    purpose = "group";
    mediaType = "photo";
  } else if (kind === "admin") {
    purpose = String(body.purpose || "");
    if (!["fest_photo", "fest_video", "staff_team"].includes(purpose)) return response({ error: "Unknown media purpose." }, 400);
    if (adminRole === "staff_coordinator" && purpose !== "staff_team") return response({ error: "Staff coordinators can only upload staff team media." }, 403);
    mediaType = purpose === "fest_video" ? "video" : "photo";
  }

  if (kind === "admin") {
    if (body.campus && !campuses.includes(String(body.campus))) return response({ error: "Unknown campus." }, 400);
    if (body.cohort && !knownCohorts.has(String(body.cohort))) return response({ error: "Unknown batch." }, 400);
  }

  const usageRow = participant
    ? await db.from("storage_usage").select("bytes_used, file_count").eq("participant_id", participant.id).maybeSingle()
    : { data: { bytes_used: 0, file_count: 0 } };
  const usage = usageRow.data || { bytes_used: 0, file_count: 0 };
  let previousPortrait = [];
  if (kind === "portrait") {
    const old = await db.from("media").select("size_bytes").eq("participant_id", participant.id).in("purpose", ["portrait", "staff_portrait"]);
    previousPortrait = old.data || [];
  }
  const replacedBytes = previousPortrait.reduce((total, row) => total + Number(row.size_bytes || 0), 0);
  const totalBytes = files.reduce((total, file) => total + Number(file?.size || 0), 0);
  if (kind === "portrait" && Number(usage.bytes_used || 0) - replacedBytes + totalBytes > settings.participant_quota_bytes) {
    return response({ error: "This upload would exceed your storage limit. Remove an older upload first." }, 413);
  }

  if (kind !== "gallery" && files.length !== 1) return response({ error: "Upload one file at a time for this action." }, 400);
  if (kind === "gallery" && files.length > settings.max_files_per_batch) return response({ error: "You can send up to " + settings.max_files_per_batch + " files at a time." }, 400);
  const batchId = kind === "gallery" ? randomUUID() : null;
  const caption = body.caption == null || body.caption === "" ? null : cleanText(body.caption, kind === "group" ? 200 : 200);
  if (body.caption != null && body.caption !== "" && caption === null) return response({ error: "Please keep the caption under 200 characters." }, 400);

  const groupCodes = Array.isArray(body.codes)
    ? body.codes.map((value) => String(value).trim().toUpperCase()).filter(Boolean).slice(0, 50)
    : [];
  const photoPeople = Array.isArray(body.photo_people)
    ? body.photo_people.map((value) => String(value).trim()).filter(Boolean).slice(0, 20)
        .filter((value) => value.length <= 60 && /^[A-Za-z0-9@._ -]+$/.test(value))
    : [];
  const prepared = [];
  for (const file of files) {
    const type = String(file?.type || "");
    const size = Number(file?.size || 0);
    const name = cleanText(String(file?.name || "upload"), 180) || "upload";
    const ext = extFor(type);
    if (!ext || size <= 0) return response({ error: name + ": unsupported or empty file." }, 400);
    const isVideo = Boolean(videoExt[type]);
    const filePurpose = kind === "gallery" ? (isVideo ? "gallery_video" : "gallery_photo") : purpose;
    const allowed = isVideo ? settings.allowed_video_types : settings.allowed_photo_types;
    const maxBytes = isVideo ? settings.max_video_bytes : settings.max_photo_bytes;
    if (!allowed.includes(type)) return response({ error: name + ": unsupported file type." }, 400);
    if (size > maxBytes) return response({ error: name + ": the file is larger than the configured limit." }, 413);
    if (kind === "portrait" && isVideo) return response({ error: "Portrait uploads must be photos." }, 400);
    if (kind === "group" && isVideo) return response({ error: "Group photos must be images." }, 400);
    if (kind === "admin" && purpose !== "fest_video" && isVideo) return response({ error: "This media type is not allowed for the selected purpose." }, 400);
    if (kind === "admin" && purpose === "fest_video" && !isVideo) return response({ error: "Choose a video for this upload purpose." }, 400);

    const mediaId = randomUUID();
    const directory = kind === "portrait"
      ? "portraits/" + participant.id
      : kind === "group"
        ? "groups"
        : kind === "admin"
          ? (purpose === "staff_team" ? "staff-team" : "fest")
          : (isVideo ? "gallery-videos/" + participant.id : "gallery-photos/" + participant.id);
    const path = directory + "/" + mediaId + "." + ext;
    const item = {
      id: randomUUID(),
      media_id: mediaId,
      participant_id: participant?.id || null,
      admin_user_id: adminUser,
      purpose: filePurpose,
      media_type: isVideo ? "video" : "photo",
      storage_path: path,
      bucket: BUCKET,
      file_name: name,
      size_bytes: size,
      mime_type: type,
      caption,
      campus: body.campus ? String(body.campus) : participant?.campus || null,
      cohort: body.cohort ? String(body.cohort) : participant?.cohort || null,
      batch_id: batchId,
      extra: { kind, codes: groupCodes, photo_people: kind === "group" ? photoPeople : [], admin_role: adminRole },
    };
    const saved = await db.from("upload_intents").insert(item).select("id, media_id, storage_path").single();
    if (saved.error || !saved.data) return response({ error: "Couldn't prepare the upload. Please try again." }, 500);
    const signed = await db.storage.from(BUCKET).createSignedUploadUrl(path, type, 600);
    if (signed.error || !signed.data?.signedURL) return response({ error: "Couldn't create a secure upload link." }, 503);
    prepared.push({
      intent_id: item.id,
      media_id: mediaId,
      storage_path: path,
      upload_url: signed.data.signedURL,
      method: "PUT",
      headers: { "Content-Type": type },
      file_name: name,
    });
  }
  return response({ success: true, batch_id: batchId, uploads: prepared, expires_in_seconds: 600 }, 201);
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
    console.error("[UNVI API] " + "presign-upload" + " failed:", error);
    res.statusCode = 500;
    res.setHeader("content-type", "application/json; charset=utf-8");
    res.end(JSON.stringify({ error: "The server is temporarily unavailable. Please try again." }));
  }
}
