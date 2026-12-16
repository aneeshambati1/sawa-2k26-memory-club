import { createClient } from "./_lib/supabase-compat.js";
import { createVercelRequest, sendVercelResponse, sendVercelError } from "./_lib/vercel-request.js";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const BUCKET = process.env.NEON_STORAGE_BUCKET || "memory-media";
const SIGNED_URL_SECONDS = 600;

const campuses = ["Benz Circle", "HT Line", "Novotel", "Edupugallu"];

const knownCohorts = new Set([
  "NRG", "Mains", "Advanced",
  "MPC Long Term", "Bio Long Term",
  "Bio First Year Mains", "Bio Second Year Mains",
]);

const mediaPurposes: Record<string, string[]> = {
  gallery: ["gallery_photo", "gallery_video"],
  gallery_photos: ["gallery_photo"],
  gallery_videos: ["gallery_video"],
  campus: ["fest_photo", "staff_team", "gallery_photo"],
  batch: ["fest_photo", "gallery_photo"],
  fest_photos: ["fest_photo"],
  fest_videos: ["fest_video"],
  staff_team: ["staff_team"],
};

const reportReasons = ["inappropriate", "not_me", "no_consent", "spam", "other"];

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
async function signPaths(supabase: any, refs: Array<{ path?: string | null; bucket?: string | null } | string>) {
  // Sign objects from the bucket recorded on each row. This supports older
  // rows as well as deployments whose configured storage bucket has a suffix.
  const grouped = new Map<string, Set<string>>();
  for (const ref of refs) {
    const path = typeof ref === "string" ? ref : ref?.path;
    if (!path) continue;
    const bucket = typeof ref === "string" ? BUCKET : (ref.bucket || BUCKET);
    if (!grouped.has(bucket)) grouped.set(bucket, new Set<string>());
    grouped.get(bucket)!.add(path);
  }

  const urls = new Map<string, string>();
  for (const [bucket, pathSet] of grouped) {
    const paths = [...pathSet];
    const { data, error } = await supabase.storage
      .from(bucket)
      .createSignedUrls(paths, SIGNED_URL_SECONDS);
    if (error) {
      console.error(`Signed URL creation failed for bucket ${bucket}:`, error.message);
      continue;
    }
    for (const item of data || []) {
      if (item.path && item.signedURL) urls.set(`${bucket}::${item.path}`, item.signedURL);
    }
  }
  return urls;
}

function signedPathKey(bucket: string | null | undefined, path: string) {
  return `${bucket || BUCKET}::${path}`;
}

// deno-lint-ignore no-explicit-any
// Promote previously pending participant uploads as soon as the matching
// explicit sharing permission exists. This removes the admin queue from normal
// publishing without exposing media from participants who have not opted in.
async function autoPublishConsentedUploads(supabase: any): Promise<void> {
  const now = new Date().toISOString();
  const { data: commonOwners, error: commonError } = await supabase
    .from("participants").select("id")
    .eq("status", "active").eq("consent_common_gallery", true);
  if (commonError) {
    console.error("Common Gallery consent lookup failed:", commonError.message);
    return;
  }
  const commonIds = [...new Set((commonOwners || []).map((row: any) => row.id).filter(Boolean))];
  if (commonIds.length) {
    const { error } = await supabase.from("media").update({
      moderation_status: "approved", reviewed_at: now, rejection_reason: null,
    }).in("participant_id", commonIds)
      .in("purpose", ["portrait", "staff_portrait"])
      .eq("moderation_status", "pending").is("removed_at", null);
    if (error) console.error("Consented portrait auto-publish failed:", error.message);
  }

  // Query each consent separately: the lightweight Neon compatibility
  // QueryBuilder intentionally supports simple filters, not Supabase .or().
  const [commonGalleryResult, festGalleryResult] = await Promise.all([
    supabase.from("participants").select("id")
      .eq("status", "active").eq("consent_common_gallery", true),
    supabase.from("participants").select("id")
      .eq("status", "active").eq("consent_gallery", true),
  ]);
  if (commonGalleryResult.error || festGalleryResult.error) {
    console.error("Gallery consent lookup failed:",
      commonGalleryResult.error?.message || festGalleryResult.error?.message);
    return;
  }
  const galleryIds = [...new Set([
    ...(commonGalleryResult.data || []),
    ...(festGalleryResult.data || []),
  ].map((row: any) => row.id).filter(Boolean))];
  if (galleryIds.length) {
    const { error } = await supabase.from("media").update({
      moderation_status: "approved", reviewed_at: now, rejection_reason: null,
    }).in("participant_id", galleryIds)
      .in("purpose", ["gallery_photo", "gallery_video"])
      .eq("moderation_status", "pending").is("removed_at", null);
    if (error) console.error("Consented gallery auto-publish failed:", error.message);
  }
}

async function likeInfo(supabase: any, mediaIds: string[], visitorKey: string | null) {
  const counts = new Map<string, number>();
  const liked = new Set<string>();
  if (mediaIds.length === 0) return { counts, liked };

  const { data: countRows, error } = await supabase.rpc("media_like_counts", {
    p_media_ids: mediaIds,
  });
  if (error) console.error("Like counts failed:", error.message);
  // deno-lint-ignore no-explicit-any
  for (const row of (countRows || []) as any[]) {
    counts.set(row.media_id, Number(row.like_count || 0));
  }

  if (visitorKey) {
    const { data: mine } = await supabase
      .from("media_likes")
      .select("media_id")
      .eq("visitor_key", visitorKey)
      .in("media_id", mediaIds);
    // deno-lint-ignore no-explicit-any
    for (const row of (mine || []) as any[]) liked.add(row.media_id);
  }
  return { counts, liked };
}

export async function handle(request: Request) {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return response({ error: "Method not allowed." }, 405);

  const supabase = createClient();

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return response({ error: "Invalid JSON request." }, 400);
  }

  const ipHash = await sha256Hex(clientIp(request));
  const rawVisitor = typeof body.visitor_key === "string" ? body.visitor_key.slice(0, 64) : "";
  const visitorKey = rawVisitor ? await sha256Hex(`${rawVisitor}:${ipHash}`) : null;

  /* ---------- LIKE / UNLIKE ---------- */
  const action = String(body.action || "");
  if (action === "like" || action === "unlike") {
    const mediaId = typeof body.media_id === "string" ? body.media_id : "";
    if (!mediaId) return response({ error: "Please choose an item." }, 400);
    if (!visitorKey) return response({ error: "Missing visitor key." }, 400);

    const { data: allowed, error: rateError } = await supabase.rpc("allow_action_attempt", {
      p_rate_key: `like:${ipHash}`,
      p_max: 120,
    });
    if (rateError) {
      console.error("Rate-limit check failed:", rateError.message);
      return response({ error: "Likes are temporarily unavailable." }, 503);
    }
    if (allowed !== true) {
      return response({ error: "That's a lot of likes. Please slow down." }, 429);
    }

    const { data: media } = await supabase
      .from("media")
      .select("id, moderation_status, removed_at")
      .eq("id", mediaId)
      .maybeSingle();
    if (!media || media.moderation_status !== "approved" || media.removed_at) {
      return response({ error: "That item isn't available." }, 404);
    }

    if (action === "like") {
      const { error } = await supabase
        .from("media_likes")
        .upsert({ media_id: mediaId, visitor_key: visitorKey }, {
          onConflict: "media_id,visitor_key",
          ignoreDuplicates: true,
        });
      if (error) {
        console.error("Like insert failed:", error.message);
        return response({ error: "Couldn't save your like." }, 500);
      }
    } else {
      const { error } = await supabase
        .from("media_likes")
        .delete()
        .eq("media_id", mediaId)
        .eq("visitor_key", visitorKey);
      if (error) {
        console.error("Unlike failed:", error.message);
        return response({ error: "Couldn't remove your like." }, 500);
      }
    }

    const { counts } = await likeInfo(supabase, [mediaId], visitorKey);
    return response({
      success: true,
      media_id: mediaId,
      like_count: counts.get(mediaId) || 0,
      liked: action === "like",
    });
  }

  /* ---------- REPORT ---------- */
  if (action === "report") {
    const mediaId = typeof body.media_id === "string" ? body.media_id : "";
    const reason = String(body.reason || "");
    const details = typeof body.details === "string" && body.details.trim()
      ? body.details.trim().slice(0, 500)
      : null;

    if (!mediaId) return response({ error: "Please choose an item." }, 400);
    if (!reportReasons.includes(reason)) return response({ error: "Please choose a reason." }, 400);
    if (!visitorKey) return response({ error: "Missing visitor key." }, 400);

    const { data: allowed, error: rateError } = await supabase.rpc("allow_action_attempt", {
      p_rate_key: `report:${ipHash}`,
      p_max: 10,
    });
    if (rateError) {
      console.error("Rate-limit check failed:", rateError.message);
      return response({ error: "Reports are temporarily unavailable." }, 503);
    }
    if (allowed !== true) {
      return response({ error: "Too many reports. Please try again later." }, 429);
    }

    const { data: media } = await supabase
      .from("media")
      .select("id")
      .eq("id", mediaId)
      .maybeSingle();
    if (!media) return response({ error: "That item isn't available." }, 404);

    const { error } = await supabase.from("media_reports").upsert(
      { media_id: mediaId, reporter_key: visitorKey, reason, details },
      { onConflict: "media_id,reporter_key", ignoreDuplicates: true },
    );
    if (error) {
      console.error("Report insert failed:", error.message);
      return response({ error: "Couldn't send your report." }, 500);
    }
    return response({ success: true, message: "Thank you. The team will review this." }, 201);
  }

  /* ---------- BROWSE ---------- */
  const type = String(body.type || "");
  const campus = typeof body.campus === "string" ? body.campus : null;
  const cohort = typeof body.cohort === "string" ? body.cohort : null;
  const level = typeof body.level === "string" ? body.level : null;
  const stream = typeof body.stream === "string" ? body.stream : null;
  const limit = Math.min(Math.max(Number(body.limit) || 24, 1), 60);
  const offset = Math.min(Math.max(Number(body.offset) || 0, 0), 10000);

  if (campus && !campuses.includes(campus)) return response({ error: "Unknown campus." }, 400);
  if (cohort && !knownCohorts.has(cohort)) return response({ error: "Unknown batch." }, 400);
  if (level && !["Junior", "Senior", "Long Term"].includes(level)) return response({ error: "Unknown student category." }, 400);
  if (stream && !["MPC", "BiPC"].includes(stream)) return response({ error: "Unknown student stream." }, 400);

  if (type === "stats") {
    const { data, error } = await supabase.rpc("get_public_stats");
    if (error) {
      console.error("Stats failed:", error.message);
      return response({ error: "Stats are temporarily unavailable." }, 503);
    }
    return response({ success: true, stats: data });
  }

  // Repair eligible legacy pending rows before serving public gallery results.
  await autoPublishConsentedUploads(supabase);

  /* ---------- PEOPLE GALLERIES ---------- */
  if (type === "common" || type === "staff") {
    const isStudent = type === "common";
    let query = supabase
      .from("participants")
      .select("full_name, campus, level, stream, cohort, role, department, instagram, consent_social, media!inner(storage_path, bucket, removed_at)")
      .eq("participant_type", isStudent ? "Student" : "Staff")
      .eq("status", "active")
      .eq("consent_common_gallery", true)
      .eq("media.purpose", isStudent ? "portrait" : "staff_portrait")
      .eq("media.moderation_status", "approved")
      .is("media.removed_at", null)
      .order("created_at", { ascending: false })
      .range(offset, offset + limit); // fetch one extra row to detect another page

    if (campus) query = query.eq("campus", campus);
    if (isStudent && level) query = query.eq("level", level);
    if (isStudent && stream) query = query.eq("stream", stream);
    if (isStudent && cohort) query = query.eq("cohort", cohort);

    const { data, error } = await query;
    if (error) {
      console.error("Gallery query failed:", error.message);
      return response({ error: "The gallery is temporarily unavailable." }, 503);
    }

    // deno-lint-ignore no-explicit-any
    const sourceRows = (data || []) as any[];
    const pageRows = sourceRows.slice(0, limit);
    const hasMore = sourceRows.length > limit;
    const rows = pageRows;
    const urls = await signPaths(supabase, rows.map((r) => {
      const m = Array.isArray(r.media) ? r.media[0] : r.media;
      return { path: m?.storage_path, bucket: m?.bucket };
    }));

    const items = rows.map((row) => {
      const media = Array.isArray(row.media) ? row.media[0] : row.media;
      const photoUrl = media ? urls.get(signedPathKey(media.bucket, media.storage_path)) : undefined;
      if (!photoUrl) return null;
      const showSocial = row.consent_social === true && Boolean(row.instagram);
      return {
        name: row.full_name,
        campus: row.campus,
        level: isStudent ? row.level : null,
        stream: isStudent ? row.stream : null,
        batch: isStudent ? row.cohort : null,
        role: isStudent ? null : row.role,
        department: isStudent ? null : row.department,
        instagram: showSocial ? row.instagram : null,
        instagram_url: showSocial ? `https://www.instagram.com/${row.instagram}/` : null,
        photo_url: photoUrl,
      };
    }).filter(Boolean);

    return response({ success: true, items, next_offset: offset + pageRows.length, has_more: hasMore });
  }

  /* ---------- MEDIA GALLERIES ---------- */
  if (!mediaPurposes[type]) return response({ error: "Unknown gallery type." }, 400);
  if (type === "campus" && !campus) return response({ error: "Please choose a campus." }, 400);
  if (type === "batch" && !cohort) return response({ error: "Please choose a batch." }, 400);

  let mediaQuery = supabase
    .from("media")
    .select("id, storage_path, bucket, caption, campus, cohort, created_at, media_type, mime_type, participant_id, photo_credits")
    .eq("moderation_status", "approved")
    .is("removed_at", null)
    .in("purpose", mediaPurposes[type])
    .order("created_at", { ascending: false })
    .range(offset, offset + limit);

  if (campus) mediaQuery = mediaQuery.eq("campus", campus);
  if (type === "batch") mediaQuery = mediaQuery.eq("cohort", cohort);

  const { data: mediaRows, error: mediaError } = await mediaQuery;
  if (mediaError) {
    console.error("Media gallery query failed:", mediaError.message);
    return response({ error: "The gallery is temporarily unavailable." }, 503);
  }

  // Keep pagination based on source rows, even when revoked consent hides some items.
  // deno-lint-ignore no-explicit-any
  const sourceRows = (mediaRows || []) as any[];
  const pageRows = sourceRows.slice(0, limit);
  const hasMore = sourceRows.length > limit;
  let rows = pageRows;

  // Community uploads stay visible only while the owner still consents.
  const ownerIds = [...new Set(rows.map((r) => r.participant_id).filter(Boolean))];
  const consentById = new Map<string, boolean>();
  const ownerById = new Map<string, any>();
  if (ownerIds.length > 0) {
    const { data: owners } = await supabase
      .from("participants")
      .select("id, full_name, campus, cohort, consent_common_gallery, consent_gallery, status")
      .in("id", ownerIds);
    // deno-lint-ignore no-explicit-any
    for (const o of (owners || []) as any[]) {
      const sharingAllowed = o.consent_common_gallery === true || o.consent_gallery === true;
      consentById.set(o.id, o.status === "active" && sharingAllowed);
      ownerById.set(o.id, o);
    }
  }
  rows = rows.filter((r) => !r.participant_id || consentById.get(r.participant_id) === true);

  const urls = await signPaths(supabase, rows.map((r) => ({ path: r.storage_path, bucket: r.bucket })));
  const { counts, liked } = await likeInfo(supabase, rows.map((r) => r.id), visitorKey);

  const items = rows.map((row) => {
    const url = urls.get(signedPathKey(row.bucket, row.storage_path));
    if (!url) return null;
    return {
      media_id: row.id,
      media_url: url,
      media_type: row.media_type,
      mime_type: row.mime_type,
      caption: row.caption,
      contributor_name: row.participant_id ? (ownerById.get(row.participant_id)?.full_name || "UNVI team") : (row.photo_credits?.[0]?.name || "Community member"),
      campus: row.campus || (row.participant_id ? ownerById.get(row.participant_id)?.campus : null) || null,
      batch: row.cohort || (row.participant_id ? ownerById.get(row.participant_id)?.cohort : null) || null,
      created_at: row.created_at,
      like_count: counts.get(row.id) || 0,
      liked: liked.has(row.id),
    };
  }).filter(Boolean);

  return response({ success: true, items, next_offset: offset + pageRows.length, has_more: hasMore });
}

export const config = { api: { bodyParser: false } };

export default async function apiHandler(req: any, res: any) {
  try {
    const request = await createVercelRequest(req);
    const responseValue = await handle(request);
    await sendVercelResponse(res, responseValue);
  } catch (error) {
    sendVercelError(res, "public-gallery", error, "The server is temporarily unavailable. Please try again.");
  }
}
