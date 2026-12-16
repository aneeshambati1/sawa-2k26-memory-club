import { createClient } from "./_lib/supabase-compat.js";
import { createVercelRequest, sendVercelResponse, sendVercelError } from "./_lib/vercel-request.js";
import { findParticipantByTokenHash } from "./_lib/participant-auth.js";
import { cleanupExpiredUploadIntents, cleanupUploadedIntents } from "./_lib/upload-cleanup.js";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const BUCKET = process.env.NEON_STORAGE_BUCKET || "memory-media";
const CODE_PATTERN = /^(?:UNVI|SAWA)-([A-HJ-NP-Z2-9]{6}|[0-9]{6,})$/;
const TOKEN_PATTERN = /^(?:unvi|sawa)_mt_[A-Za-z0-9_-]{32}$/;
const DEFAULT_MAX_PHOTO_BYTES = 52428800;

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
  return await findParticipantByTokenHash(supabase, code, hash);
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
    .select("id, participant_code, full_name, consent_group, instagram, consent_social")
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

// A group photo is fully approved only after every linked participant has
// explicitly accepted that specific photo. Their individual membership status
// continues to gate what each person can see in My Memories.
async function reconcileGroupApproval(supabase: any, mediaId: string, nowIso: string): Promise<boolean> {
  const { data: members, error: membersError } = await supabase
    .from("group_photo_members")
    .select("approval_status")
    .eq("media_id", mediaId);
  if (membersError || !Array.isArray(members) || members.length === 0) {
    if (membersError) console.error("Group approval lookup failed:", membersError.message);
    return false;
  }
  if (!members.every((member: any) => member.approval_status === "approved")) return false;
  const { error } = await supabase.from("media").update({
    moderation_status: "approved", reviewed_at: nowIso, rejection_reason: null,
  }).eq("id", mediaId).eq("purpose", "group");
  if (error) {
    console.error("Group auto-approval update failed:", error.message);
    return false;
  }
  return true;
}

export async function handle(request: Request) {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return response({ error: "Method not allowed." }, 405);

  const supabase = createClient();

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
  if (!contentType.includes("application/json")) {
    return response({ error: "This endpoint accepts JSON actions only. Upload group photos through the signed upload flow." }, 415);
  }
  const nowIso = new Date().toISOString();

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
  const expiredCleanupErrors = await cleanupExpiredUploadIntents(supabase, BUCKET);
  if (expiredCleanupErrors.length) console.error("Expired upload cleanup deferred:", expiredCleanupErrors);

  // Return only the names/social handles that each friend has opted to share.
  // A public participant code is enough to link a friend; their private token is never needed.
  if (action === "lookup_codes") {
    if (me.status !== "active") return response({ error: "This registration can't add group-photo links right now." }, 409);
    const codes = Array.isArray(body.codes)
      ? body.codes.filter((value: unknown) => typeof value === "string").map((value: string) => value.trim().toUpperCase()).slice(0, 20)
      : [];
    if (codes.length !== 1) return response({ error: "Enter one participant ID at a time." }, 400);
    const resolved = await resolveCodes(supabase, codes, me.id);
    if (resolved.error) return response({ error: resolved.error, unknown_codes: resolved.unknown_codes }, 404);
    if (resolved.unavailable.length) {
      return response({ error: "That participant hasn't enabled group-photo linking.", unavailable_codes: resolved.unavailable }, 403);
    }
    return response({
      success: true,
      people: resolved.people.map((person: any) => ({
        participant_code: person.participant_code,
        name: person.full_name,
        instagram: person.consent_social === true && person.instagram
          ? String(person.instagram).replace(/^@/, "")
          : null,
        display_name: person.consent_social === true && person.instagram
          ? "@" + String(person.instagram).replace(/^@/, "")
          : person.full_name,
      })),
    });
  }

  // Complete a private upload after its presigned object PUT succeeds.
  if (action === "confirm_create") {
    const intentId = typeof body.intent_id === "string" ? body.intent_id : "";
    if (!intentId) return response({ error: "The upload session is missing." }, 400);
    const { data: intent, error: intentLookupError } = await supabase.from("upload_intents").select("*")
      .eq("id", intentId).eq("participant_id", me.id).maybeSingle();
    if (intentLookupError) {
      console.error("Group upload intent lookup failed:", intentLookupError.message);
      return response({ error: "The upload session is temporarily unavailable. Please try again." }, 503);
    }
    if (!intent) return response({ error: "The upload session expired. Please upload the group photo again." }, 409);
    if (intent.consumed_at) {
      return response({ error: "This group photo has already been saved." }, 409);
    }
    if (me.status !== "active" || me.consent_group !== true) {
      const cleanupErrors = await cleanupUploadedIntents(supabase, [intent], BUCKET);
      if (cleanupErrors.length) console.error("Group upload cleanup failed:", cleanupErrors);
      return response({ error: "Turn on group-photo participation in My Memories before uploading a group photo." }, 403);
    }
    if (new Date(intent.expires_at).getTime() <= Date.now() ||
        intent.extra?.kind !== "group" || intent.purpose !== "group" || intent.media_type !== "photo") {
      const cleanupErrors = await cleanupUploadedIntents(supabase, [intent], BUCKET);
      if (cleanupErrors.length) console.error("Expired group upload cleanup failed:", cleanupErrors);
      return response({ error: "The upload session expired. Please upload the group photo again." }, 409);
    }
    const { data: object, error: headError } = await supabase.storage.from(intent.bucket || BUCKET).headObject(intent.storage_path);
    if (headError || !object || Number(object.sizeBytes) !== Number(intent.size_bytes) ||
        (object.contentType && object.contentType.toLowerCase() !== String(intent.mime_type).toLowerCase())) {
      const cleanupErrors = await cleanupUploadedIntents(supabase, [intent], BUCKET);
      if (cleanupErrors.length) console.error("Invalid group upload cleanup failed:", cleanupErrors);
      return response({ error: "The photo did not finish uploading. Please try again." }, 409);
    }
    const resolved = await resolveCodes(supabase, Array.isArray(intent.extra?.codes) ? intent.extra.codes : [], me.id);
    if (resolved.error) {
      const cleanupErrors = await cleanupUploadedIntents(supabase, [intent], BUCKET);
      if (cleanupErrors.length) console.error("Group upload cleanup after invalid invitation codes failed:", cleanupErrors);
      return response({ error: resolved.error, unknown_codes: resolved.unknown_codes }, 400);
    }
    const limits = await maxPhotoBytes(supabase);
    const { data: usage, error: usageError } = await supabase.from("storage_usage")
      .select("bytes_used").eq("participant_id", me.id).maybeSingle();
    if (usageError) {
      console.error("Group upload quota lookup failed:", usageError.message);
      const cleanupErrors = await cleanupUploadedIntents(supabase, [intent], BUCKET);
      if (cleanupErrors.length) console.error("Group upload cleanup after quota lookup failure failed:", cleanupErrors);
      return response({ error: "We couldn't check your storage allowance. Please try again." }, 503);
    }
    if (Number(usage?.bytes_used || 0) + Number(intent.size_bytes) > limits.quota) {
      // The browser already PUT the image to private object storage. Remove
      // both the object and intent on a quota race so it cannot become orphaned.
      const cleanupErrors = await cleanupUploadedIntents(supabase, [intent], BUCKET);
      if (cleanupErrors.length) console.error("Over-quota group upload cleanup failed:", cleanupErrors);
      return response({ error: "You've reached your 1 GB storage allowance. Remove an older upload first." }, 413);
    }
    const nowIso = new Date().toISOString();
    const { error: mediaError } = await supabase.from("media").insert({
      id: intent.media_id, participant_id: me.id, storage_path: intent.storage_path,
      bucket: intent.bucket || BUCKET, media_type: "photo", purpose: "group", moderation_status: "pending",
      public_gallery_requested: intent.extra?.share_publicly === true,
      reviewed_at: null, caption: intent.caption, size_bytes: intent.size_bytes, mime_type: intent.mime_type,
      campus: me.campus, cohort: me.cohort,
    });
    if (mediaError) {
      const cleanupErrors = await cleanupUploadedIntents(supabase, [intent], BUCKET);
      if (cleanupErrors.length) console.error("Group media insert cleanup failed:", cleanupErrors);
      return response({ error: "Couldn't save the group photo. Please try again." }, 500);
    }
    const sharePublicly = intent.extra?.share_publicly === true;
    const members = [
      { media_id: intent.media_id, participant_id: me.id, approval_status: "approved", approved_at: nowIso, public_gallery_approved_at: sharePublicly ? nowIso : null, invited_by: me.id },
      ...resolved.people.map((person: any) => ({ media_id: intent.media_id, participant_id: person.id, approval_status: "pending", invited_by: me.id })),
    ];
    // Non-registered people are photo credits, not UNVI accounts or approvals.
    const guestCredits = Array.isArray(intent.extra?.photo_people)
      ? intent.extra.photo_people.map((value: unknown) => String(value).trim()).filter((value: string) => /^[A-Za-z0-9@._ -]{1,60}$/.test(value))
      : [];
    const participantCredits = [
      me.consent_social === true && me.instagram
        ? "@" + String(me.instagram).replace(/^@/, "")
        : me.full_name,
      ...resolved.people.map((person: any) => person.consent_social === true && person.instagram
        ? "@" + String(person.instagram).replace(/^@/, "")
        : person.full_name),
    ];
    const photoPeople = [...new Set([...participantCredits, ...guestCredits])].slice(0, 20);
    const { error: creditError } = await supabase.from("media").update({
      photo_credits: JSON.stringify(photoPeople),
    }).eq("id", intent.media_id);
    if (creditError) {
      console.error("Group photo credit save failed:", creditError.message);
      await supabase.from("group_photo_members").delete().eq("media_id", intent.media_id);
      await supabase.from("media").delete().eq("id", intent.media_id);
      const cleanupErrors = await cleanupUploadedIntents(supabase, [intent], BUCKET);
      if (cleanupErrors.length) console.error("Group photo credit rollback cleanup failed:", cleanupErrors);
      return response({ error: "Couldn't save the photo credits. Please try again." }, 500);
    }
    const { error: membersError } = await supabase.from("group_photo_members").insert(members);
    if (membersError) {
      await supabase.from("media").delete().eq("id", intent.media_id);
      const cleanupErrors = await cleanupUploadedIntents(supabase, [intent], BUCKET);
      if (cleanupErrors.length) console.error("Group membership rollback cleanup failed:", cleanupErrors);
      return response({ error: "Couldn't link participants to the group photo." }, 500);
    }
    const groupFullyApproved = await reconcileGroupApproval(supabase, intent.media_id, nowIso);
    await addUsage(supabase, me.id, Number(intent.size_bytes));
    await supabase.from("upload_intents").update({ consumed_at: nowIso }).eq("id", intent.id);
    return response({
      success: true, media_id: intent.media_id, invited: resolved.people.length,
      unavailable_codes: resolved.unavailable,
      message: groupFullyApproved
        ? "Group photo saved. Everyone included has approved it."
        : "Group photo saved privately. Everyone you linked must approve this photo before it is fully approved."
    }, 201);
  }

  /* ---------- LIST ---------- */
  if (action === "list") {
    const { data, error } = await supabase
      .from("group_photo_members")
      .select(
        "approval_status, public_gallery_approved_at, media!inner(id, storage_path, bucket, caption, photo_credits, created_at, moderation_status, participant_id, removed_at, public_gallery_requested, participants(full_name))",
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
    const mediaIds = [...new Set(rows.map((row: any) => row.media?.id).filter(Boolean))] as string[];
    for (const mediaId of mediaIds) await reconcileGroupApproval(supabase, mediaId, nowIso);
    const bucketPaths = new Map<string, Set<string>>();
    for (const row of rows) {
      const bucket = row.media.bucket || BUCKET;
      if (!bucketPaths.has(bucket)) bucketPaths.set(bucket, new Set<string>());
      bucketPaths.get(bucket)!.add(row.media.storage_path);
    }
    const urlByObject = new Map<string, string>();
    for (const [bucket, pathSet] of bucketPaths) {
      const { data: signed } = await supabase.storage
        .from(bucket)
        .createSignedUrls([...pathSet], 900);
      for (const item of signed || []) {
        if (item.path && item.signedURL) urlByObject.set(`${bucket}::${item.path}`, item.signedURL);
      }
    }

    const invites: unknown[] = [];
    const memories: unknown[] = [];
    for (const row of rows) {
      const item = {
        media_id: row.media.id,
        caption: row.media.caption,
        uploaded_by: row.media.participants?.full_name || "A participant",
        created_at: row.media.created_at,
        photo_url: urlByObject.get(`${row.media.bucket || BUCKET}::${row.media.storage_path}`) || null,
        public_gallery_requested: row.media.public_gallery_requested === true,
        public_gallery_approved_at: row.public_gallery_approved_at || null,
        people: row.approval_status === "approved" && Array.isArray(row.media.photo_credits) ? row.media.photo_credits : [],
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
      .select("id, approval_status, media!inner(participant_id, public_gallery_requested)")
      .eq("media_id", mediaId)
      .eq("participant_id", me.id)
      .maybeSingle();

    if (!membership) return response({ error: "You are not linked to this photo." }, 404);
    // deno-lint-ignore no-explicit-any
    if ((membership as any).media?.participant_id === me.id) {
      return response({ error: "You uploaded this photo — you're already part of it." }, 400);
    }

    const publicGalleryConsent = body.public_gallery_consent === true;
    if (publicGalleryConsent && decision !== "approve") {
      return response({ error: "Public gallery consent can only be given when approving the tag." }, 400);
    }
    if (publicGalleryConsent &&
        ((membership as any).media?.public_gallery_requested !== true ||
         me.status !== "active" || me.consent_group !== true)) {
      return response({ error: "The uploader has not requested public sharing, or your group-photo permission is off." }, 403);
    }

    const memberUpdate: Record<string, unknown> = {
      approval_status: decision === "approve" ? "approved" : "rejected",
      approved_at: decision === "approve" ? nowIso : null,
      public_gallery_approved_at: publicGalleryConsent ? nowIso : null,
    };
    const { error: respondError } = await supabase
      .from("group_photo_members")
      .update(memberUpdate)
      .eq("id", membership.id);

    if (respondError) {
      console.error("Group respond failed:", respondError.message);
      return response({ error: "Couldn't save your decision. Please try again." }, 500);
    }
    if (decision === "approve") await reconcileGroupApproval(supabase, mediaId, nowIso);

    return response({
      success: true,
      approval_status: decision === "approve" ? "approved" : "rejected",
    });
  }

  /* ---------- REQUEST PUBLIC GALLERY SHARING ---------- */
  if (action === "request_public") {
    const mediaId = cleanText(body.media_id, 40);
    if (!mediaId) return response({ error: "Please provide a photo." }, 400);
    if (me.status !== "active" || me.consent_group !== true) {
      return response({ error: "Turn on group-photo participation in My Memories before requesting public sharing." }, 403);
    }
    const { data: media, error: mediaError } = await supabase.from("media")
      .select("id, participant_id, removed_at, public_gallery_requested")
      .eq("id", mediaId).eq("purpose", "group").maybeSingle();
    if (mediaError || !media || media.removed_at) return response({ error: "Photo not found." }, 404);
    if (media.participant_id !== me.id) return response({ error: "Only the uploader can request public sharing." }, 403);
    if (media.public_gallery_requested === true) return response({ success: true, public_gallery_requested: true });

    const { error: resetError } = await supabase.from("group_photo_members")
      .update({ public_gallery_approved_at: null })
      .eq("media_id", mediaId).neq("participant_id", me.id);
    if (resetError) {
      console.error("Group public-sharing consent reset failed:", resetError.message);
      return response({ error: "Could not request public sharing. Please try again." }, 500);
    }
    const { error: ownerConsentError } = await supabase.from("group_photo_members")
      .update({ public_gallery_approved_at: nowIso })
      .eq("media_id", mediaId).eq("participant_id", me.id);
    if (ownerConsentError) {
      console.error("Group uploader public-sharing consent failed:", ownerConsentError.message);
      return response({ error: "Could not save your public-sharing choice. Please try again." }, 500);
    }
    const { error: requestError } = await supabase.from("media")
      .update({ public_gallery_requested: true })
      .eq("id", mediaId);
    if (requestError) {
      console.error("Group public-sharing request failed:", requestError.message);
      return response({ error: "Could not request public sharing. Please try again." }, 500);
    }
    return response({ success: true, public_gallery_requested: true });
  }
  /* ---------- GET ---------- */
  if (action === "get") {
    const mediaId = cleanText(body.media_id, 40);
    if (!mediaId) return response({ error: "Please provide a photo." }, 400);

    const { data: membership } = await supabase
      .from("group_photo_members")
      .select("id, public_gallery_approved_at")
      .eq("media_id", mediaId)
      .eq("participant_id", me.id)
      .maybeSingle();
    if (!membership) return response({ error: "You are not linked to this photo." }, 404);

    const { data: media } = await supabase
      .from("media")
      .select("id, storage_path, bucket, caption, created_at, moderation_status, participant_id, removed_at, photo_credits, public_gallery_requested")
      .eq("id", mediaId)
      .eq("purpose", "group")
      .maybeSingle();
    if (!media || media.removed_at) return response({ error: "Photo not found." }, 404);
    if (media.moderation_status === "rejected") {
      return response({ error: "This photo was removed by the moderation team." }, 410);
    }

    const { data: members } = await supabase
      .from("group_photo_members")
      .select("approval_status, approved_at, public_gallery_approved_at, participants(full_name, participant_code)")
      .eq("media_id", mediaId);

    const { data: signed } = await supabase.storage
      .from(media.bucket || BUCKET)
      .createSignedUrl(media.storage_path, 900);

    return response({
      success: true,
      photo: {
        media_id: media.id,
        caption: media.caption,
        created_at: media.created_at,
        photo_url: signed?.signedURL || null,
        people: Array.isArray(media.photo_credits) ? media.photo_credits : [],
        is_owner: media.participant_id === me.id,
        public_gallery_requested: media.public_gallery_requested === true,
        my_public_gallery_approved_at: membership.public_gallery_approved_at || null,
        can_approve_public: me.status === "active" && me.consent_group === true,
        can_request_public: me.status === "active" && me.consent_group === true && media.participant_id === me.id,
      },
      // deno-lint-ignore no-explicit-any
      members: (members || []).map((member: any) => ({
        name: member.participants?.full_name,
        participant_code: member.participants?.participant_code,
        approval_status: member.approval_status,
        approved_at: member.approved_at,
        public_gallery_approved: Boolean(member.public_gallery_approved_at),
      })),
    });
  }

  /* ---------- INVITE ---------- */
  if (action === "invite") {
    if (me.status !== "active") {
      return response({ error: "This registration can't invite people right now." }, 409);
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
      await supabase.from("media").update({
        moderation_status: "pending", reviewed_at: null, reviewed_by: null,
      }).eq("id", mediaId).eq("purpose", "group");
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
      .select("participant_id, purpose, public_gallery_requested")
      .eq("id", mediaId)
      .maybeSingle();
    if (!media) return response({ error: "Photo not found." }, 404);
    if (media.participant_id === me.id) {
      return response({ error: "You uploaded this photo. Use delete_photo to remove it entirely." }, 400);
    }

    if (media.purpose === "group" && media.public_gallery_requested === true) {
      const { error: withdrawError } = await supabase.from("media")
        .update({ public_gallery_requested: false }).eq("id", mediaId);
      if (withdrawError) {
        console.error("Group public-sharing withdrawal after tag removal failed:", withdrawError.message);
        return response({ error: "Could not withdraw public sharing before removing your tag." }, 500);
      }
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
    await reconcileGroupApproval(supabase, mediaId, nowIso);
    return response({ success: true });
  }

  /* ---------- DELETE PHOTO ---------- */
  if (action === "delete_photo") {
    const mediaId = cleanText(body.media_id, 40);
    if (!mediaId) return response({ error: "Please provide a photo." }, 400);

    const { data: media } = await supabase
      .from("media")
      .select("id, storage_path, bucket, participant_id, size_bytes")
      .eq("id", mediaId)
      .eq("purpose", "group")
      .maybeSingle();
    if (!media) return response({ error: "Photo not found." }, 404);
    if (media.participant_id !== me.id) {
      return response({ error: "Only the uploader can delete this photo." }, 403);
    }

    const { error: storageError } = await supabase.storage.from(media.bucket || BUCKET).remove([media.storage_path]);
    if (storageError) console.error("Group storage delete failed:", storageError.message);

    const { error: deleteError } = await supabase.from("media").delete().eq("id", mediaId);
    if (deleteError) {
      console.error("Group media delete failed:", deleteError.message);
      return response({ error: "Couldn't delete this photo." }, 500);
    }

    await subtractUsage(supabase, me.id, Number(media.size_bytes || 0));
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
    sendVercelError(res, "group-photos", error, "The server is temporarily unavailable. Please try again.");
  }
}
