import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const BUCKET = "memory-media";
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

const publicMediaPurposes = new Set([
  "gallery_photo",
  "gallery_video",
  "fest_photo",
  "fest_video",
  "staff_team",
  "portrait",
  "staff_portrait",
]);

// Only media that is genuinely visible through a public gallery may be liked
// or reported. Participant uploads also require a currently active owner and
// their separate fest-gallery publication consent.
async function findPublicMedia(supabase: any, mediaId: string) {
  const { data: media, error } = await supabase
    .from("media")
    .select("id, purpose, moderation_status, removed_at, participant_id")
    .eq("id", mediaId)
    .maybeSingle();

  if (error || !media || !publicMediaPurposes.has(media.purpose) ||
      media.moderation_status !== "approved" || media.removed_at) {
    return null;
  }

  if (media.participant_id) {
    const { data: owner, error: ownerError } = await supabase
      .from("participants")
      .select("status, consent_gallery, consent_common_gallery")
      .eq("id", media.participant_id)
      .maybeSingle();

    const isPortrait = media.purpose === "portrait" || media.purpose === "staff_portrait";
    const hasPublicationConsent = isPortrait
      ? owner?.consent_common_gallery === true
      : owner?.consent_gallery === true;
    if (ownerError || !owner || owner.status !== "active" || !hasPublicationConsent) {
      return null;
    }
  }

  return media;
}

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
async function signPaths(supabase: any, paths: string[]) {
  const unique = [...new Set(paths.filter(Boolean))];
  if (unique.length === 0) return new Map<string, string>();
  const { data, error } = await supabase.storage
    .from(BUCKET)
    .createSignedUrls(unique, SIGNED_URL_SECONDS);
  if (error) {
    console.error("Signed URL creation failed:", error.message);
    return new Map<string, string>();
  }
  const map = new Map<string, string>();
  for (const item of data || []) {
    if (item.path && item.signedUrl) map.set(item.path, item.signedUrl);
  }
  return map;
}

// deno-lint-ignore no-explicit-any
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

    const media = await findPublicMedia(supabase, mediaId);
    if (!media) return response({ error: "That item isn't available." }, 404);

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

    const media = await findPublicMedia(supabase, mediaId);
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
  const limit = Math.min(Math.max(Number(body.limit) || 24, 1), 60);
  const offset = Math.min(Math.max(Number(body.offset) || 0, 0), 10000);

  if (campus && !campuses.includes(campus)) return response({ error: "Unknown campus." }, 400);
  if (cohort && !knownCohorts.has(cohort)) return response({ error: "Unknown batch." }, 400);

  if (type === "stats") {
    const { data, error } = await supabase.rpc("get_public_stats");
    if (error) {
      console.error("Stats failed:", error.message);
      return response({ error: "Stats are temporarily unavailable." }, 503);
    }
    return response({ success: true, stats: data });
  }

  /* ---------- PEOPLE GALLERIES ---------- */
  if (type === "common" || type === "staff") {
    const isStudent = type === "common";
    let query = supabase
      .from("participants")
      .select("full_name, campus, cohort, role, department, instagram, consent_social, media!inner(id, storage_path, bucket, removed_at)")
      .eq("participant_type", isStudent ? "Student" : "Staff")
      .eq("status", "active")
      .eq("consent_common_gallery", true)
      .eq("media.purpose", isStudent ? "portrait" : "staff_portrait")
      .eq("media.moderation_status", "approved")
      .is("media.removed_at", null)
      .order("created_at", { ascending: false })
      .range(offset, offset + limit - 1);

    if (campus) query = query.eq("campus", campus);

    const { data, error } = await query;
    if (error) {
      console.error("Gallery query failed:", error.message);
      return response({ error: "The gallery is temporarily unavailable." }, 503);
    }

    // deno-lint-ignore no-explicit-any
    const rows = (data || []) as any[];
    const urls = await signPaths(supabase, rows.map((r) => {
      const m = Array.isArray(r.media) ? r.media[0] : r.media;
      return m?.storage_path;
    }));

    const items = rows.map((row) => {
      const media = Array.isArray(row.media) ? row.media[0] : row.media;
      const photoUrl = media ? urls.get(media.storage_path) : undefined;
      if (!photoUrl) return null;
      const showSocial = row.consent_social === true && Boolean(row.instagram);
      return {
        media_id: media.id,
        name: row.full_name,
        campus: row.campus,
        batch: isStudent ? row.cohort : null,
        role: isStudent ? null : row.role,
        department: isStudent ? null : row.department,
        instagram: showSocial ? row.instagram : null,
        instagram_url: showSocial ? `https://www.instagram.com/${row.instagram}/` : null,
        photo_url: photoUrl,
      };
    }).filter(Boolean);

    return response({
      success: true,
      items,
      next_offset: offset + rows.length,
      has_more: rows.length === limit,
    });
  }

  /* ---------- MEDIA GALLERIES ---------- */
  if (!mediaPurposes[type]) return response({ error: "Unknown gallery type." }, 400);
  if (type === "campus" && !campus) return response({ error: "Please choose a campus." }, 400);
  if (type === "batch" && !cohort) return response({ error: "Please choose a batch." }, 400);

  let mediaQuery = supabase
    .from("media")
    .select("id, storage_path, bucket, caption, campus, cohort, created_at, media_type, mime_type, participant_id")
    .eq("moderation_status", "approved")
    .is("removed_at", null)
    .in("purpose", mediaPurposes[type])
    .order("created_at", { ascending: false })
    .range(offset, offset + limit - 1);

  if (campus) mediaQuery = mediaQuery.eq("campus", campus);
  if (type === "batch") mediaQuery = mediaQuery.eq("cohort", cohort);

  const { data: mediaRows, error: mediaError } = await mediaQuery;
  if (mediaError) {
    console.error("Media gallery query failed:", mediaError.message);
    return response({ error: "The gallery is temporarily unavailable." }, 503);
  }

  // deno-lint-ignore no-explicit-any
  let rows = (mediaRows || []) as any[];

  // Preserve the raw page size for pagination before removing rows whose owners
  // have not opted into fest-gallery sharing.
  const fetchedCount = rows.length;

  // Community uploads stay visible only while the owner still consents.
  const ownerIds = [...new Set(rows.map((r) => r.participant_id).filter(Boolean))];
  const consentById = new Map<string, boolean>();
  if (ownerIds.length > 0) {
    const { data: owners } = await supabase
      .from("participants")
      .select("id, consent_gallery, status")
      .in("id", ownerIds);
    // deno-lint-ignore no-explicit-any
    for (const o of (owners || []) as any[]) {
      // Common Gallery is a separate people/portrait opt-in. Participant
      // uploads of gallery photographs/videos require the fest-gallery opt-in.
      consentById.set(o.id, o.status === "active" && o.consent_gallery === true);
    }
  }
  rows = rows.filter((r) => !r.participant_id || consentById.get(r.participant_id) === true);

  const urls = await signPaths(supabase, rows.map((r) => r.storage_path));
  const { counts, liked } = await likeInfo(supabase, rows.map((r) => r.id), visitorKey);

  const items = rows.map((row) => {
    const url = urls.get(row.storage_path);
    if (!url) return null;
    return {
      media_id: row.id,
      media_url: url,
      media_type: row.media_type,
      mime_type: row.mime_type,
      caption: row.caption,
      campus: row.campus,
      batch: row.cohort,
      created_at: row.created_at,
      like_count: counts.get(row.id) || 0,
      liked: liked.has(row.id),
    };
  }).filter(Boolean);

  return response({
    success: true,
    items,
    next_offset: offset + fetchedCount,
    has_more: fetchedCount === limit,
  });
});
