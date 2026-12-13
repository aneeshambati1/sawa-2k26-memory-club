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

const ACTION_ROLES: Record<string, string[]> = {
  overview: ["super_admin", "registration_admin", "photo_moderator", "staff_coordinator", "gallery_manager"],
  registrations: ["super_admin", "registration_admin"],
  pending_media: ["super_admin", "photo_moderator", "gallery_manager", "staff_coordinator"],
  moderate_media: ["super_admin", "photo_moderator", "gallery_manager", "staff_coordinator"],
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

// deno-lint-ignore no-explicit-any
async function audit(supabase: any, userId: string, action: string, targetId: string | null, details: Record<string, unknown>) {
  const { error } = await supabase.from("admin_audit_log").insert({
    admin_user_id: userId,
    action,
    target_id: targetId,
    details,
  });
  if (error) console.error("Audit log failed:", error.message);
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
    const [students, staff, deletionPending, mediaPending, requestsPending, messagesPending, groupPending] =
      await Promise.all([
        countOf(supabase.from("participants").select("id", { count: "exact", head: true }).eq("participant_type", "Student").eq("status", "active")),
        countOf(supabase.from("participants").select("id", { count: "exact", head: true }).eq("participant_type", "Staff").eq("status", "active")),
        countOf(supabase.from("participants").select("id", { count: "exact", head: true }).eq("status", "deletion_requested")),
        countOf(supabase.from("media").select("id", { count: "exact", head: true }).eq("moderation_status", "pending")),
        countOf(supabase.from("deletion_requests").select("id", { count: "exact", head: true }).eq("status", "pending")),
        countOf(supabase.from("staff_messages").select("id", { count: "exact", head: true }).eq("status", "pending")),
        countOf(supabase.from("media").select("id", { count: "exact", head: true }).eq("purpose", "group").eq("moderation_status", "pending")),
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
        campuses: stats?.campuses || {},
      },
      your_role: role,
    });
  }

  // ---------- REGISTRATIONS ----------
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
      return response({ success: true, items: rows, next_offset: offset + rows.length });
    }

    // Secure CSV export — audited.
    const header = [
      "participant_code", "participant_type", "full_name", "campus",
      "level", "stream", "cohort", "role", "department",
      "phone", "instagram",
      "consent_gallery", "consent_contact", "consent_directory", "consent_common_gallery",
      "under_18", "guardian_name", "guardian_consent",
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
      .select("id, storage_path, purpose, media_type, caption, created_at, participant_id, participants(full_name, participant_code, participant_type)")
      .eq("moderation_status", "pending")
      .order("created_at", { ascending: true })
      .limit(60);

    if (isStaffCoordinator) query = query.in("purpose", ["staff_portrait", "staff_team"]);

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
    const urlByPath = new Map(
      (signed || []).map((item: { path: string; signedURL: string }) => [item.path, item.signedURL]),
    );

    const items = rows.map((row) => ({
      media_id: row.id,
      purpose: row.purpose,
      media_type: row.media_type,
      caption: row.caption,
      created_at: row.created_at,
      preview_url: urlByPath.get(row.storage_path) || null,
      participant_name: row.participants?.full_name || null,
      participant_code: row.participants?.participant_code || null,
      participant_type: row.participants?.participant_type || null,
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
      .select("id, purpose")
      .eq("id", mediaId)
      .maybeSingle();
    if (!media) return response({ error: "Media not found." }, 404);

    if (isStaffCoordinator && !["staff_portrait", "staff_team"].includes(media.purpose)) {
      return response({ error: "Staff coordinators can only moderate staff media." }, 403);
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

  // ---------- UPLOAD FEST / STAFF-TEAM MEDIA (multipart) ----------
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

    const isVideo = purpose === "fest_video";
    if (isVideo) {
      if (file.type !== "video/mp4") return response({ error: "Fest videos must be MP4." }, 400);
      if (file.size === 0 || file.size > 50 * 1024 * 1024) {
        return response({ error: "Videos must be smaller than 50 MB." }, 400);
      }
    } else {
      if (!photoTypes[file.type]) return response({ error: "Please choose a JPG, PNG, or WebP image." }, 400);
      if (file.size === 0 || file.size > 5 * 1024 * 1024) {
        return response({ error: "Photos must be smaller than 5 MB." }, 400);
      }
    }

    const mediaId = crypto.randomUUID();
    const extension = isVideo ? "mp4" : photoTypes[file.type];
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
      .select("id, caption, created_at, moderation_status, participants(full_name, participant_code), group_photo_members(approval_status)")
      .eq("purpose", "group")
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
      .select("id, status, participant_id, participants(participant_code, full_name)")
      .eq("id", requestId)
      .maybeSingle();
    if (!requestRow) return response({ error: "Request not found." }, 404);
    if (!["pending", "processing"].includes(requestRow.status)) {
      return response({ error: "This request was already processed." }, 409);
    }

    if (decision === "cancel") {
      await supabase
        .from("deletion_requests")
        .update({ status: "cancelled", processed_at: nowIso, processed_by: user.id })
        .eq("id", requestId);
      await supabase
        .from("participants")
        .update({ status: "active", deletion_requested_at: null })
        .eq("id", requestRow.participant_id);
      await audit(supabase, user.id, "process_deletion", requestId, { decision: "cancel" });
      return response({ success: true });
    }

    // COMPLETE: erase files, then the participant row (cascades all links).
    const { data: mediaRows } = await supabase
      .from("media")
      .select("storage_path")
      .eq("participant_id", requestRow.participant_id);
    const paths = (mediaRows || []).map((row: { storage_path: string }) => row.storage_path);

    for (let i = 0; i < paths.length; i += 100) {
      const chunk = paths.slice(i, i + 100);
      const { error: removeError } = await supabase.storage.from(BUCKET).remove(chunk);
      if (removeError) console.error("Deletion storage cleanup failed:", removeError.message);
    }

    // Audit FIRST: the audit log survives participant deletion.
    await audit(supabase, user.id, "process_deletion", requestId, {
      decision: "complete",
      // deno-lint-ignore no-explicit-any
      participant_code: (requestRow as any).participants?.participant_code,
      // deno-lint-ignore no-explicit-any
      participant_name: (requestRow as any).participants?.full_name,
      media_files_removed: paths.length,
    });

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

  // ---------- CONSENT HISTORY ----------
  if (action === "consent_history") {
    const code = cleanText(body.participant_code, 12);
    if (!code) return response({ error: "Please provide a participant ID." }, 400);

    const { data: participant } = await supabase
      .from("participants")
      .select("id, participant_code, full_name, consent_gallery, consent_contact, consent_directory, consent_common_gallery, consent_gallery_at, consent_contact_at, consent_directory_at, consent_common_gallery_at")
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

  // ---------- SET ADMIN ROLE (super admin only) ----------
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

    // Never remove the last super admin.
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
