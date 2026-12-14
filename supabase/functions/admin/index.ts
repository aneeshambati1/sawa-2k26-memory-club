import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const BUCKET = "memory-media";
const campuses = ["Benz Circle", "HT Line", "Novotel", "Edupugallu"];
const adminRoles = [
  "super_admin", "registration_admin", "photo_moderator",
  "staff_coordinator", "gallery_manager",
];
const knownCohorts = new Set([
  "NRG", "Mains", "Advanced",
  "MPC Long Term", "Bio Long Term",
  "Bio First Year Mains", "Bio Second Year Mains",
]);

const staffPurposes = ["staff_portrait", "staff_team"];

const ACTION_ROLES: Record<string, string[]> = {
  overview: ["super_admin", "registration_admin", "photo_moderator", "staff_coordinator", "gallery_manager"],
  registrations: ["super_admin", "registration_admin"],
  reissue_access: ["super_admin", "registration_admin"],
  pending_media: ["super_admin", "photo_moderator", "gallery_manager", "staff_coordinator"],
  moderate_media: ["super_admin", "photo_moderator", "gallery_manager", "staff_coordinator"],
  remove_media: ["super_admin", "photo_moderator", "gallery_manager", "staff_coordinator"],
  approved_media: ["super_admin", "photo_moderator", "gallery_manager", "staff_coordinator"],
  reports: ["super_admin", "photo_moderator", "gallery_manager"],
  resolve_report: ["super_admin", "photo_moderator", "gallery_manager"],
  storage_overview: ["super_admin", "registration_admin", "gallery_manager"],
  upload_settings: ["super_admin", "registration_admin", "photo_moderator", "staff_coordinator", "gallery_manager"],
  update_upload_settings: ["super_admin"],
  upload_fest_media: ["super_admin", "gallery_manager", "staff_coordinator"],
  group_overview: ["super_admin", "photo_moderator", "gallery_manager"],
  deletion_requests: ["super_admin", "registration_admin"],
  process_deletion: ["super_admin", "registration_admin"],
  consent_history: ["super_admin", "registration_admin"],
  staff_messages: ["super_admin", "staff_coordinator", "gallery_manager"],
  moderate_staff_message: ["super_admin", "staff_coordinator", "gallery_manager"],
  set_admin_role: ["super_admin"],
  export_registrations: ["super_admin", "registration_admin"],
  audit_log: ["super_admin"],
  purge_rate_limits: ["super_admin"],
};

const photoTypes: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

const videoTypes: Record<string, string> = {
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

function cleanText(value: unknown, maxLength: number): string | null {
  if (typeof value !== "string") return null;
  const cleaned = value.trim();
  if (!cleaned || cleaned.length > maxLength) return null;
  return cleaned;
}

async function sha256Hex(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

function randomManageToken(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  const base64 = btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
  return "sawa_mt_" + base64;
}

function mb(bytes: number): string {
  return `${Math.round(bytes / (1024 * 1024))} MB`;
}

// deno-lint-ignore no-explicit-any
async function audit(supabase: any, userId: string, action: string, targetId: string | null, details: Record<string, unknown>): Promise<boolean> {
  const { error } = await supabase.from("admin_audit_log").insert({
    admin_user_id: userId,
    action,
    target_id: targetId,
    details,
  });
  if (error) {
    console.error("Audit log failed:", error.message);
    return false;
  }
  return true;
}

// deno-lint-ignore no-explicit-any
async function countOf(query: any): Promise<number> {
  const { count, error } = await query;
  if (error) {
    console.error("Count failed:", error.message);
    return 0;
  }
  return count || 0;
}

function csvCell(value: unknown): string {
  const raw = value == null ? "" : String(value);
  const text = /^[\t\r\n ]*[=+\-@]/.test(raw) ? `'${raw}` : raw;
  return `"${text.replace(/"/g, '""')}"`;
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
async function refundUsage(supabase: any, participantId: string | null, bytes: number) {
  if (!participantId || bytes <= 0) return;
  const { data } = await supabase
    .from("storage_usage")
    .select("bytes_used, file_count")
    .eq("participant_id", participantId)
    .maybeSingle();
  if (!data) return;
  const { error } = await supabase
    .from("storage_usage")
    .update({
      bytes_used: Math.max(0, Number(data.bytes_used || 0) - bytes),
      file_count: Math.max(0, Number(data.file_count || 0) - 1),
      updated_at: new Date().toISOString(),
    })
    .eq("participant_id", participantId);
  if (error) console.error("Quota refund failed:", error.message);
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

  // ---------- AUTHENTICATION + ROLE ----------
  const authHeader = request.headers.get("authorization") || "";
  const token = authHeader.replace(/^Bearer\s+/i, "");
  if (!token) return response({ error: "Sign in required." }, 401);

  const { data: userData, error: userError } = await supabase.auth.getUser(token);
  if (userError || !userData?.user) {
    return response({ error: "Invalid or expired session. Please sign in again." }, 401);
  }
  const user = userData.user;

  const { data: roleRow } = await supabase
    .from("admin_roles")
    .select("role")
    .eq("user_id", user.id)
    .maybeSingle();
  if (!roleRow) {
    return response({ error: "You do not have admin access." }, 403);
  }
  const role = roleRow.role as string;

  // ---------- PARSE BODY ----------
  const contentType = request.headers.get("content-type") || "";
  let body: Record<string, unknown> = {};
  let form: FormData | null = null;

  if (contentType.includes("multipart/form-data")) {
    try {
      form = await request.formData();
      body = { action: String(form.get("action") || "") };
    } catch {
      return response({ error: "Invalid upload form." }, 400);
    }
  } else {
    try {
      body = await request.json();
    } catch {
      return response({ error: "Invalid JSON request." }, 400);
    }
  }

  const action = String(body.action || "");
  const allowedRoles = ACTION_ROLES[action];
  if (!allowedRoles) return response({ error: "Unknown admin action." }, 400);
  if (role !== "super_admin" && !allowedRoles.includes(role)) {
    return response({ error: "Your admin role can't perform this action." }, 403);
  }

  const nowIso = new Date().toISOString();
  const isStaffCoordinator = role === "staff_coordinator";

  // ---------- OVERVIEW ----------
  if (action === "overview") {
    const [
      students, staff, deletionPending, mediaPending, requestsPending,
      messagesPending, groupPending, reportsOpen, galleryPending,
      videosPending, removedMedia,
    ] = await Promise.all([
      countOf(supabase.from("participants").select("id", { count: "exact", head: true }).eq("participant_type", "Student").eq("status", "active")),
      countOf(supabase.from("participants").select("id", { count: "exact", head: true }).eq("participant_type", "Staff").eq("status", "active")),
      countOf(supabase.from("participants").select("id", { count: "exact", head: true }).eq("status", "deletion_requested")),
      countOf(supabase.from("media").select("id", { count: "exact", head: true }).eq("moderation_status", "pending").is("removed_at", null)),
      countOf(supabase.from("deletion_requests").select("id", { count: "exact", head: true }).eq("status", "pending")),
      countOf(supabase.from("staff_messages").select("id", { count: "exact", head: true }).eq("status", "pending")),
      countOf(supabase.from("media").select("id", { count: "exact", head: true }).eq("purpose", "group").eq("moderation_status", "pending").is("removed_at", null)),
      countOf(supabase.from("media_reports").select("id", { count: "exact", head: true }).in("status", ["open", "reviewing"])),
      countOf(supabase.from("media").select("id", { count: "exact", head: true }).in("purpose", ["gallery_photo", "gallery_video"]).eq("moderation_status", "pending").is("removed_at", null)),
      countOf(supabase.from("media").select("id", { count: "exact", head: true }).eq("media_type", "video").eq("moderation_status", "pending").is("removed_at", null)),
      countOf(supabase.from("media").select("id", { count: "exact", head: true }).not("removed_at", "is", null)),
    ]);

    const { data: stats } = await supabase.rpc("get_public_stats");

    return response({
      success: true,
      overview: {
        students, staff,
        deletion_requested_participants: deletionPending,
        media_pending: mediaPending,
        deletion_requests_pending: requestsPending,
        staff_messages_pending: messagesPending,
        group_media_pending: groupPending,
        reports_open: reportsOpen,
        gallery_pending: galleryPending,
        videos_pending: videosPending,
        media_removed: removedMedia,
        campuses: stats?.campuses || {},
      },
      your_role: role,
    });
  }

  // ---------- REGISTRATIONS + EXPORT ----------
  if (action === "registrations" || action === "export_registrations") {
    const type = cleanText(body.type, 10);
    const campus = cleanText(body.campus, 30);
    const status = cleanText(body.status, 25);
    const search = cleanText(body.search, 60)?.replace(/[,()%]/g, "") || null;
    const limit = action === "export_registrations" ? 5000 : Math.min(Math.max(Number(body.limit) || 50, 1), 100);
    const offset = Math.min(Math.max(Number(body.offset) || 0, 0), 100000);

    let query = supabase
      .from("participants")
      .select("*")
      .order("created_at", { ascending: false })
      .range(offset, offset + limit - 1);

    if (type && ["Student", "Staff"].includes(type)) query = query.eq("participant_type", type);
    if (campus && campuses.includes(campus)) query = query.eq("campus", campus);
    if (status && ["active", "deletion_requested", "deleted"].includes(status)) query = query.eq("status", status);
    if (search) query = query.or(`full_name.ilike.%${search}%,participant_code.ilike.%${search}%`);

    const { data, error } = await query;
    if (error) {
      console.error("Registrations query failed:", error.message);
      return response({ error: "Couldn't load registrations." }, 503);
    }
    const rows = data || [];

    if (action === "registrations") {
      // Never hand the manage-token hash to the browser.
      // deno-lint-ignore no-explicit-any
      const safe = (rows as any[]).map((row) => {
        const { manage_token_hash, ...rest } = row;
        void manage_token_hash;
        return rest;
      });
      return response({ success: true, items: safe, next_offset: offset + rows.length });
    }

    const header = [
      "participant_code", "participant_type", "full_name", "campus",
      "level", "stream", "cohort", "role", "department",
      "instagram",
      "consent_gallery", "consent_common_gallery", "consent_group",
      "consent_social", "consent_directory",
      "under_18", "minor_permission_confirmed",
      "status", "created_at",
    ];
    const lines = [header.join(",")];
    // deno-lint-ignore no-explicit-any
    for (const row of rows as any[]) {
      lines.push(header.map((key) => csvCell(row[key])).join(","));
    }
    await audit(supabase, user.id, "export_registrations", null, {
      rows: rows.length, filters: { type, campus, status, search },
    });

    return new Response(lines.join("\n"), {
      status: 200,
      headers: {
        ...corsHeaders,
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="sawa-registrations.csv"',
      },
    });
  }

  // ---------- PENDING MEDIA ----------
  if (action === "pending_media") {
    let query = supabase
      .from("media")
      .select("id, storage_path, purpose, media_type, mime_type, size_bytes, duration_seconds, batch_id, caption, campus, cohort, created_at, participant_id, participants(full_name, participant_code, participant_type, consent_common_gallery, consent_social)")
      .eq("moderation_status", "pending")
      .is("removed_at", null)
      .order("created_at", { ascending: true })
      .limit(60);

    if (isStaffCoordinator) query = query.in("purpose", staffPurposes);

    const { data, error } = await query;
    if (error) {
      console.error("Pending media query failed:", error.message);
      return response({ error: "Couldn't load the moderation queue." }, 503);
    }

    // deno-lint-ignore no-explicit-any
    const rows = (data || []) as any[];
    const { data: signed } = await supabase.storage
      .from(BUCKET)
      .createSignedUrls(rows.map((row) => row.storage_path), 600);
    const urlByPath = (signed || []).reduce((map, item) => {
      if (item.path && item.signedUrl) map.set(item.path, item.signedUrl);
      return map;
    }, new Map<string, string>());

    const items = rows.map((row) => ({
      media_id: row.id,
      purpose: row.purpose,
      media_type: row.media_type,
      mime_type: row.mime_type,
      size_bytes: Number(row.size_bytes || 0),
      duration_seconds: row.duration_seconds,
      batch_id: row.batch_id,
      caption: row.caption,
      campus: row.campus,
      batch: row.cohort,
      created_at: row.created_at,
      preview_url: urlByPath.get(row.storage_path) || null,
      participant_name: row.participants?.full_name || null,
      participant_code: row.participants?.participant_code || null,
      participant_type: row.participants?.participant_type || null,
      has_gallery_consent: row.participants?.consent_common_gallery === true,
      has_social_consent: row.participants?.consent_social === true,
    }));

    return response({ success: true, items });
  }

  // ---------- APPROVED MEDIA (for removal) ----------
  if (action === "approved_media") {
    let query = supabase
      .from("media")
      .select("id, storage_path, purpose, media_type, caption, created_at, size_bytes, participant_id, participants(full_name, participant_code)")
      .eq("moderation_status", "approved")
      .is("removed_at", null)
      .order("created_at", { ascending: false })
      .limit(60);

    if (isStaffCoordinator) query = query.in("purpose", staffPurposes);

    const { data, error } = await query;
    if (error) {
      console.error("Approved media query failed:", error.message);
      return response({ error: "Couldn't load published media." }, 503);
    }

    // deno-lint-ignore no-explicit-any
    const rows = (data || []) as any[];
    const { data: signed } = await supabase.storage
      .from(BUCKET)
      .createSignedUrls(rows.map((row) => row.storage_path), 600);
    const urlByPath = (signed || []).reduce((map, item) => {
      if (item.path && item.signedUrl) map.set(item.path, item.signedUrl);
      return map;
    }, new Map<string, string>());

    const { data: reportCounts } = await supabase
      .from("media_reports")
      .select("media_id")
      .in("status", ["open", "reviewing"])
      .in("media_id", rows.map((row) => row.id));
    const openByMedia = new Map<string, number>();
    // deno-lint-ignore no-explicit-any
    for (const r of (reportCounts || []) as any[]) {
      openByMedia.set(r.media_id, (openByMedia.get(r.media_id) || 0) + 1);
    }

    const items = rows.map((row) => ({
      media_id: row.id,
      purpose: row.purpose,
      media_type: row.media_type,
      caption: row.caption,
      created_at: row.created_at,
      size_bytes: Number(row.size_bytes || 0),
      preview_url: urlByPath.get(row.storage_path) || null,
      participant_name: row.participants?.full_name || null,
      participant_code: row.participants?.participant_code || null,
      open_reports: openByMedia.get(row.id) || 0,
    }));

    return response({ success: true, items });
  }

  // ---------- MODERATE MEDIA ----------
  if (action === "moderate_media") {
    const mediaId = cleanText(body.media_id, 40);
    const decision = String(body.decision || "");
    const reason = body.reason == null ? null : cleanText(body.reason, 300);

    if (!mediaId || !["approve", "reject"].includes(decision)) {
      return response({ error: "Please provide a media item and a valid decision." }, 400);
    }

    const { data: media } = await supabase
      .from("media")
      .select("id, purpose, removed_at, participant_id, participants(consent_common_gallery, consent_gallery)")
      .eq("id", mediaId)
      .maybeSingle();
    if (!media) return response({ error: "Media not found." }, 404);
    if (media.removed_at) return response({ error: "This item was already removed." }, 409);

    if (isStaffCoordinator && !staffPurposes.includes(media.purpose)) {
      return response({ error: "Staff coordinators can only moderate staff media." }, 403);
    }

    // Participant-uploaded fest media needs the separate fest-gallery opt-in.
    // Common Gallery membership/portrait consent is not interchangeable with this.
    if (decision === "approve" && ["gallery_photo", "gallery_video"].includes(media.purpose)) {
      // deno-lint-ignore no-explicit-any
      const owner = (media as any).participants;
      const consented = owner?.consent_gallery === true;
      if (!consented) {
        return response({
          error: "This person hasn't given gallery publication consent. Ask them to enable it in My Memories first.",
        }, 409);
      }
    }

    const { error: updateError } = await supabase
      .from("media")
      .update({
        moderation_status: decision === "approve" ? "approved" : "rejected",
        reviewed_by: user.id,
        reviewed_at: nowIso,
        rejection_reason: decision === "reject" ? reason : null,
      })
      .eq("id", mediaId);

    if (updateError) {
      console.error("Moderation update failed:", updateError.message);
      return response({ error: "Couldn't save the moderation decision." }, 500);
    }

    await audit(supabase, user.id, "moderate_media", mediaId, { decision, reason });
    return response({ success: true });
  }

  // ---------- REMOVE PUBLISHED MEDIA ----------
  if (action === "remove_media") {
    const mediaId = cleanText(body.media_id, 40);
    const reason = body.reason == null ? null : cleanText(body.reason, 300);
    if (!mediaId) return response({ error: "Please choose an item to remove." }, 400);

    const { data: media } = await supabase
      .from("media")
      .select("id, purpose, storage_path, size_bytes, participant_id, removed_at")
      .eq("id", mediaId)
      .maybeSingle();
    if (!media) return response({ error: "Media not found." }, 404);
    if (media.removed_at) return response({ error: "This item was already removed." }, 409);

    if (isStaffCoordinator && !staffPurposes.includes(media.purpose)) {
      return response({ error: "Staff coordinators can only remove staff media." }, 403);
    }

    const { error: storageError } = await supabase.storage.from(BUCKET).remove([media.storage_path]);
    if (storageError) {
      console.error("Removal storage cleanup failed:", storageError.message);
      return response({ error: "The file could not be removed from storage. Nothing was marked as removed; please retry." }, 500);
    }

    const { error: updateError } = await supabase
      .from("media")
      .update({
        removed_at: nowIso,
        removed_by: user.id,
        removal_reason: reason,
        moderation_status: "rejected",
        reviewed_by: user.id,
        reviewed_at: nowIso,
      })
      .eq("id", mediaId);
    if (updateError) {
      console.error("Media removal failed:", updateError.message);
      return response({ error: "Couldn't remove this item." }, 500);
    }

    await refundUsage(supabase, media.participant_id, Number(media.size_bytes || 0));

    await supabase
      .from("media_reports")
      .update({
        status: "resolved",
        reviewed_by: user.id,
        reviewed_at: nowIso,
        resolution: "media_removed",
      })
      .eq("media_id", mediaId)
      .in("status", ["open", "reviewing"]);

    await audit(supabase, user.id, "remove_media", mediaId, { reason });
    return response({ success: true });
  }

  // ---------- REPORTS QUEUE ----------
  if (action === "reports") {
    const status = cleanText(body.status, 15) || "open";
    if (!["open", "reviewing", "resolved", "dismissed"].includes(status)) {
      return response({ error: "Unknown report status." }, 400);
    }

    const { data, error } = await supabase
      .from("media_reports")
      .select("id, media_id, reason, details, status, created_at, reviewed_at, resolution, media(id, storage_path, purpose, media_type, caption, moderation_status, removed_at, participants(full_name, participant_code))")
      .eq("status", status)
      .order("created_at", { ascending: true })
      .limit(100);

    if (error) {
      console.error("Reports query failed:", error.message);
      return response({ error: "Couldn't load reports." }, 503);
    }

    // deno-lint-ignore no-explicit-any
    const rows = (data || []) as any[];
    const paths = rows.map((row) => row.media?.storage_path).filter(Boolean);
    const { data: signed } = await supabase.storage
      .from(BUCKET)
      .createSignedUrls([...new Set(paths)], 600);
    const urlByPath = (signed || []).reduce((map, item) => {
      if (item.path && item.signedUrl) map.set(item.path, item.signedUrl);
      return map;
    }, new Map<string, string>());

    const items = rows.map((row) => ({
      report_id: row.id,
      media_id: row.media_id,
      reason: row.reason,
      details: row.details,
      status: row.status,
      created_at: row.created_at,
      reviewed_at: row.reviewed_at,
      resolution: row.resolution,
      preview_url: row.media ? urlByPath.get(row.media.storage_path) || null : null,
      media_type: row.media?.media_type || null,
      purpose: row.media?.purpose || null,
      caption: row.media?.caption || null,
      moderation_status: row.media?.moderation_status || null,
      already_removed: Boolean(row.media?.removed_at),
      participant_name: row.media?.participants?.full_name || null,
      participant_code: row.media?.participants?.participant_code || null,
    }));

    return response({ success: true, items });
  }

  // ---------- RESOLVE A REPORT ----------
  if (action === "resolve_report") {
    const reportId = cleanText(body.report_id, 40);
    const decision = String(body.decision || "");
    const resolution = body.resolution == null ? null : cleanText(body.resolution, 300);

    if (!reportId || !["review", "dismiss", "remove"].includes(decision)) {
      return response({ error: "Please provide a report and a valid decision." }, 400);
    }

    const { data: report } = await supabase
      .from("media_reports")
      .select("id, media_id, status, media(id, purpose, storage_path, size_bytes, participant_id, removed_at)")
      .eq("id", reportId)
      .maybeSingle();
    if (!report) return response({ error: "Report not found." }, 404);
    if (["resolved", "dismissed"].includes(report.status)) {
      return response({ error: "This report was already handled." }, 409);
    }
    if (decision === "review" && report.status !== "open") {
      return response({ error: "Only an open report can be moved into review." }, 409);
    }

    // deno-lint-ignore no-explicit-any
    const media = (report as any).media;

    if (decision === "remove" && media && !media.removed_at) {
      if (isStaffCoordinator && !staffPurposes.includes(media.purpose)) {
        return response({ error: "Staff coordinators can only remove staff media." }, 403);
      }
      const { error: storageError } = await supabase.storage.from(BUCKET).remove([media.storage_path]);
      if (storageError) {
        console.error("Report removal storage cleanup failed:", storageError.message);
        return response({ error: "The reported file could not be removed from storage. The report is still open; please retry." }, 500);
      }

      const { error: mediaError } = await supabase
        .from("media")
        .update({
          removed_at: nowIso,
          removed_by: user.id,
          removal_reason: resolution || "removed_after_report",
          moderation_status: "rejected",
          reviewed_by: user.id,
          reviewed_at: nowIso,
        })
        .eq("id", media.id);
      if (mediaError) {
        console.error("Report media removal failed:", mediaError.message);
        return response({ error: "Couldn't remove the reported item." }, 500);
      }
      await refundUsage(supabase, media.participant_id, Number(media.size_bytes || 0));
    }

    const { error: reportError } = await supabase
      .from("media_reports")
      .update({
        status: decision === "review" ? "reviewing" : decision === "remove" ? "resolved" : "dismissed",
        reviewed_by: user.id,
        reviewed_at: nowIso,
        resolution: resolution || (decision === "remove" ? "media_removed" : decision === "review" ? "under_review" : "no_action_needed"),
      })
      .eq("id", reportId);
    if (reportError) {
      console.error("Report update failed:", reportError.message);
      return response({ error: "Couldn't save the report decision." }, 500);
    }

    // Close every other open report on the same item when it was removed.
    if (decision === "remove") {
      await supabase
        .from("media_reports")
        .update({
          status: "resolved",
          reviewed_by: user.id,
          reviewed_at: nowIso,
          resolution: "media_removed",
        })
        .eq("media_id", report.media_id)
        .in("status", ["open", "reviewing"]);
    }

    await audit(supabase, user.id, decision === "review" ? "review_report" : "resolve_report", reportId, { decision, resolution });
    return response({ success: true, status: decision === "review" ? "reviewing" : decision === "remove" ? "resolved" : "dismissed" });
  }

  // ---------- STORAGE OVERVIEW ----------
  if (action === "storage_overview") {
    const settings = await loadSettings(supabase);

    const { data, error } = await supabase
      .from("storage_usage")
      .select("participant_id, bytes_used, file_count, updated_at, participants(full_name, participant_code, campus, participant_type)")
      .order("bytes_used", { ascending: false })
      .limit(100);

    if (error) {
      console.error("Storage overview failed:", error.message);
      return response({ error: "Couldn't load storage usage." }, 503);
    }

    // deno-lint-ignore no-explicit-any
    const rows = (data || []) as any[];
    const totalBytes = rows.reduce((n, row) => n + Number(row.bytes_used || 0), 0);
    const totalFiles = rows.reduce((n, row) => n + Number(row.file_count || 0), 0);

    const items = rows.map((row) => ({
      participant_code: row.participants?.participant_code || null,
      participant_name: row.participants?.full_name || null,
      campus: row.participants?.campus || null,
      participant_type: row.participants?.participant_type || null,
      bytes_used: Number(row.bytes_used || 0),
      file_count: Number(row.file_count || 0),
      quota_bytes: settings.participant_quota_bytes,
      percent: settings.participant_quota_bytes > 0
        ? Math.round((Number(row.bytes_used || 0) / settings.participant_quota_bytes) * 100)
        : 0,
      updated_at: row.updated_at,
    }));

    return response({
      success: true,
      totals: { bytes_used: totalBytes, file_count: totalFiles },
      quota_bytes: settings.participant_quota_bytes,
      items,
    });
  }

  // ---------- UPLOAD SETTINGS ----------
  if (action === "upload_settings") {
    const settings = await loadSettings(supabase);
    return response({ success: true, settings });
  }

  if (action === "update_upload_settings") {
    // deno-lint-ignore no-explicit-any
    const updates: Record<string, any> = { updated_at: nowIso };

    const numericFields: Array<[string, number, number]> = [
      ["max_photo_bytes", 1024, 209715200],
      ["max_video_bytes", 1024, 209715200],
      ["max_files_per_batch", 1, 10],
      ["max_video_seconds", 5, 3600],
      ["participant_quota_bytes", 1048576, 21474836480],
    ];

    for (const [field, min, max] of numericFields) {
      if (!(field in body)) continue;
      const value = Number(body[field]);
      if (!Number.isFinite(value) || value < min || value > max) {
        return response({ error: `${field} must be between ${min} and ${max}.` }, 400);
      }
      updates[field] = Math.round(value);
    }

    if ("allowed_photo_types" in body) {
      const list = Array.isArray(body.allowed_photo_types) ? body.allowed_photo_types.map(String) : [];
      const valid = list.filter((t) => Object.prototype.hasOwnProperty.call(photoTypes, t));
      if (valid.length === 0) return response({ error: "Choose at least one photo format." }, 400);
      updates.allowed_photo_types = valid;
    }

    if ("allowed_video_types" in body) {
      const list = Array.isArray(body.allowed_video_types) ? body.allowed_video_types.map(String) : [];
      const valid = list.filter((t) => Object.prototype.hasOwnProperty.call(videoTypes, t));
      if (valid.length === 0) return response({ error: "Choose at least one video format." }, 400);
      updates.allowed_video_types = valid;
    }

    const { error } = await supabase
      .from("upload_settings")
      .update(updates)
      .eq("id", 1);
    if (error) {
      console.error("Upload settings update failed:", error.message);
      return response({ error: "Couldn't save the upload limits." }, 500);
    }

    await audit(supabase, user.id, "update_upload_settings", null, updates);
    const settings = await loadSettings(supabase);
    return response({ success: true, settings });
  }

  // ---------- UPLOAD FEST / STAFF-TEAM MEDIA ----------
  if (action === "upload_fest_media") {
    if (!form) return response({ error: "This action requires a file upload." }, 400);

    const purpose = String(form.get("purpose") || "");
    if (!["fest_photo", "fest_video", "staff_team"].includes(purpose)) {
      return response({ error: "Unknown media purpose." }, 400);
    }
    if (isStaffCoordinator && purpose !== "staff_team") {
      return response({ error: "Staff coordinators can only upload staff team media." }, 403);
    }

    const campus = form.get("campus") ? String(form.get("campus")) : null;
    const cohort = form.get("cohort") ? String(form.get("cohort")) : null;
    const caption = form.get("caption") ? cleanText(form.get("caption"), 200) : null;

    if (campus && !campuses.includes(campus)) {
      return response({ error: "Unknown campus." }, 400);
    }
    if (cohort && !knownCohorts.has(cohort)) {
      return response({ error: "Unknown batch." }, 400);
    }

    const file = form.get("file");
    if (!(file instanceof File)) return response({ error: "Please attach a file." }, 400);

    const settings = await loadSettings(supabase);
    const isVideo = purpose === "fest_video";

    if (isVideo) {
      if (!settings.allowed_video_types.includes(file.type) || !videoTypes[file.type]) {
        return response({ error: "Please choose an MP4, WebM or MOV video." }, 400);
      }
      if (file.size === 0 || file.size > settings.max_video_bytes) {
        return response({ error: `Videos must be smaller than ${mb(settings.max_video_bytes)}.` }, 400);
      }
    } else {
      if (!settings.allowed_photo_types.includes(file.type) || !photoTypes[file.type]) {
        return response({ error: "Please choose a JPG, PNG, or WebP image." }, 400);
      }
      if (file.size === 0 || file.size > settings.max_photo_bytes) {
        return response({ error: `Photos must be smaller than ${mb(settings.max_photo_bytes)}.` }, 400);
      }
    }

    const mediaId = crypto.randomUUID();
    const extension = isVideo ? videoTypes[file.type] : photoTypes[file.type];
    const folder = purpose === "staff_team" ? "staff-team" : "fest";
    const storagePath = `${folder}/${mediaId}.${extension}`;
    const bytes = new Uint8Array(await file.arrayBuffer());

    const { error: uploadError } = await supabase.storage
      .from(BUCKET)
      .upload(storagePath, bytes, { contentType: file.type, upsert: false });
    if (uploadError) {
      console.error("Fest upload failed:", uploadError.message);
      return response({ error: "Couldn't store the file. Please try again." }, 500);
    }

    // Admin uploads are trusted: published immediately, attribution recorded.
    const { error: insertError } = await supabase.from("media").insert({
      id: mediaId,
      participant_id: null,
      storage_path: storagePath,
      bucket: BUCKET,
      media_type: isVideo ? "video" : "photo",
      purpose,
      moderation_status: "approved",
      campus,
      cohort,
      caption,
      size_bytes: file.size,
      mime_type: file.type,
      reviewed_by: user.id,
      reviewed_at: nowIso,
    });
    if (insertError) {
      console.error("Fest media insert failed:", insertError.message);
      await supabase.storage.from(BUCKET).remove([storagePath]);
      return response({ error: "Couldn't save the media record." }, 500);
    }

    await audit(supabase, user.id, "upload_fest_media", mediaId, { purpose, campus, cohort });
    return response({ success: true, media_id: mediaId }, 201);
  }

  // ---------- GROUP OVERVIEW ----------
  if (action === "group_overview") {
    const { data, error } = await supabase
      .from("media")
      .select("id, caption, created_at, moderation_status, removed_at, participants(full_name, participant_code), group_photo_members(approval_status)")
      .eq("purpose", "group")
      .is("removed_at", null)
      .order("created_at", { ascending: false })
      .limit(60);

    if (error) {
      console.error("Group overview failed:", error.message);
      return response({ error: "Couldn't load group photos." }, 503);
    }

    // deno-lint-ignore no-explicit-any
    const items = (data || []).map((row: any) => {
      const members = row.group_photo_members || [];
      return {
        media_id: row.id,
        caption: row.caption,
        created_at: row.created_at,
        moderation_status: row.moderation_status,
        uploaded_by: row.participants?.full_name || null,
        uploader_code: row.participants?.participant_code || null,
        // deno-lint-ignore no-explicit-any
        approved: members.filter((m: any) => m.approval_status === "approved").length,
        // deno-lint-ignore no-explicit-any
        pending: members.filter((m: any) => m.approval_status === "pending").length,
        // deno-lint-ignore no-explicit-any
        rejected: members.filter((m: any) => m.approval_status === "rejected").length,
      };
    });

    return response({ success: true, items });
  }

  // ---------- DELETION REQUESTS ----------
  if (action === "deletion_requests") {
    const status = cleanText(body.status, 15) || "pending";
    if (!["pending", "processing", "completed", "cancelled"].includes(status)) {
      return response({ error: "Unknown request status." }, 400);
    }

    const { data, error } = await supabase
      .from("deletion_requests")
      .select("id, reason, status, requested_at, participants(full_name, participant_code, campus, participant_type)")
      .eq("status", status)
      .order("requested_at", { ascending: true })
      .limit(100);

    if (error) {
      console.error("Deletion requests query failed:", error.message);
      return response({ error: "Couldn't load deletion requests." }, 503);
    }
    return response({ success: true, items: data || [] });
  }

  // ---------- PROCESS DELETION ----------
  if (action === "process_deletion") {
    const requestId = cleanText(body.request_id, 40);
    const decision = String(body.decision || "");
    if (!requestId || !["complete", "cancel"].includes(decision)) {
      return response({ error: "Please provide a request and a valid decision." }, 400);
    }

    const { data: requestRow } = await supabase
      .from("deletion_requests")
      .select("id, status, processed_at, processed_by, participant_id, participants(participant_code, full_name, status, deletion_requested_at)")
      .eq("id", requestId)
      .maybeSingle();
    if (!requestRow) return response({ error: "Request not found." }, 404);
    if (!["pending", "processing"].includes(requestRow.status)) {
      return response({ error: "This request was already processed." }, 409);
    }

    if (decision === "cancel") {
      const { error: requestUpdateError } = await supabase
        .from("deletion_requests")
        .update({ status: "cancelled", processed_at: nowIso, processed_by: user.id })
        .eq("id", requestId);
      if (requestUpdateError) {
        console.error("Deletion cancellation request update failed:", requestUpdateError.message);
        return response({ error: "Couldn't cancel the deletion request. Please retry." }, 503);
      }

      const { error: participantUpdateError } = await supabase
        .from("participants")
        .update({ status: "active", deletion_requested_at: null })
        .eq("id", requestRow.participant_id);
      if (participantUpdateError) {
        console.error("Deletion cancellation participant update failed:", participantUpdateError.message);
        const { error: rollbackError } = await supabase.from("deletion_requests")
          .update({
            status: requestRow.status,
            processed_at: requestRow.processed_at,
            processed_by: requestRow.processed_by,
          }).eq("id", requestId);
        if (rollbackError) console.error("Deletion cancellation rollback failed:", rollbackError.message);
        return response({ error: "Couldn't restore the participant's registration. The deletion request was left unchanged where possible; retry or contact the super admin." }, 503);
      }

      const auditSaved = await audit(supabase, user.id, "process_deletion", requestId, { decision: "cancel" });
      if (!auditSaved) {
        // deno-lint-ignore no-explicit-any
        const previousParticipant = (requestRow as any).participants;
        const { error: participantRollbackError } = await supabase.from("participants")
          .update({
            status: previousParticipant?.status || "deletion_requested",
            deletion_requested_at: previousParticipant?.deletion_requested_at || nowIso,
          }).eq("id", requestRow.participant_id);
        if (participantRollbackError) console.error("Participant cancellation rollback failed:", participantRollbackError.message);
        const { error: requestRollbackError } = await supabase.from("deletion_requests")
          .update({
            status: requestRow.status,
            processed_at: requestRow.processed_at,
            processed_by: requestRow.processed_by,
          }).eq("id", requestId);
        if (requestRollbackError) console.error("Request cancellation rollback failed:", requestRollbackError.message);
        return response({ error: "The cancellation could not be audited, so it was not confirmed. Please retry." }, 503);
      }
      return response({ success: true });
    }

    const { data: mediaRows } = await supabase
      .from("media")
      .select("storage_path")
      .eq("participant_id", requestRow.participant_id);
    const paths = (mediaRows || []).map((row: { storage_path: string }) => row.storage_path);

    for (let i = 0; i < paths.length; i += 100) {
      const chunk = paths.slice(i, i + 100);
      const { error: removeError } = await supabase.storage.from(BUCKET).remove(chunk);
      if (removeError) {
        console.error("Deletion storage cleanup failed:", removeError.message);
        return response({ error: "Some files could not be removed from storage. Your record has not been erased; please retry the deletion." }, 500);
      }
    }

    // Audit FIRST: the audit log survives participant deletion.
    const auditSaved = await audit(supabase, user.id, "process_deletion", requestId, {
      decision: "complete",
      // deno-lint-ignore no-explicit-any
      participant_code: (requestRow as any).participants?.participant_code,
      // deno-lint-ignore no-explicit-any
      participant_name: (requestRow as any).participants?.full_name,
      media_files_removed: paths.length,
    });
    if (!auditSaved) {
      return response({ error: "The deletion could not be audited, so the participant record was not erased. Please retry." }, 503);
    }

    const { error: deleteError } = await supabase
      .from("participants")
      .delete()
      .eq("id", requestRow.participant_id);
    if (deleteError) {
      console.error("Participant deletion failed:", deleteError.message);
      return response({ error: "Couldn't complete the deletion. Please try again." }, 500);
    }

    return response({ success: true, media_files_removed: paths.length });
  }

  // ---------- REISSUE A LOST PARTICIPANT PASS ----------
  if (action === "reissue_access") {
    const code = cleanText(body.participant_code, 20)?.toUpperCase() || "";
    const verificationNote = cleanText(body.verification_note, 300);
    if (!/^SAWA-(?:[A-HJ-NP-Z2-9]{6}|[0-9]{6,})$/.test(code)) {
      return response({ error: "Enter a valid participant ID." }, 400);
    }
    if (!verificationNote || verificationNote.length < 12) {
      return response({ error: "Record how the participant's identity was verified (at least 12 characters)." }, 400);
    }

    const { data: participant, error: participantError } = await supabase
      .from("participants")
      .select("id, participant_code, full_name, participant_type, status, manage_token_hash")
      .eq("participant_code", code)
      .maybeSingle();

    if (participantError) {
      console.error("Pass recovery lookup failed:", participantError.message);
      return response({ error: "Couldn't look up this participant right now." }, 503);
    }
    if (!participant) return response({ error: "No participant was found with that ID." }, 404);
    if (participant.status !== "active") {
      return response({ error: "A new pass can't be issued while this record is not active." }, 409);
    }
    if (!participant.manage_token_hash) {
      return response({ error: "This record has no active pass credential to replace. Please escalate to the super admin." }, 409);
    }

    const previousHash = participant.manage_token_hash;
    const newToken = randomManageToken();
    const newHash = await sha256Hex(newToken);

    const { data: updated, error: updateError } = await supabase
      .from("participants")
      .update({ manage_token_hash: newHash, updated_at: nowIso })
      .eq("id", participant.id)
      .eq("manage_token_hash", previousHash)
      .eq("status", "active")
      .select("id")
      .maybeSingle();

    if (updateError || !updated) {
      if (updateError) console.error("Pass reissue update failed:", updateError.message);
      return response({ error: "The participant pass changed while this request was being processed. Reload and try again." }, 409);
    }

    // The recovery action is audited before the one-time secret is revealed.
    // Never put the replacement token or its hash in the audit log.
    const { error: auditError } = await supabase.from("admin_audit_log").insert({
      admin_user_id: user.id,
      action: "reissue_participant_access",
      target_id: participant.id,
      details: {
        participant_code: participant.participant_code,
        verification_note: verificationNote,
        previous_credential_replaced: true,
      },
    });

    if (auditError) {
      console.error("Pass reissue audit failed:", auditError.message);
      const { error: rollbackError } = await supabase
        .from("participants")
        .update({ manage_token_hash: previousHash, updated_at: nowIso })
        .eq("id", participant.id)
        .eq("manage_token_hash", newHash);
      if (rollbackError) console.error("Pass reissue rollback failed:", rollbackError.message);
      return response({ error: "The recovery action couldn't be audited, so the new pass was not released. Please retry or contact the super admin." }, 503);
    }

    return response({
      success: true,
      participant_code: participant.participant_code,
      participant_name: participant.full_name,
      participant_type: participant.participant_type,
      secret_token: newToken,
      message: "The previous secret token is now invalid. Save or hand over this new pass securely.",
    });
  }

  // ---------- CONSENT HISTORY ----------
  if (action === "consent_history") {
    const code = cleanText(body.participant_code, 20);
    if (!code) return response({ error: "Please provide a participant ID." }, 400);

    const { data: participant } = await supabase
      .from("participants")
      .select("id, participant_code, full_name, consent_gallery, consent_common_gallery, consent_group, consent_social, consent_directory, consent_gallery_at, consent_common_gallery_at, consent_group_at, consent_social_at, consent_directory_at")
      .eq("participant_code", code)
      .maybeSingle();
    if (!participant) return response({ error: "Participant not found." }, 404);

    const { data: events } = await supabase
      .from("consent_events")
      .select("consent_type, granted, created_at")
      .eq("participant_id", participant.id)
      .order("created_at", { ascending: false })
      .limit(100);

    return response({ success: true, participant, events: events || [] });
  }

  // ---------- STAFF MESSAGES ----------
  if (action === "staff_messages") {
    const { data, error } = await supabase
      .from("staff_messages")
      .select("id, author_name, message, created_at, participants(full_name, participant_code, campus)")
      .eq("status", "pending")
      .order("created_at", { ascending: true })
      .limit(100);

    if (error) {
      console.error("Staff messages query failed:", error.message);
      return response({ error: "Couldn't load staff messages." }, 503);
    }
    return response({ success: true, items: data || [] });
  }

  if (action === "moderate_staff_message") {
    const messageId = cleanText(body.message_id, 40);
    const decision = String(body.decision || "");
    if (!messageId || !["approve", "reject"].includes(decision)) {
      return response({ error: "Please provide a message and a valid decision." }, 400);
    }

    const { error: updateError } = await supabase
      .from("staff_messages")
      .update({
        status: decision === "approve" ? "approved" : "rejected",
        reviewed_by: user.id,
        reviewed_at: nowIso,
      })
      .eq("id", messageId);
    if (updateError) {
      console.error("Staff message moderation failed:", updateError.message);
      return response({ error: "Couldn't save the decision." }, 500);
    }

    await audit(supabase, user.id, "moderate_staff_message", messageId, { decision });
    return response({ success: true });
  }

  // ---------- SET ADMIN ROLE ----------
  if (action === "set_admin_role") {
    const targetId = cleanText(body.user_id, 40);
    const newRole = body.role == null ? null : cleanText(body.role, 25);
    if (!targetId) return response({ error: "Please provide a user ID." }, 400);
    if (newRole && !adminRoles.includes(newRole)) {
      return response({ error: "Unknown admin role." }, 400);
    }

    if (newRole) {
      const { data: targetUser, error: targetError } = await supabase.auth.admin.getUserById(targetId);
      if (targetError || !targetUser?.user) {
        return response({ error: "That auth user doesn't exist. Create them in Authentication first." }, 404);
      }
    }

    const { data: current } = await supabase
      .from("admin_roles")
      .select("role")
      .eq("user_id", targetId)
      .maybeSingle();

    if (current?.role === "super_admin" && newRole !== "super_admin") {
      const { count } = await supabase
        .from("admin_roles")
        .select("user_id", { count: "exact", head: true })
        .eq("role", "super_admin");
      if ((count || 0) <= 1) {
        return response({ error: "You can't remove the last super admin." }, 400);
      }
    }

    if (newRole) {
      const { error: upsertError } = await supabase
        .from("admin_roles")
        .upsert({ user_id: targetId, role: newRole, created_by: user.id }, { onConflict: "user_id" });
      if (upsertError) {
        console.error("Role upsert failed:", upsertError.message);
        return response({ error: "Couldn't set the role." }, 500);
      }
    } else {
      const { error: deleteError } = await supabase
        .from("admin_roles")
        .delete()
        .eq("user_id", targetId);
      if (deleteError) {
        console.error("Role delete failed:", deleteError.message);
        return response({ error: "Couldn't remove the role." }, 500);
      }
    }

    await audit(supabase, user.id, "set_admin_role", targetId, { role: newRole });
    return response({ success: true });
  }

  // ---------- AUDIT LOG ----------
  if (action === "audit_log") {
    const { data, error } = await supabase
      .from("admin_audit_log")
      .select("id, admin_user_id, action, target_id, details, created_at")
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) {
      console.error("Audit query failed:", error.message);
      return response({ error: "Couldn't load the audit log." }, 503);
    }
    return response({ success: true, items: data || [] });
  }

  // ---------- PURGE RATE LIMITS ----------
  if (action === "purge_rate_limits") {
    const { error } = await supabase.rpc("purge_old_rate_limits");
    if (error) {
      console.error("Purge failed:", error.message);
      return response({ error: "Couldn't purge old rate limits." }, 500);
    }
    await audit(supabase, user.id, "purge_rate_limits", null, {});
    return response({ success: true });
  }

  return response({ error: "Unknown admin action." }, 400);
});
