import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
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
  campus: ["fest_photo", "staff_team"],
  batch: ["fest_photo"],
  fest_photos: ["fest_photo"],
  fest_videos: ["fest_video"],
  staff_team: ["staff_team"],
};

function response(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

// deno-lint-ignore no-explicit-any
async function signPaths(supabase: any, paths: string[]) {
  const unique = [...new Set(paths)];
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
    if (item.path && item.signedURL) map.set(item.path, item.signedURL);
  }
  return map;
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (request.method !== "POST") {
    return response({ error: "Method not allowed." }, 405);
  }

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

  const type = String(body.type || "");
  const campus = typeof body.campus === "string" ? body.campus : null;
  const cohort = typeof body.cohort === "string" ? body.cohort : null;
  const limit = Math.min(Math.max(Number(body.limit) || 24, 1), 60);
  const offset = Math.min(Math.max(Number(body.offset) || 0, 0), 10000);

  if (campus && !campuses.includes(campus)) {
    return response({ error: "Unknown campus." }, 400);
  }
  if (cohort && !knownCohorts.has(cohort)) {
    return response({ error: "Unknown batch." }, 400);
  }

  // ---------- PUBLIC STATS ----------
  if (type === "stats") {
    const { data, error } = await supabase.rpc("get_public_stats");
    if (error) {
      console.error("Stats failed:", error.message);
      return response({ error: "Stats are temporarily unavailable." }, 503);
    }
    return response({ success: true, stats: data });
  }

  // ---------- PEOPLE GALLERIES (approved + consented only) ----------
  if (type === "common" || type === "staff") {
    const isStudent = type === "common";
    let query = supabase
      .from("participants")
      .select("full_name, campus, cohort, role, instagram, media!inner(storage_path, bucket)")
      .eq("participant_type", isStudent ? "Student" : "Staff")
      .eq("status", "active")
      .eq("consent_common_gallery", true)
      .eq("media.purpose", isStudent ? "portrait" : "staff_portrait")
      .eq("media.moderation_status", "approved")
      .not("instagram", "is", null)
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
    const urls = await signPaths(supabase, rows.map((row) => row.media[0]?.storage_path).filter(Boolean));

    const items = rows
      .map((row) => {
        const media = Array.isArray(row.media) ? row.media[0] : row.media;
        const photoUrl = media ? urls.get(media.storage_path) : undefined;
        if (!photoUrl) return null;
        return {
          name: row.full_name,
          campus: row.campus,
          batch: isStudent ? row.cohort : null,
          role: isStudent ? null : row.role,
          instagram: row.instagram,
          instagram_url: `https://www.instagram.com/${row.instagram}/`,
          photo_url: photoUrl,
        };
      })
      .filter(Boolean);

    return response({ success: true, items, next_offset: offset + rows.length });
  }

  // ---------- MEDIA GALLERIES ----------
  if (!mediaPurposes[type]) {
    return response({ error: "Unknown gallery type." }, 400);
  }
  if (type === "campus" && !campus) {
    return response({ error: "Please choose a campus." }, 400);
  }
  if (type === "batch" && !cohort) {
    return response({ error: "Please choose a batch." }, 400);
  }

  let mediaQuery = supabase
    .from("media")
    .select("storage_path, bucket, caption, campus, cohort, created_at, media_type")
    .eq("moderation_status", "approved")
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
  const rows = (mediaRows || []) as any[];
  const urls = await signPaths(supabase, rows.map((row) => row.storage_path));

  const items = rows
    .map((row) => {
      const url = urls.get(row.storage_path);
      if (!url) return null;
      return {
        media_url: url,
        media_type: row.media_type,
        caption: row.caption,
        campus: row.campus,
        batch: row.cohort,
        created_at: row.created_at,
      };
    })
    .filter(Boolean);

  return response({ success: true, items, next_offset: offset + rows.length });
});
