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
  gallery: ["gallery_photo", "gallery_video", "portrait", "staff_portrait"],
  gallery_photos: ["gallery_photo", "portrait", "staff_portrait"],
  gallery_videos: ["gallery_video"],
  campus: ["fest_photo", "staff_team", "gallery_photo", "portrait", "staff_portrait"],
  batch: ["fest_photo", "gallery_photo", "portrait"],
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
  // Storage signing is independent per bucket. Sign each group concurrently
  // instead of serially adding one network round trip per bucket.
  await Promise.all([...grouped.entries()].map(async ([bucket, pathSet]) => {
    const paths = [...pathSet];
    const { data, error } = await supabase.storage
      .from(bucket)
      .createSignedUrls(paths, SIGNED_URL_SECONDS);
    if (error) {
      console.error(`Signed URL creation failed for bucket ${bucket}:`, error.message);
      return;
    }
    for (const item of data || []) {
      if (item.path && item.signedURL) urls.set(`${bucket}::${item.path}`, item.signedURL);
    }
  }));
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
  // Query each explicit consent separately to keep portrait and participant-
  // upload permissions distinct and auditable.
  const [commonOwners, festOwners] = await Promise.all([
    supabase.from("participants").select("id")
      .eq("status", "active").eq("consent_common_gallery", true),
    supabase.from("participants").select("id")
      .eq("status", "active").eq("consent_gallery", true),
  ]);
  if (commonOwners.error || festOwners.error) {
    console.error("Gallery consent lookup failed:",
      commonOwners.error?.message || festOwners.error?.message);
    return;
  }
  const commonOwnerIds = [...new Set(
    (commonOwners.data || []).map((row: any) => row.id).filter(Boolean),
  )];
  const galleryOwnerIds = [...new Set([
    ...commonOwnerIds,
    ...(festOwners.data || []).map((row: any) => row.id),
  ])];

  // A portrait is a directory-style identity card and requires Common Gallery
  // permission. Fest-gallery consent alone only covers participant-uploaded
  // gallery photos/videos, never the participant's registration portrait.
  if (commonOwnerIds.length) {
    const { error } = await supabase.from("media").update({
      moderation_status: "approved", reviewed_at: now, rejection_reason: null,
    }).in("participant_id", commonOwnerIds)
      .in("purpose", ["portrait", "staff_portrait"])
      .eq("moderation_status", "pending").is("removed_at", null);
    if (error) console.error("Consented portrait auto-publish failed:", error.message);
  }
  if (galleryOwnerIds.length) {
    const { error } = await supabase.from("media").update({
      moderation_status: "approved", reviewed_at: now, rejection_reason: null,
    }).in("participant_id", galleryOwnerIds)
      .in("purpose", ["gallery_photo", "gallery_video"])
      .eq("moderation_status", "pending").is("removed_at", null);
    if (error) console.error("Consented gallery upload auto-publish failed:", error.message);
  }
}

async function likeInfo(supabase: any, mediaIds: string[], visitorKey: string | null) {
  const counts = new Map<string, number>();
  const liked = new Set<string>();
  if (mediaIds.length === 0) return { counts, liked };

  const [countResult, mineResult] = await Promise.all([
    supabase.rpc("media_like_counts", { p_media_ids: mediaIds }),
    visitorKey
      ? supabase.from("media_likes").select("media_id").eq("visitor_key", visitorKey).in("media_id", mediaIds)
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (countResult.error) console.error("Like counts failed:", countResult.error.message);
  // deno-lint-ignore no-explicit-any
  for (const row of (countResult.data || []) as any[]) {
    counts.set(row.media_id, Number(row.like_count || 0));
  }
  // deno-lint-ignore no-explicit-any
  for (const row of (mineResult.data || []) as any[]) liked.add(row.media_id);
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
  const visitorKey = rawVisitor ? await sha256Hex(rawVisitor) : null;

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

    if (action === "unlike") {
      return response({ error: "Likes are one-time keepsakes and can't be removed." }, 409);
    }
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

  // Browsing is read-only: consent approvals are applied at the point consent
  // changes or an upload is confirmed. Do not scan every participant or update
  // media rows on each anonymous gallery request.

  /* ---------- PEOPLE GALLERIES ---------- */
  if (type === "common" || type === "staff") {
    const isStudent = type === "common";
    let query = supabase
      .from("participants")
      .select("full_name, campus, level, stream, cohort, role, department, instagram, consent_social, media!inner(id, storage_path, bucket, removed_at)")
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
        media_id: media?.id || null,
        media_type: "photo",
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

  const { data: rankedRows, error: mediaError } = await supabase.rpc("media_gallery_ranked", {
    p_purposes: mediaPurposes[type],
    p_campus: campus,
    p_cohort: type === "batch" ? cohort : null,
    p_offset: offset,
    p_limit: limit + 1,
  });
  if (mediaError) {
    console.error("Ranked media gallery query failed:", mediaError.message);
    return response({ error: "The gallery is temporarily unavailable." }, 503);
  }

  // The database ranks the complete public collection before pagination:
  // most-liked first, newest first for ties.
  // deno-lint-ignore no-explicit-any
  const sourceRows = (rankedRows || []) as any[];
  const pageRows = sourceRows.slice(0, limit);
  const hasMore = sourceRows.length > limit;
  let rows = pageRows;

  // Check participant privacy first. Never issue signed media URLs for rows
  // whose owner is inactive or has withdrawn the sharing permission.
  const ownerIds = [...new Set(rows.map((r) => r.participant_id).filter(Boolean))];
  const ownersResult = ownerIds.length
    ? await supabase.from("participants")
        .select("id, full_name, campus, cohort, consent_common_gallery, consent_gallery, status")
        .in("id", ownerIds)
    : { data: [], error: null };
  const consentById = new Map<string, boolean>();
  const ownerById = new Map<string, any>();
  // deno-lint-ignore no-explicit-any
  for (const owner of (ownersResult.data || []) as any[]) {
    const sharingAllowed = owner.consent_common_gallery === true || owner.consent_gallery === true;
    consentById.set(owner.id, owner.status === "active" && sharingAllowed);
    ownerById.set(owner.id, owner);
  }
  // Community uploads stay visible only while the owner still consents.
  rows = rows.filter((row) => !row.participant_id || consentById.get(row.participant_id) === true);

  // The remaining storage-signing and like reads can run concurrently.
  const [urls, likeData] = await Promise.all([
    signPaths(supabase, rows.map((r) => ({ path: r.storage_path, bucket: r.bucket }))),
    likeInfo(supabase, rows.map((r) => r.id), visitorKey),
  ]);
  const { counts, liked } = likeData;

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
