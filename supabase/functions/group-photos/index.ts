import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const BUCKET = "memory-media";
const CODE_PATTERN = /^SAWA-([A-HJ-NP-Z2-9]{6}|[0-9]{6,})$/;
const TOKEN_PATTERN = /^sawa_mt_[A-Za-z0-9_-]{32}$/;
const DEFAULT_MAX_PHOTO_BYTES = 52428800;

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

function mb(bytes: number): string {
  return `${Math.round(bytes / (1024 * 1024))} MB`;
}

async function sha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  const connecting = request.headers.get("cf-connecting-ip");
  return forwarded?.split(",")[0]?.trim() || connecting || "unknown";
}

// deno-lint-ignore no-explicit-any
async function findParticipant(supabase: any, code: unknown, token: unknown) {
  if (typeof code !== "string" || !CODE_PATTERN.test(code)) return null;
  if (typeof token !== "string" || !TOKEN_PATTERN.test(token)) return null;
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
async function resolveCodes(supabase: any, codes: string[], excludeId: string) {
  const unique = [...new Set(codes.filter(Boolean))];
  for (const code of unique) {
    if (!CODE_PATTERN.test(code)) {
      return { error: `Invalid participant ID format: ${code}`, unknown_codes: [], people: [], unavailable: [] };
    }
  }
  if (unique.length === 0) return { people: [], unavailable: [], unknown_codes: [] };

  const { data, error } = await supabase
    .from("participants")
    .select("id, participant_code, full_name, consent_group")
    .in("participant_code", unique)
    .eq("status", "active");

  if (error) {
    console.error("Code lookup failed:", error.message);
    return { error: "Couldn't look up those participant IDs.", unknown_codes: [], people: [], unavailable: [] };
  }

  // deno-lint-ignore no-explicit-any
  const byCode = new Map<string, any>((data || []).map((r: any) => [r.participant_code, r]));
  const unknown = unique.filter((code) => !byCode.has(code));
  if (unknown.length > 0) {
    return {
      error: "Some participant IDs were not found.",
      unknown_codes: unknown,
      people: [],
      unavailable: [],
    };
  }

  // deno-lint-ignore no-explicit-any
  const people: any[] = [];
  const unavailable: string[] = [];
  for (const code of unique) {
    const row = byCode.get(code);
    if (row.id === excludeId) continue;
    if (row.consent_group !== true) {
      unavailable.push(code);
      continue;
    }
    people.push(row);
  }
  return { people, unavailable, unknown_codes: [] };
}

// deno-lint-ignore no-explicit-any
async function maxPhotoBytes(supabase: any) {
  const { data } = await supabase
    .from("upload_settings")
    .select("max_photo_bytes, participant_quota_bytes")
    .eq("id", 1)
    .maybeSingle();
  return {
    max: Number(data?.max_photo_bytes || DEFAULT_MAX_PHOTO_BYTES),
    quota: Number(data?.participant_quota_bytes || 1073741824),
  };
}

// deno-lint-ignore no-explicit-any
async function addUsage(supabase: any, participantId: string, bytes: number) {
  const { data } = await supabase
    .from("storage_usage")
    .select("bytes_used, file_count")
    .eq("participant_id", participantId)
    .maybeSingle();
  const { error } = await supabase.from("storage_usage").upsert({
    participant_id: participantId,
    bytes_used: Number(data?.bytes_used || 0) + bytes,
    file_count: Number(data?.file_count || 0) + 1,
    updated_at: new Date().toISOString(),
  }, { onConflict: "participant_id" });
  if (error) console.error("Storage usage update failed:", error.message);
}

// deno-lint-ignore no-explicit-any
async function subtractUsage(supabase: any, participantId: string, bytes: number) {
  const { data } = await supabase
    .from("storage_usage")
    .select("bytes_used, file_count")
    .eq("participant_id", participantId)
    .maybeSingle();
  const { error } = await supabase.from("storage_usage").upsert({
    participant_id: participantId,
    bytes_used: Math.max(0, Number(data?.bytes_used || 0) - bytes),
    file_count: Math.max(0, Number(data?.file_count || 0) - 1),
    updated_at: new Date().toISOString(),
  }, { onConflict: "participant_id" });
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

  const rateKey = `group:${await sha256Hex(clientIp(request))}`;
  const { data: allowed, error: rateError } = await supabase.rpc("allow_action_attempt", {
    p_rate_key: rateKey,
    p_max: 120,
  });
  if (rateError) {
    console.error("Rate-limit check failed:", rateError.message);
    return response({ error: "Group photos are temporarily unavailable." }, 503);
  }
  if (allowed !== true) {
    return response({ error: "Too many requests. Please try again later." }, 429);
  }

  const contentType = request.headers.get("content-type") || "";
  const nowIso = new Date().toISOString();

  /* ---------- CREATE (multipart) ---------- */
  if (contentType.includes("multipart/form-data")) {
    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      return response({ error: "Invalid upload form." }, 400);
    }

    const me = await findParticipant(supabase, form.get("participant_code"), form.get("manage_token"));
    if (!me) return response({ error: "We couldn't verify your participant code and token." }, 401);
    if (me.status !== "active") {
      return response({ error: "This registration can't create group photos right now." }, 409);
    }
    if (me.consent_group !== true) {
      return response({
        error: "Turn on group-photo participation in My Memories before uploading a group photo.",
      }, 403);
    }

    const photo = form.get("photo");
    if (!(photo instanceof File)) return response({ error: "Please attach a group photo." }, 400);
    if (!photoTypes[photo.type]) {
      return response({ error: "Please choose a JPG, PNG, or WebP image." }, 400);
    }

    const limits = await maxPhotoBytes(supabase);
    if (photo.size === 0 || photo.size > limits.max) {
      return response({ error: `Please choose an image smaller than ${mb(limits.max)}.` }, 400);
    }

    const { data: usage } = await supabase
      .from("storage_usage")
      .select("bytes_used")
      .eq("participant_id", me.id)
      .maybeSingle();
    if (Number(usage?.bytes_used || 0) + photo.size > limits.quota) {
      return response({ error: "You've reached your storage limit. Remove an older upload first." }, 413);
    }

    const caption = form.get("caption") == null || form.get("caption") === ""
      ? null
      : cleanText(form.get("caption"), 200);
    if (form.get("caption") != null && form.get("caption") !== "" && caption === null) {
      return response({ error: "Please keep the caption under 200 characters." }, 400);
    }

    let codes: string[] = [];
    try {
      const parsed = JSON.parse(String(form.get("codes") || "[]"));
      if (Array.isArray(parsed)) codes = parsed.map((code) => String(code).trim().toUpperCase());
    } catch {
      return response({ error: "Invalid participant ID list." }, 400);
    }

    const resolved = await resolveCodes(supabase, codes, me.id);
    if (resolved.error) {
      return response({ error: resolved.error, unknown_codes: resolved.unknown_codes }, 400);
    }
    const people = resolved.people;

    const mediaId = crypto.randomUUID();
    const storagePath = `groups/${mediaId}.${photoTypes[photo.type]}`;
    const bytes = new Uint8Array(await photo.arrayBuffer());

    const { error: uploadError } = await supabase.storage
      .from(BUCKET)
      .upload(storagePath, bytes, { contentType: photo.type, upsert: false });
    if (uploadError) {
      console.error("Group storage upload failed:", uploadError.message);
      return response({ error: "Couldn't store the photo. Please try again." }, 500);
    }

    const { error: mediaError } = await supabase.from("media").insert({
      id: mediaId,
      participant_id: me.id,
      storage_path: storagePath,
      bucket: BUCKET,
      media_type: "photo",
      purpose: "group",
      moderation_status: "pending",
      caption,
      size_bytes: photo.size,
      mime_type: photo.type,
      campus: me.campus,
      cohort: me.cohort,
    });
    if (mediaError) {
      console.error("Group media insert failed:", mediaError.message);
      await supabase.storage.from(BUCKET).remove([storagePath]);
      return response({ error: "Couldn't save the photo. Please try again." }, 500);
    }

    const members = [
      {
        media_id: mediaId,
        participant_id: me.id,
        approval_status: "approved",
        approved_at: nowIso,
        invited_by: me.id,
      },
      // deno-lint-ignore no-explicit-any
      ...people.map((person: any) => ({
        media_id: mediaId,
        participant_id: person.id,
        approval_status: "pending",
        invited_by: me.id,
      })),
    ];

    const { error: membersError } = await supabase.from("group_photo_members").insert(members);
    if (membersError) {
      console.error("Group members insert failed:", membersError.message);
      await supabase.from("media").delete().eq("id", mediaId);
      await supabase.storage.from(BUCKET).remove([storagePath]);
      return response({ error: "Couldn't link participants. Please try again." }, 500);
    }

    await addUsage(supabase, me.id, photo.size);

    return response({
      success: true,
      media_id: mediaId,
      invited: people.length,
      unavailable_codes: resolved.unavailable,
      message: "Group photo saved. Everyone you linked will be asked to approve it.",
    }, 201);
  }

  /* ---------- JSON ACTIONS ---------- */
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return response({ error: "Invalid JSON request." }, 400);
  }

  const me = await findParticipant(supabase, body.participant_code, body.manage_token);
  if (!me) return response({ error: "We couldn't verify your participant code and token." }, 401);
  if (me.status === "deleted") return response({ error: "This registration has been deleted." }, 410);

  const action = String(body.action || "");

  /* ---------- LIST ---------- */
  if (action === "list") {
    const { data, error } = await supabase
      .from("group_photo_members")
      .select(
        "approval_status, media!inner(id, storage_path, bucket, caption, created_at, moderation_status, participant_id, removed_at, participants(full_name))",
      )
      .eq("participant_id", me.id)
      .neq("media.moderation_status", "rejected")
      .is("media.removed_at", null)
      .order("created_at", { ascending: false });

    if (error) {
      console.error("Group list failed:", error.message);
      return response({ error: "Couldn't load your group photos." }, 503);
    }

    // deno-lint-ignore no-explicit-any
    const rows = (data || []) as any[];
    const paths = rows.map((row) => row.media.storage_path);
    const { data: signed } = await supabase.storage
      .from(BUCKET)
      .createSignedUrls([...new Set(paths)], 900);
    const urlByPath = (signed || []).reduce((map, item) => {
      if (item.path && item.signedUrl) map.set(item.path, item.signedUrl);
      return map;
    }, new Map<string, string>());

    const invites: unknown[] = [];
    const memories: unknown[] = [];
    for (const row of rows) {
      // With group participation switched off, keep the uploader's own
      // uploads manageable but hide every photo uploaded by someone else.
      if (me.consent_group !== true && row.media.participant_id !== me.id) continue;
      const item = {
        media_id: row.media.id,
        caption: row.media.caption,
        uploaded_by: row.media.participants?.full_name || "A participant",
        created_at: row.media.created_at,
        photo_url: urlByPath.get(row.media.storage_path) || null,
        is_owner: row.media.participant_id === me.id,
      };
      if (row.approval_status === "pending") invites.push(item);
      if (row.approval_status === "approved") memories.push(item);
    }

    return response({ success: true, invites, memories });
  }

  /* ---------- RESPOND ---------- */
  if (action === "respond") {
    const mediaId = cleanText(body.media_id, 40);
    const decision = body.decision;
    if (!mediaId || !["approve", "reject"].includes(String(decision))) {
      return response({ error: "Please provide a photo and a valid decision." }, 400);
    }

    const { data: membership } = await supabase
      .from("group_photo_members")
      .select("id, approval_status, media!inner(participant_id)")
      .eq("media_id", mediaId)
      .eq("participant_id", me.id)
      .maybeSingle();

    if (!membership) return response({ error: "You are not linked to this photo." }, 404);
    if (decision === "approve" && me.consent_group !== true) {
      return response({
        error: "Group-photo participation is turned off in My Memories. You can reject this invitation, or enable group participation before approving it.",
      }, 403);
    }
    // deno-lint-ignore no-explicit-any
    if ((membership as any).media?.participant_id === me.id) {
      return response({ error: "You uploaded this photo — you're already part of it." }, 400);
    }

    const { error: respondError } = await supabase
      .from("group_photo_members")
      .update({
        approval_status: decision === "approve" ? "approved" : "rejected",
        approved_at: decision === "approve" ? nowIso : null,
      })
      .eq("id", membership.id);

    if (respondError) {
      console.error("Group respond failed:", respondError.message);
      return response({ error: "Couldn't save your decision. Please try again." }, 500);
    }

    return response({
      success: true,
      approval_status: decision === "approve" ? "approved" : "rejected",
    });
  }

  /* ---------- GET ---------- */
  if (action === "get") {
    const mediaId = cleanText(body.media_id, 40);
    if (!mediaId) return response({ error: "Please provide a photo." }, 400);

    const { data: membership } = await supabase
      .from("group_photo_members")
      .select("id, approval_status")
      .eq("media_id", mediaId)
      .eq("participant_id", me.id)
      .maybeSingle();
    if (!membership) return response({ error: "You are not linked to this photo." }, 404);
    if (membership.approval_status === "rejected") {
      return response({ error: "You declined this group photo, so it is no longer available to you." }, 403);
    }

    const { data: media } = await supabase
      .from("media")
      .select("id, storage_path, caption, created_at, moderation_status, participant_id, removed_at")
      .eq("id", mediaId)
      .eq("purpose", "group")
      .maybeSingle();
    if (!media || media.removed_at) return response({ error: "Photo not found." }, 404);
    if (media.moderation_status === "rejected") {
      return response({ error: "This photo was removed by the moderation team." }, 410);
    }
    if (me.consent_group !== true && media.participant_id !== me.id) {
      return response({ error: "Group-photo participation is turned off. This photo is no longer available to you." }, 403);
    }

    const { data: members } = await supabase
      .from("group_photo_members")
      .select("approval_status, approved_at, participants(full_name, participant_code)")
      .eq("media_id", mediaId);

    // An invited person may preview the photograph to decide whether to approve,
    // but must not see anyone else's identity until they approve their own place.
    // The uploader can see all invitation statuses for the photo they uploaded.
    const visibleMembers = media.participant_id === me.id
      ? (members || [])
      : (members || []).filter((member) => member.approval_status === "approved");

    const { data: signed } = await supabase.storage
      .from(BUCKET)
      .createSignedUrl(media.storage_path, 900);

    return response({
      success: true,
      photo: {
        media_id: media.id,
        caption: media.caption,
        created_at: media.created_at,
        photo_url: signed?.signedUrl || null,
        is_owner: media.participant_id === me.id,
      },
      // deno-lint-ignore no-explicit-any
      members: visibleMembers.map((member: any) => ({
        name: member.participants?.full_name,
        participant_code: member.participants?.participant_code,
        approval_status: member.approval_status,
        approved_at: member.approved_at,
      })),
    });
  }

  /* ---------- INVITE ---------- */
  if (action === "invite") {
    if (me.status !== "active") {
      return response({ error: "This registration can't invite people right now." }, 409);
    }
    if (me.consent_group !== true) {
      return response({ error: "Turn on group-photo participation in My Memories before inviting more people." }, 403);
    }
    const mediaId = cleanText(body.media_id, 40);
    if (!mediaId) return response({ error: "Please provide a photo." }, 400);

    const { data: media } = await supabase
      .from("media")
      .select("id, participant_id, removed_at")
      .eq("id", mediaId)
      .eq("purpose", "group")
      .maybeSingle();
    if (!media || media.removed_at) return response({ error: "Photo not found." }, 404);
    if (media.participant_id !== me.id) {
      return response({ error: "Only the uploader can invite people to this photo." }, 403);
    }

    let codes: string[] = [];
    if (Array.isArray(body.codes)) {
      codes = body.codes.map((code) => String(code).trim().toUpperCase());
    }
    const resolved = await resolveCodes(supabase, codes, me.id);
    if (resolved.error) {
      return response({ error: resolved.error, unknown_codes: resolved.unknown_codes }, 400);
    }
    const people = resolved.people;

    const { data: existing } = await supabase
      .from("group_photo_members")
      .select("participant_id")
      .eq("media_id", mediaId);
    const existingIds = new Set(
      // deno-lint-ignore no-explicit-any
      (existing || []).map((row: any) => row.participant_id),
    );
    // deno-lint-ignore no-explicit-any
    const newPeople = people.filter((person: any) => !existingIds.has(person.id));

    if (newPeople.length > 0) {
      const { error: inviteError } = await supabase.from("group_photo_members").insert(
        // deno-lint-ignore no-explicit-any
        newPeople.map((person: any) => ({
          media_id: mediaId,
          participant_id: person.id,
          approval_status: "pending",
          invited_by: me.id,
        })),
      );
      if (inviteError) {
        console.error("Group invite failed:", inviteError.message);
        return response({ error: "Couldn't invite those participants." }, 500);
      }
    }

    return response({
      success: true,
      invited: newPeople.length,
      unavailable_codes: resolved.unavailable,
    });
  }

  /* ---------- REMOVE ME ---------- */
  if (action === "remove_me") {
    const mediaId = cleanText(body.media_id, 40);
    if (!mediaId) return response({ error: "Please provide a photo." }, 400);

    const { data: media } = await supabase
      .from("media")
      .select("participant_id")
      .eq("id", mediaId)
      .maybeSingle();
    if (!media) return response({ error: "Photo not found." }, 404);
    if (media.participant_id === me.id) {
      return response({ error: "You uploaded this photo. Use delete_photo to remove it entirely." }, 400);
    }

    const { error: removeError } = await supabase
      .from("group_photo_members")
      .delete()
      .eq("media_id", mediaId)
      .eq("participant_id", me.id);
    if (removeError) {
      console.error("Group remove_me failed:", removeError.message);
      return response({ error: "Couldn't remove you from this photo." }, 500);
    }
    return response({ success: true });
  }

  /* ---------- DELETE PHOTO ---------- */
  if (action === "delete_photo") {
    const mediaId = cleanText(body.media_id, 40);
    if (!mediaId) return response({ error: "Please provide a photo." }, 400);

    const { data: media } = await supabase
      .from("media")
      .select("id, storage_path, participant_id, size_bytes")
      .eq("id", mediaId)
      .eq("purpose", "group")
      .maybeSingle();
    if (!media) return response({ error: "Photo not found." }, 404);
    if (media.participant_id !== me.id) {
      return response({ error: "Only the uploader can delete this photo." }, 403);
    }

    const { error: storageError } = await supabase.storage.from(BUCKET).remove([media.storage_path]);
    if (storageError) {
      console.error("Group storage delete failed:", storageError.message);
      return response({ error: "The group photo could not be removed from storage. Nothing was marked as deleted; please retry." }, 500);
    }

    const { error: deleteError } = await supabase.from("media").delete().eq("id", mediaId);
    if (deleteError) {
      console.error("Group media delete failed:", deleteError.message);
      return response({ error: "Couldn't delete this photo." }, 500);
    }

    await subtractUsage(supabase, me.id, Number(media.size_bytes || 0));
    return response({ success: true });
  }

  return response({ error: "Unknown action." }, 400);
});
